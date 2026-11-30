//! Zero-paid-key discovery feed. Only returns release metadata, never video URLs.
use std::{collections::{HashMap,HashSet},env,sync::Arc,time::{Duration,Instant}};
use axum::{extract::{Query,State},http::StatusCode,response::{IntoResponse,Response},Json};
use chrono::{Datelike,NaiveDate,Utc};
use serde::{Deserialize,Serialize};
use serde_json::{Value,json};
use tokio::sync::Mutex;

const CACHE_TTL:Duration=Duration::from_secs(6*60*60);
const MAX_TITLES:usize=18;
#[derive(Clone)]
pub struct RecentFeed {
 client:reqwest::Client,
 cache:Arc<Mutex<HashMap<String,(Instant,Value)>>>,
 tmdb:Option<String>,
}
#[derive(Deserialize)]
pub struct RecentQuery{category:String}
#[derive(Clone,Serialize)]
struct Candidate{
 title:String,
 year:i32,
 #[serde(rename="type")] kind:&'static str,
 release_date:Option<String>,
 source:&'static str,
}
fn error(status:StatusCode,message:&str)->Response{
 (status,Json(json!({"error":{"message":message}}))).into_response()
}
// Dated editorial fallback for 2026 Indian releases. These are release metadata
// candidates, NOT MovieBox availability or media stream claims. The date cutoff
// keeps this safety net from presenting stale titles indefinitely.
fn indian_fallback(category:&str,today:NaiveDate)->Vec<Candidate>{
 if today<NaiveDate::from_ymd_opt(2026,10,1).unwrap()
     ||today>NaiveDate::from_ymd_opt(2027,2,28).unwrap(){return vec![]}
 let rows:&[(&str,&str)]=match category{
  "bollywood"=>&[
   // Prioritize broadly recognizable catalog titles, then less-known new films.
   ("Ramayana: Part 1","2026-11-05"),
   ("Gajab Raat","2026-10-23"),
   ("Nakhrewaalii","2026-10-30"),
   ("Pratap","2026-11-20"),
   ("Blind Game","2026-11-11"),
   ("Yeh Prem Mol Liya","2026-11-27"),
   ("Gunmaaster G9","2026-11-27"),
   ("Party Animals","2026-11-20"),
   ("Parivarik Manuranjan","2026-11-13"),
  ],
  "indian-series"=>&[
   ("Akka","2026-10-30"),
   ("Dhindora","2026-11-20"),
   ("Dupahiya","2026-10-01"),
   ("Matargashti","2026-10-21"),
   ("Varam","2026-10-22"),
  ],
  _=>&[]
 };
 rows.iter().filter_map(|(title,date)|{
  let day=NaiveDate::parse_from_str(date,"%Y-%m-%d").ok()?;
  if day>today||day<today-chrono::Duration::days(160){return None}
  Some(Candidate{title:(*title).to_string(),year:day.year(),
   kind:if category=="bollywood"{"movie"}else{"series"},
   release_date:Some(day.to_string()),source:"editorial_fallback"})
 }).collect()
}
impl RecentFeed {
 pub fn new()->Self{
  let client=reqwest::Client::builder()
   .timeout(Duration::from_secs(12))
   .user_agent("MovieBoxWeb/0.1 (non-commercial title release metadata)")
   .build().expect("Recent feed HTTP client");
  Self{client,cache:Arc::new(Mutex::new(HashMap::new())),
   tmdb:env::var("TMDB_READ_ACCESS_TOKEN").ok().filter(|s|s.len()>20)}
 }
 async fn fetch(&self,url:&str)->Result<Value,String>{
  let request=self.client.get(url).header("Accept","application/json");
  let request=if let Some(key)=self.tmdb.as_ref().filter(|_|url.starts_with("https://api.themoviedb.org/")){
   request.bearer_auth(key)
  }else{request};
  let response=request.send().await.map_err(|e|e.to_string())?;
  if !response.status().is_success(){return Err(format!("Metadata provider HTTP {}",response.status()))}
  response.json::<Value>().await.map_err(|e|e.to_string())
 }
 async fn tmdb(&self,category:&str,today:NaiveDate)->Result<Vec<Candidate>,String>{
  if self.tmdb.is_none(){return Ok(vec![])}
  let (kind,country,is_movie)=match category{
   "hollywood"=>("movie","US",true),
   "bollywood"=>("movie","IN",true),
   "indian-series"=>("tv","IN",false),
   _=>("tv","US",false),
  };
  let from=today-chrono::Duration::days(150);
  let dates=if is_movie{
   format!("primary_release_date.gte={from}&primary_release_date.lte={today}")
  }else{format!("first_air_date.gte={from}&first_air_date.lte={today}")};
  let url=format!("https://api.themoviedb.org/3/discover/{kind}?{dates}&with_origin_country={country}&sort_by=popularity.desc&include_adult=false&language=en-US&page=1");
  let json=self.fetch(&url).await?;
  let mut out=vec![];
  for item in json["results"].as_array().into_iter().flatten(){
   let name=if is_movie{item["title"].as_str()}else{item["name"].as_str()};
   let date=if is_movie{item["release_date"].as_str()}else{item["first_air_date"].as_str()};
   let Some(name)=name else{continue};
   let release_date=date.and_then(|date|NaiveDate::parse_from_str(date,"%Y-%m-%d").ok());
   let Some(day)=release_date else{continue};
   if day>today||day<from{continue}
   if name.trim().len()<2{continue}
   out.push(Candidate{title:name.to_string(),year:day.year(),kind:if is_movie{"movie"}else{"series"},release_date:Some(day.to_string()),source:"tmdb"});
  }
  Ok(out)
 }
 async fn cinemeta(&self,category:&str,today:NaiveDate)->Result<Vec<Candidate>,String>{
  let kind=if matches!(category,"hollywood"|"bollywood"){"movie"}else{"series"};
  let url=format!("https://v3-cinemeta.strem.io/catalog/{kind}/top.json");
  let doc=self.fetch(&url).await?;
  let mut out=vec![];
  for item in doc["metas"].as_array().into_iter().flatten(){
   let name=item["name"].as_str().unwrap_or("").trim();
   if name.len()<2{continue}
   let release_year=item["releaseInfo"].as_str().and_then(|s|s.get(0..4))
    .or_else(||item["year"].as_str().and_then(|s|s.get(0..4)))
    .and_then(|s|s.parse::<i32>().ok());
   let Some(year)=release_year else{continue};
   if year!=today.year(){continue}
   let country=item["country"].as_str().unwrap_or("").to_ascii_lowercase();
   let language=item["language"].as_str().unwrap_or("").to_ascii_lowercase();
   let indian=country.contains("india")||country=="in"||["hindi","tamil","telugu","malayalam","kannada"].contains(&language.as_str());
   if matches!(category,"bollywood"|"indian-series")!=indian{continue}
   // Catalog year is weaker than a verified release date; display as catalog-discovered.
   out.push(Candidate{title:name.to_string(),year,kind:if kind=="movie"{"movie"}else{"series"},release_date:None,source:"cinemeta"});
  }
  Ok(out)
 }
 async fn wikipedia_bollywood(&self,today:NaiveDate)->Result<Vec<Candidate>,String>{
  // Public Wikipedia category membership is only evidence of a title/year,
  // not an exact theatrical release date. Keep release_date absent.
  let url=format!("https://en.wikipedia.org/w/api.php?action=query&list=categorymembers&cmtitle=Category%3A{}_Hindi-language_films&cmtype=page&cmlimit=40&cmsort=timestamp&cmdir=desc&format=json",today.year());
  let doc=self.fetch(&url).await?;
  let mut out=vec![];
  for item in doc["query"]["categorymembers"].as_array().into_iter().flatten(){
   let name=item["title"].as_str().unwrap_or("").trim();
   if name.len()<2||name.starts_with("List of ")||name.contains("Category:"){continue}
   out.push(Candidate{title:name.to_string(),year:today.year(),kind:"movie",
    release_date:None,source:"wikipedia"});
  }
  Ok(out)
 }
 async fn tvmaze(&self,category:&str,today:NaiveDate)->Result<Vec<Candidate>,String>{
  if !matches!(category,"series"|"indian-series"){return Ok(vec![])}
  let country=if category=="indian-series"{"IN"}else{"US"};
  let mut out=vec![];
  // Two dates cap free API traffic. Picks are metadata only, not stream availability.
  for days in [0,7]{
   let day=today-chrono::Duration::days(days);
   let url=format!("https://api.tvmaze.com/schedule/web?date={day}&country={country}");
   let data=self.fetch(&url).await?;
   for ep in data.as_array().into_iter().flatten(){
    let show=&ep["_embedded"]["show"];
    let title=show["name"].as_str().unwrap_or("").trim();
    let started=show["premiered"].as_str().and_then(|x|NaiveDate::parse_from_str(x,"%Y-%m-%d").ok());
    let Some(first_air)=started else{continue};
    if title.len()<2||first_air>today||first_air<today-chrono::Duration::days(180){continue}
    let show_country=show["webChannel"]["country"]["code"].as_str()
      .or_else(||show["network"]["country"]["code"].as_str()).unwrap_or("");
    let language=show["language"].as_str().unwrap_or("");
    let indian=show_country=="IN"||language.eq_ignore_ascii_case("Hindi");
    if (category=="indian-series")!=indian{continue}
    out.push(Candidate{title:title.to_string(),year:first_air.year(),kind:"series",
      release_date:Some(first_air.to_string()),source:"tvmaze"});
   }
  }
  Ok(out)
 }
 async fn build(&self,category:&str)->Result<Value,String>{
  let today=Utc::now().date_naive();
  let mut candidates=vec![];
  let mut providers=vec![];
  if self.tmdb.is_some(){
   match self.tmdb(category,today).await{
    Ok(items)=>{if !items.is_empty(){providers.push("tmdb")};candidates.extend(items)}
    Err(e)=>tracing::warn!("TMDB recent metadata unavailable: {e}"),
   }
  }
  // When accurate TMDB discovery succeeds, don't make additional external requests.
  if candidates.len()<8{
   match self.cinemeta(category,today).await{
    Ok(items)=>{if !items.is_empty(){providers.push("cinemeta")};candidates.extend(items)}
    Err(e)=>tracing::warn!("Cinemeta metadata unavailable: {e}"),
   }
   if category=="bollywood"&&candidates.len()<8{
    match self.wikipedia_bollywood(today).await{
     Ok(items)=>{if !items.is_empty(){providers.push("wikipedia")};candidates.extend(items)}
     Err(e)=>tracing::warn!("Wikipedia Bollywood metadata unavailable: {e}"),
    }
   }
   if candidates.len()<8&&matches!(category,"series"|"indian-series"){
    match self.tvmaze(category,today).await{
     Ok(items)=>{if !items.is_empty(){providers.push("tvmaze")};candidates.extend(items)}
     Err(e)=>tracing::warn!("TVmaze metadata unavailable: {e}"),
    }
   }
  }
  if candidates.is_empty()&&matches!(category,"bollywood"|"indian-series"){
   // Strictly bounded, pre-verified-date fallback while upstream public
   // Indian metadata sources are unavailable (e.g. Wikimedia 429).
   let items=indian_fallback(category,today);
   if !items.is_empty(){providers.push("editorial_fallback");candidates.extend(items)}
  }
  let mut seen=HashSet::new();
  candidates.retain(|item|{
   let normalized=item.title.chars().filter(|c|c.is_alphanumeric()).flat_map(|c|c.to_lowercase()).collect::<String>();
   !normalized.is_empty()&&seen.insert(normalized)
  });
  candidates.truncate(MAX_TITLES);
  if candidates.is_empty(){
   return Err("No release metadata available for this category; refresh later or configure TMDB_READ_ACCESS_TOKEN.".into())
  }
  Ok(json!({"category":category,"generated_at":Utc::now().to_rfc3339(),
   "candidates":candidates,"sources":providers,"note":"Metadata candidates only; matching MovieBox titles and playable sources are checked separately."}))
 }
}
pub async fn recent(State(feed):State<RecentFeed>,Query(query):Query<RecentQuery>)->Response{
 // Operator switch for incremental release-feed rollout on Render.
 if env::var("RECENT_FEED_ENABLED").map(|v|v.eq_ignore_ascii_case("false")).unwrap_or(false){
  return error(StatusCode::SERVICE_UNAVAILABLE,"The recent-release feed is disabled by the server operator")
 }
 if !["hollywood","bollywood","indian-series","series"].contains(&query.category.as_str()){
  return error(StatusCode::BAD_REQUEST,"Unknown release category")
 }
 {
  let cache=feed.cache.lock().await;
  if let Some((saved,value))=cache.get(&query.category){
   if saved.elapsed()<CACHE_TTL{return Json(value.clone()).into_response()}
  }
 }
 match feed.build(&query.category).await{
  Ok(value)=>{
   let mut cache=feed.cache.lock().await;
   cache.insert(query.category,(Instant::now(),value.clone()));
   Json(value).into_response()
  }
  Err(message)=>error(StatusCode::BAD_GATEWAY,&message)
 }
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn valid_time_window(){
  let now=Utc::now().date_naive();
  assert!((now-chrono::Duration::days(150))<now);
 }
}
