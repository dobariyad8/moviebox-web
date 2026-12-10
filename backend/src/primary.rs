//! Optional walterwhite-69/Moviebox-API adapter. The archived upstream is
//! not bundled or started by this process. Configure an operator-controlled
//! HTTPS deployment via MOVIEBOX_PRIMARY_API_URL to opt in.
use std::{env,time::Duration};
use reqwest::{Client,Url};
use serde_json::{json,Value};

#[derive(Clone)]
pub struct PrimaryApi { base: Url, client: Client, token: Option<String> }

impl PrimaryApi {
 pub fn from_env()->Option<Self>{
  let raw=env::var("MOVIEBOX_PRIMARY_API_URL").ok()?;
  let url=Url::parse(raw.trim()).ok()?;
  // Refuse unsafe schemes, embedded credentials, query strings, and hostless URLs.
  if url.scheme()!="https" || url.host_str().is_none()
    || !url.username().is_empty() || url.password().is_some()
    || url.query().is_some() || url.fragment().is_some() || url.path()!="/"{return None}
  let client=Client::builder().timeout(Duration::from_secs(9))
   .connect_timeout(Duration::from_secs(3)).redirect(reqwest::redirect::Policy::none())
   .build().ok()?;
  Some(Self{base:url,client,token:env::var("MOVIEBOX_PRIMARY_API_TOKEN").ok().filter(|s|!s.is_empty())})
 }
 async fn get(&self,path:&str,query:&[(&str,String)])->Result<Value,String>{
  let mut url=self.base.join(path.trim_start_matches('/')).map_err(|_|"Invalid primary API path")?;
  // Only paths authored here; never interpolate a caller-supplied URL.
  if !query.is_empty(){url.query_pairs_mut().extend_pairs(query.iter().map(|(k,v)|(*k,v.as_str())));}
  let mut req=self.client.get(url).header("Accept","application/json");
  if let Some(token)=&self.token{req=req.bearer_auth(token);}
  let res=req.send().await.map_err(|_|"Primary Moviebox-API unavailable")?;
  if !res.status().is_success(){return Err(format!("Primary Moviebox-API HTTP {}",res.status()))}
  res.json::<Value>().await.map_err(|_|"Primary Moviebox-API returned invalid JSON".to_string())
 }
 pub async fn search(&self,q:&str,page:usize)->Result<Vec<Value>,String>{
  let doc=self.get("search",&[("q",q.to_owned()),("page",page.to_string())]).await?;
  let results=doc["results"].as_array().ok_or("Primary search response missing results")?;
  let items:Vec<_>=results.iter().filter_map(|v|{
   let id=v["subject_id"].as_str().filter(|x|!x.is_empty()&&*x!="None")?;
   let title=v["title"].as_str().filter(|x|!x.is_empty())?;
   let kind=if v["type"].as_str()==Some("Series"){"series"}else{"movie"};
   Some(json!({"id":{"provider":"moviebox","value":id},
    "title":title,"media_type":kind,"year":year(&v["release_date"]),
    "poster_url":v["cover"].as_str().unwrap_or(""),
    "description":"","imdb_rating":v["imdb_rating"],
    "genres":genres(&v["genre"])}))
  }).collect();
  if items.is_empty()&&!results.is_empty(){return Err("Primary search returned no valid titles".into())}
  Ok(items)
 }
 pub async fn details(&self,id:&str)->Result<Value,String>{
  if !valid_subject_id(id){return Err("Primary API requires a numeric subject ID".into())}
  let doc=self.get(&format!("detail/{id}"),&[]).await?;
  if doc["title"].as_str().unwrap_or("").is_empty(){return Err("Primary details missing title".into())}
  let is_series=doc["type"].as_str()==Some("Series");
  let mut seasons=Vec::new();
  if is_series {
   if let Ok(episodes)=self.get(&format!("episodes/{id}"),&[]).await {
    if let Some(rows)=episodes["seasons"].as_array(){
     for row in rows.iter().take(100){
      let num=row["season"].as_u64().filter(|x|*x>0&&*x<=100).unwrap_or(1);
      let count=row["episode_count"].as_u64().unwrap_or(0).min(1000);
      let eps:Vec<_>=(1..=count).map(|i|json!({"number":i,"title":""})).collect();
      seasons.push(json!({"number":num,"episodes":eps}));
     }
    }
   }
  }
  let dubs:Vec<Value>=doc["dubs"].as_array().into_iter().flatten()
   .filter_map(|dub|dub["subject_id"].as_str().map(|id|json!({
    "subject_id":id,"language":dub["language"].as_str().or(dub["lang_name"].as_str()).unwrap_or("Alternate")
   }))).collect();
  Ok(json!({"title":doc["title"],"media_type":if is_series{"series"}else{"movie"},
   "year":year(&doc["release_date"]),"poster_url":doc["cover"],
   "description":doc["description"].as_str().unwrap_or(""),
   "duration":doc["duration"],"imdb_rating":doc["imdb_rating"],
   "genres":genres(&doc["genre"]),"seasons":seasons,"dubs":dubs}))
 }
 pub async fn streams(&self,id:&str,season:usize,episode:usize)->Result<Vec<Value>,String>{
  if !valid_subject_id(id){return Err("Primary API requires a numeric subject ID".into())}
  let doc=self.get(&format!("api/stream/{id}"),&[
   ("se",season.to_string()),("ep",episode.to_string())]).await?;
  let sources=doc["streams"].as_array().ok_or("Primary API missing streams")?;
  let mut releases=Vec::new();
  for stream in sources.iter().take(30){
   let Some(url)=stream["url"].as_str() else{continue};
   let Ok(parsed)=Url::parse(url) else{continue};
   if !matches!(parsed.scheme(),"http"|"https") || parsed.host_str().is_none()
    || !parsed.username().is_empty() || parsed.password().is_some(){continue}
   // Do not infer that signed DASH cookies are playable by URL alone.
   if stream["cookie"].as_str().is_some_and(|s|!s.is_empty()){continue}
   let mut headers=Vec::new();
   if let Some(raw)=stream["headers"].as_object(){
    for (name,value) in raw {
     if let Some(value)=value.as_str(){
      if !value.is_empty(){headers.push(json!({"name":name,"value":value}));}
     }
    }
   }
   let quality=stream["quality"].as_str().unwrap_or("Auto");
   let label=stream["source"].as_str().unwrap_or("Moviebox-API");
   let direct=stream["format"].as_str().is_some_and(|s|s.eq_ignore_ascii_case("MP4"))
    || parsed.path().to_ascii_lowercase().ends_with(".mp4");
   releases.push(json!({"filename":label,"quality":quality,"language":"",
    "codec":stream["codec"].as_str().unwrap_or(""),
    "mirrors":[{"resolver_url":url,"label":label,"direct_file":direct,"headers":headers}]}));
  }
  if releases.is_empty(){return Err("Primary API returned no supported sources".into())}
  Ok(releases)
 }
}
fn valid_subject_id(id:&str)->bool{!id.is_empty()&&id.len()<=32&&id.bytes().all(|c|c.is_ascii_digit())}
fn year(value:&Value)->String{
 let first_four=value.as_str().unwrap_or("").chars().take(4).collect::<String>();
 if first_four.len()==4 && first_four.bytes().all(|c|c.is_ascii_digit()){first_four}else{String::new()}
}
fn genres(value:&Value)->Vec<String>{
 if let Some(items)=value.as_array(){return items.iter().filter_map(|v|v.as_str().map(str::to_owned)).collect()}
 value.as_str().map(|s|s.split(',').map(str::trim).filter(|s|!s.is_empty()).map(str::to_owned).collect()).unwrap_or_default()
}
#[cfg(test)]
mod tests {
 use super::*;
 #[test] fn year_parsing(){
  assert_eq!(year(&json!("2026-11-05")),"2026");
  assert_eq!(year(&json!("unknown")),"");
 }
 #[test] fn genres_normalized(){
  assert_eq!(genres(&json!("Action, Drama")),vec!["Action","Drama"]);
  assert_eq!(genres(&json!(["Comedy"])),vec!["Comedy"]);
 }
}
