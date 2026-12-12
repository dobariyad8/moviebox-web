(()=>{
"use strict";
const API="https://moviebox-web-api.onrender.com";
const STORE="moviebox-rust-watchlist-v1";
// Legacy manual access tokens are never used. Supabase manages session rotation.
try{localStorage.removeItem("moviebox-private-api-token-v1")}catch{}
async function accountAccessToken(forceRefresh=false){
 const {client}=await import("./cloud-sync.js");
 if(forceRefresh){
  const {data,error}=await client.auth.refreshSession();
  if(error||!data?.session?.access_token)throw Error("Your MovieBox session could not be refreshed. Open Account & Sync to sign in again.");
  return data.session.access_token;
 }
 const {data,error}=await client.auth.getSession();
 if(error||!data?.session?.access_token)throw Error("Please sign in to MovieBox first (Account & Sync).");
 return data.session.access_token;
}
async function authorizedSourceRequest(path,options={}){
 const headers={"Accept":"application/json",...(options.body?{"Content-Type":"application/json"}:{})};
 for(let attempt=0;attempt<2;attempt++){
  const token=await accountAccessToken(attempt===1);
  const response=await fetch(API+path,{method:options.method||"GET",headers:{...headers,"Authorization":"Bearer "+token},body:options.body,signal:options.signal});
  if(response.status===401&&attempt===0)continue;
  const payload=await response.json().catch(()=>({}));
  if(response.status===401)throw Error("MovieBox could not verify your login, even after a session refresh. Open Account & Sync to sign in again.");
  if(!response.ok)throw Error(payload.error?.message||"Source service error (HTTP "+response.status+").");
  return payload;
 }
 throw Error("MovieBox could not authorize the source request.");
}
const $=s=>document.querySelector(s);
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const clean=x=>String(x||"").replace(/<[^>]*>/g,"").trim();
const validImage=u=>/^https:\/\//i.test(String(u||""))?u:"";
let saved={};try{const v=JSON.parse(localStorage.getItem(STORE)||"{}");saved=v&&typeof v==="object"&&!Array.isArray(v)?v:{}}catch{}
let results=[],showSaved=false,seq=0,page=1,lastQuery="",request=null,lastCount=0;
let selectedTitle=null,selectedDetails=null,selectedUrl="",sourceAbort=null,playerHls=null,playerSource=null;
const suggestedItems=new Map();
const progressReady=import("./watch-progress.js");
function showProgressSync(state){
 const label=$("#progress-sync-status");
 if(!label)return;
 const text={
  checking:"Checking saved position…",
  ready:"Continue Watching is ready",
  saving:"Saving watch position…",
  saved:"✓ Watch position saved to your account",
  "sign-in":"Progress not saved. Sign in under Account & Sync.",
  error:"Couldn't save watch progress. Check your connection and account."
 }[state]||"";
 label.hidden=!text;
 label.textContent=text;
 label.dataset.state=state;
}
let progressTracker=null,activePlaybackMedia=null;
function currentPlaybackMedia(){
 if(!selectedTitle)return null;
 const isSeries=selectedTitle.type==="TV Show";
 return {provider:selectedTitle.provider,media_id:selectedTitle.id,title:selectedTitle.title,
  poster_url:selectedTitle.image||selectedDetails?.poster_url||null,
  media_type:isSeries?"series":"movie",
  season:isSeries?Number($("#watch-season")?.value||1):0,
  episode:isSeries?Number($("#watch-episode")?.value||1):0};
}
progressReady.then(mod=>{
 progressTracker=mod.createPlaybackTracker($("#watch-video"),()=>activePlaybackMedia,setWatchStatus,showProgressSync);
}).catch(()=>{});
function resumeMessage(saved){
 const container=$("#resume-notice");
 if(!saved){container.hidden=true;return}
 const seconds=Number(saved.position_seconds||0);
 $("#resume-position").textContent=Math.floor(seconds/60)+"m "+Math.floor(seconds%60)+"s";
 container.hidden=false;
}
const QUALITY_PREF_KEY="moviebox-quality-preference-v1";
let preferredQuality="";
try{preferredQuality=localStorage.getItem(QUALITY_PREF_KEY)||""}catch{}

const normalize=x=>({id:String(x.id?.value||""),provider:String(x.id?.provider||"moviebox"),title:String(x.title||"Untitled"),year:String(x.year||"—"),type:x.media_type==="series"?"TV Show":"Movie",image:validImage(x.poster_url),description:String(x.description||""),seasons:Array.isArray(x.seasons)?x.seasons:[],genres:Array.isArray(x.genres)?x.genres:[],rating:x.imdb_rating||"",duration:x.duration||""});
const key=x=>x.provider+":"+x.id;
const SEARCH_PROVIDERS=[["moviebox","MovieBox"],["fourkhdhub","4KHDHub"],["dramachi","Dramachi"],["bdix_circleftp","CircleFTP"],["bdix_dhakaflix","DhakaFlix"]];
const SEARCH_PROVIDER_TIMEOUT=11000;
const providerLabel=id=>SEARCH_PROVIDERS.find(p=>p[0]===id)?.[1]||id;
function save(){try{localStorage.setItem(STORE,JSON.stringify(saved));window.dispatchEvent(new Event("moviebox:changed"))}catch{alert("Cannot save: browser storage is full.")}count();}
function count(){$("#saved-count").textContent=Object.keys(saved).length}
function status(message){$("#status").textContent=message}
function showResultSection(visible){$("#explore-results-section").hidden=!visible}
function clearSearchResults(){
 if(request){request.abort();request=null}
 seq++;
 lastQuery="";page=1;results=[];lastCount=0;
 showSaved=false;
 $("#saved-filter").classList.remove("selected");
 $("#pager").hidden=true;
 $("#results").replaceChildren();
 showResultSection(false);
}
function activeItems(){return showSaved?Object.values(saved):results.filter(x=>(x.type==="Movie"&&$("#movies").checked)||(x.type==="TV Show"&&$("#series").checked))}
function render(){
 const visible=showSaved||Boolean(lastQuery);
 showResultSection(visible);
 if(!visible)return;
 const items=activeItems();
 $("#results-title").textContent=showSaved?"My watchlist":"MovieBox search results";
 if(showSaved)status(items.length+" saved title"+(items.length===1?"":"s"));
 else if(results.length)status(items.length+" matching title"+(items.length===1?"":"s")+" · Page "+page);
 else if(!lastQuery)status("Enter a title above to search the MovieBox provider.");
 $("#results").innerHTML=items.map(x=>'<article class="discover-card"><div class="discover-poster">'+(x.image?'<img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="'+esc(x.image)+'" alt="Poster for '+esc(x.title)+'">':"▶")+'</div><div class="discover-card-body"><h3>'+esc(x.title)+'</h3><p>'+esc(x.type)+' · '+esc(x.year)+' · '+esc(providerLabel(x.provider))+'</p><div class="discover-card-actions"><button data-detail="'+esc(key(x))+'">Details</button><button class="'+(saved[key(x)]?"saved":"")+'" data-save="'+esc(key(x))+'">'+(saved[key(x)]?"♥ Saved":"♡ Save")+'</button></div></div></article>').join("")||'<div class="discover-message">'+(showSaved?"No saved titles yet.":"No matching titles to display.")+'</div>';
 $("#pager").hidden=showSaved||!lastQuery;
 $("#page-number").textContent="Page "+page;
 $("#prev-page").disabled=page<=1;
 $("#next-page").disabled=lastCount===0;
}
async function requestJSON(path, signal){
 const controller=new AbortController();
 let timedOut=false;
 const abort=()=>controller.abort();
 if(signal?.aborted)controller.abort();
 else signal?.addEventListener("abort",abort,{once:true});
 const timeout=setTimeout(()=>{timedOut=true;controller.abort()},18000);
 try{
  const response=await fetch(API+path,{headers:{Accept:"application/json"},signal:controller.signal});
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(body.error?.message||"API error "+response.status);
  return body;
 }catch(error){
  if(timedOut)throw new Error("The MovieBox server took too long to respond. Try again.");
  throw error;
 }finally{
  clearTimeout(timeout);
  signal?.removeEventListener("abort",abort);
 }
}
// Reopening the same search/page should not repeatedly wake a sleeping backend.
const SEARCH_CACHE_TTL=2*60*1000;
const searchCache=new Map();
function searchCacheKey(q,provider,page){
 return provider+"|"+page+"|"+q.toLocaleLowerCase();
}
function rememberSearch(k,raw){
 searchCache.delete(k);
 searchCache.set(k,{savedAt:Date.now(),items:raw});
 while(searchCache.size>16)searchCache.delete(searchCache.keys().next().value);
}
async function search(q,targetPage=1){
 q=q.trim();if(q.length<2){clearSearchResults();return;}
 if(request)request.abort();
 request=new AbortController();
 const signal=request.signal,call=++seq;
 showSaved=false;$("#saved-filter").classList.remove("selected");
 lastQuery=q;page=targetPage;results=[];lastCount=0;
 showResultSection(true);
 const selectedProvider=$("#provider").value;
 const providers=selectedProvider==="all"?SEARCH_PROVIDERS:SEARCH_PROVIDERS.filter(p=>p[0]===selectedProvider);
 const providerText=selectedProvider==="all"?"All providers":providerLabel(selectedProvider);
 const cacheKey=searchCacheKey(q,selectedProvider,page);
 const cached=searchCache.get(cacheKey);
 if(cached&&Date.now()-cached.savedAt<SEARCH_CACHE_TTL){
  results=cached.items.map(normalize).filter(x=>x.id);
  lastCount=cached.maxCount;
  render();
  status(results.length+" titles · Cached "+providerText+" search");
  return;
 }
 $("#results-title").textContent="Search results · "+providerText;
 $("#results").innerHTML='<div class="discover-message">Searching '+esc(providerText)+'…</div>';
 $("#pager").hidden=true;
 status("Searching "+providerText+"…");
 const found=new Map();
 let successes=0,failures=0,maxCount=0;
 async function fetchProvider([id,label]){
  const controller=new AbortController();
  const abort=()=>controller.abort();
  let timedOut=false;
  if(signal.aborted)controller.abort();
  else signal.addEventListener("abort",abort,{once:true});
  const timer=setTimeout(()=>{timedOut=true;controller.abort()},SEARCH_PROVIDER_TIMEOUT);
  try{
   const data=await requestJSON("/api/search?provider="+encodeURIComponent(id)+
    "&query="+encodeURIComponent(q)+"&page="+page,controller.signal);
   if(signal.aborted||call!==seq)return;
   const raw=Array.isArray(data.items)?data.items:[];
   successes++;maxCount=Math.max(maxCount,raw.length);
   for(const item of raw){
    const mapped=normalize(item);
    mapped.provider=id;
    if(mapped.id)found.set(key(mapped),mapped);
   }
   results=Array.from(found.values());lastCount=maxCount;
   render();
   status(results.length+" titles · "+successes+" of "+providers.length+" providers responded");
  }catch(error){
   if(!signal.aborted&&call===seq){
    failures++;
    console.warn("Search provider unavailable:",id,timedOut?"timeout":String(error?.message||error));
   }
  }finally{
   clearTimeout(timer);signal.removeEventListener("abort",abort);
  }
 }
 await Promise.all(providers.map(fetchProvider));
 if(signal.aborted||call!==seq)return;
 results=Array.from(found.values());lastCount=maxCount;
 if(successes){
  if(!failures){
   rememberSearch(cacheKey,results.map(x=>({
    id:{provider:x.provider,value:x.id},title:x.title,year:x.year,
    media_type:x.type==="TV Show"?"series":"movie",poster_url:x.image,
    description:x.description,genres:x.genres,imdb_rating:x.rating,duration:x.duration
   })));
   Object.assign(searchCache.get(cacheKey),{maxCount,successes});
  }
  render();
  status(results.length+" titles · "+successes+" of "+providers.length+
   " providers responded"+(failures?" · Partial results ("+failures+" unavailable)":""));
  if(!results.length)$("#results").innerHTML='<div class="discover-message">No matching titles returned by the available providers.</div>';
 }else{
  $("#results").innerHTML='<div class="discover-message">Selected provider search is unavailable. Try again later.</div>';
  $("#pager").hidden=true;
  status("Search unavailable: "+providerText+".");
 }
}

function findItem(id){return results.find(x=>key(x)===id)||saved[id]||suggestedItems.get(id)}
const DETAILS_CACHE_TTL=6*60*60*1000;
const DETAILS_CACHE_KEY="moviebox-details-cache-v1";
let detailSequence=0;
let pendingEpisodeSelection=null;
const detailMemory=new Map();
try{
 const cache=JSON.parse(localStorage.getItem(DETAILS_CACHE_KEY)||"{}");
 for(const [k,entry] of Object.entries(cache)){
  if(entry&&Date.now()-entry.savedAt<DETAILS_CACHE_TTL&&entry.data&&typeof entry.data==="object")detailMemory.set(k,entry);
 }
}catch{}
function storeDetails(id,details){
 const entry={savedAt:Date.now(),data:details};
 detailMemory.set(id,entry);
 try{
  const values=Array.from(detailMemory.entries()).filter(([,x])=>Date.now()-x.savedAt<DETAILS_CACHE_TTL).slice(-24);
  localStorage.setItem(DETAILS_CACHE_KEY,JSON.stringify(Object.fromEntries(values)));
 }catch{}
}
async function getDetails(x){
 const id=key(x);
 const cached=detailMemory.get(id);
 if(cached&&Date.now()-cached.savedAt<DETAILS_CACHE_TTL)return cached.data;
 try{
  const response=await requestJSON("/api/details?provider="+encodeURIComponent(x.provider)+"&id="+encodeURIComponent(x.id));
  const data=response.item;
  if(!data||typeof data!=="object"||Array.isArray(data)||!Object.keys(data).length){
   throw Error("MovieBox returned no details for this title.");
  }
  storeDetails(id,data);
  return data;
 }catch(error){
  // A previously verified details record is better than an empty modal
  // during temporary provider downtime. Watch Now still fetches fresh sources.
  if(cached?.data&&Object.keys(cached.data).length)return cached.data;
  throw error;
 }
}
function trailerUrl(details){
 const raw=String(details?.trailer_url||details?.trailer?.url||"");
 if(!raw)return "";
 try{
  const u=new URL(raw);
  if(u.protocol!=="https:")return "";
  if(["www.youtube.com","youtube.com","m.youtube.com"].includes(u.hostname)){
   if(u.pathname!=="/watch")return "";
   const id=u.searchParams.get("v")||"";
   return /^[A-Za-z0-9_-]{11}$/.test(id)?"https://www.youtube.com/watch?v="+id:"";
  }
  if(u.hostname==="youtu.be"&&/^\/[A-Za-z0-9_-]{11}$/.test(u.pathname))return "https://www.youtube.com/watch?v="+u.pathname.slice(1);
 }catch{}
 return "";
}
function relatedTitles(title,details){
 const sameType=Object.values(saved).concat(Array.from(suggestedItems.values()),results)
  .filter(x=>x&&x.id&&key(x)!==key(title)&&x.type===title.type&&x.provider===title.provider);
 const unique=new Map();
 for(const item of sameType)if(!unique.has(key(item)))unique.set(key(item),item);
 return Array.from(unique.values()).slice(0,6);
}
function renderDetails(x,details){
 const genres=Array.isArray(details.genres)?details.genres:[],
  seasons=Array.isArray(details.seasons)?details.seasons:[],
  image=validImage(details.poster_url||x.image);
 const cast=Array.isArray(details.cast)?details.cast.map(actor=>typeof actor==="string"?actor:actor?.name).filter(x=>typeof x==="string"&&x.trim()).slice(0,10):[];
 const trailer=trailerUrl(details);
 const seasonHtml=seasons.length?'<section class="detail-episodes"><h3>Seasons & episodes</h3>'+
  '<div class="detail-seasons">'+seasons.map((season,i)=>{
   const episodes=Array.isArray(season.episodes)?season.episodes:[];
   return '<details'+(i===0?' open':'')+'><summary>Season '+esc(season.number)+' · '+episodes.length+' episodes</summary>'+
    '<div class="detail-episode-list">'+episodes.map(ep=>
     '<div class="detail-episode"><span>Episode '+esc(ep.number)+(ep.title?' · '+esc(ep.title):'')+'</span>'+
     '<button type="button" data-watch-season="'+esc(season.number)+'" data-watch-episode="'+esc(ep.number)+'">▶ Watch</button></div>').join("")+
    (episodes.length?'':'<p class="detail-muted">Episodes have not been listed by MovieBox.</p>')+'</div></details>';
  }).join("")+'</div></section>':"";
 const recommendations=relatedTitles(x,details);
 for(const item of recommendations)suggestedItems.set(key(item),item);
 const more=recommendations.length?'<section class="detail-related"><h3>More from your saved & discovered titles</h3>'+
  '<div class="detail-related-list">'+recommendations.map(item=>'<button type="button" data-related="'+esc(key(item))+'">'+
   (validImage(item.image)?'<img src="'+esc(validImage(item.image))+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'<span>▶</span>')+
   '<span>'+esc(item.title)+'</span></button>').join("")+'</div></section>':"";
 return '<div class="detail-layout"><div class="detail-poster">'+(image?'<img referrerpolicy="no-referrer" src="'+esc(image)+'" alt="">':'<div class="detail-image-fallback">▶</div>')+
  '</div><div class="detail-info"><div class="detail-meta">'+esc(x.type)+' · '+esc(details.year||x.year)+
   (details.imdb_rating?' · ★ '+esc(details.imdb_rating):'')+'</div>'+
   (details.tagline?'<h3>'+esc(clean(details.tagline))+'</h3>':'')+
   '<p>'+esc(clean(details.description)||"No description available.")+'</p>'+
   (genres.length?'<div class="detail-tags">'+genres.slice(0,8).map(g=>'<span>'+esc(g)+'</span>').join("")+'</div>':'')+
   (details.duration?'<p class="detail-muted">Duration: '+esc(details.duration)+'</p>':'')+
   (cast.length?'<p class="detail-muted"><strong>Cast:</strong> '+cast.map(esc).join(", ")+'</p>':'')+
   '<div class="detail-primary-actions"><button class="discover-button" type="button" id="watch-now">▶ Watch Now</button>'+
   (trailer?'<a class="detail-trailer" href="'+esc(trailer)+'" target="_blank" rel="noopener noreferrer">Watch trailer ↗</a>':'')+
   '<button type="button" class="detail-save" id="detail-save">'+(saved[key(x)]?'♥ Saved':'♡ Save')+'</button></div>'+
   '<p class="form-help">Sources require your MovieBox login. Availability and codec support vary.</p></div></div>'+
   seasonHtml+more;
}
async function detail(id,goStraightToWatch=false){
 const x=findItem(id);if(!x)return;
 const call=++detailSequence;
 selectedTitle=x;selectedDetails=null;
 $("#detail-title").textContent=x.title;
 const box=$("#detail-content");
 box.innerHTML='<p class="form-help">Loading MovieBox details…</p>';
 if(!goStraightToWatch&&!$("#detail").open)$("#detail").showModal();
 try{
  const d=await getDetails(x);
  if(call!==detailSequence||(!goStraightToWatch&&!$("#detail").open))return;
  selectedTitle=x;selectedDetails=d;
  if(goStraightToWatch){openWatch(true);return;}
  box.innerHTML=renderDetails(x,d);
 }catch(e){
  if(call!==detailSequence)return;
  if(goStraightToWatch){status("Could not open Watch Now: "+e.message);return}
  box.innerHTML='<p class="detail-muted">Could not load details: '+esc(e.message)+'</p>'+
   '<button type="button" id="detail-retry">Try again</button>';
 }
}

// Explore shelves are verified against the live MovieBox-TUI search catalog.
// Candidates are only displayed when MovieBox returns an exact title match.
// This does NOT claim that the title has a verified video stream.
const RECOMMENDATION_CATEGORIES=["hollywood","bollywood","indian-series","series"];
const RECO_STORAGE="moviebox-recommendations-v5";
const RECO_VERSION=5;
const RECO_TTL=12*60*60*1000;
const RECO_MAX_SEEDS=6;
const RECO_SEARCH_TIMEOUT=6500;
const RECO_FEED_TIMEOUT=14000;
const RECO_MAX_CONCURRENT=4;
// Metadata release dates are independent of provider catalogs. Exclude the
// unavailable MovieBox endpoint from recommendation matching.
const RECO_PROVIDER_MOVIES=["fourkhdhub","bdix_dhakaflix","bdix_circleftp"];
const RECO_PROVIDER_SERIES=["dramachi","fourkhdhub","bdix_dhakaflix","bdix_circleftp"];
const recoProviders=category=>(category==="series"||category==="indian-series")?RECO_PROVIDER_SERIES:RECO_PROVIDER_MOVIES;
let recommendationSequence=0;
const recommendationStarted=new Set();
const recommendationControllers=new Set();
let recoInFlight=0;
const recoQueue=[];
function recoEnqueue(work){
 return new Promise((resolve,reject)=>{
  recoQueue.push({work,resolve,reject});
  recoPump();
 });
}
function recoPump(){
 while(recoInFlight<RECO_MAX_CONCURRENT&&recoQueue.length){
  const item=recoQueue.shift();
  recoInFlight++;
  Promise.resolve().then(item.work).then(item.resolve,item.reject).finally(()=>{
   recoInFlight--;recoPump();
  });
 }
}
function normalizedTitle(title){
 return String(title||"").toLowerCase()
  .replace(/\[(?:hindi|english|tamil|telugu|dubbed)[^\]]*\]/gi,"")
  .replace(/\s*\((?:19|20)\d{2}\)\s*$/,"")
  .replace(/[^a-z0-9]+/g," ").trim();
}
function candidateMatch(item,candidate,category){
 const title=typeof candidate==="string"?candidate:candidate?.title;
 if(!item.id||!recoProviders(category).includes(item.provider)||normalizedTitle(item.title)!==normalizedTitle(title))return false;
 if(category==="series"||category==="indian-series"){
  if(item.type!=="TV Show")return false;
 }else if(item.type!=="Movie")return false;
 const releaseYear=Number(candidate?.year);
 const itemYear=Number.parseInt(item.year,10);
 if(Number.isInteger(releaseYear)&&releaseYear>=1900&&Number.isInteger(itemYear)&&Math.abs(itemYear-releaseYear)>1)return false;
 return true;
}
function cachedRecommendations(){
 try{
  const data=JSON.parse(localStorage.getItem(RECO_STORAGE)||"null");
  if(data&&data.version===RECO_VERSION&&data.categories&&data.checkedAt
    &&RECOMMENDATION_CATEGORIES.every(k=>Array.isArray(data.categories[k])))return data;
 }catch{}
 return null;
}
function cacheRecommendationCategory(category,items){
 try{
  const old=cachedRecommendations();
  const categories={},checkedAt={};
  for(const k of RECOMMENDATION_CATEGORIES){
   categories[k]=k===category?items:(old?.categories[k]||[]);
   checkedAt[k]=k===category?Date.now():(old?.checkedAt[k]||0);
  }
  localStorage.setItem(RECO_STORAGE,JSON.stringify({version:RECO_VERSION,categories,checkedAt}));
 }catch{}
}
function renderRecommendationSection(category,items,busy=false){
 const area=$("#reco-"+category);
 if(!area)return;
 area.replaceChildren();
 if(busy){
  const state=document.createElement("p");state.className="explore-reco-loading";
  state.textContent="Checking recently released titles across available providers…";
  area.appendChild(state);return;
 }
 if(!items.length){
  const state=document.createElement("p");state.className="explore-reco-empty";
  state.textContent="No recent catalog matches from available providers yet. Try Refresh or search above.";
  area.appendChild(state);return;
 }
 for(const item of items){
  const id=key(item);
  suggestedItems.set(id,item);
  const card=document.createElement("article");card.className="explore-reco-card";
  const image=document.createElement("div");image.className="explore-reco-art";
  if(item.image){
   const poster=document.createElement("img");poster.src=item.image;poster.alt="";
   poster.loading="lazy";poster.decoding="async";poster.referrerPolicy="no-referrer";image.appendChild(poster);
  }else image.textContent=item.type==="TV Show"?"▤":"▶";
  const body=document.createElement("div");body.className="explore-reco-card-body";
  const label=document.createElement("p");label.className="explore-reco-label";
  label.textContent=providerLabel(item.provider)+" · "+item.type+" · "+(item.releaseDate?"Released "+item.releaseDate:(item.year==="—"?"Catalog match":item.year+" catalog"));
  const title=document.createElement("h4");title.textContent=item.title;
  const controls=document.createElement("div");controls.className="explore-reco-actions";
  const watch=document.createElement("button");watch.type="button";watch.className="explore-reco-watch";
  watch.textContent="▶ Watch Now";watch.dataset.recoWatch=id;watch.setAttribute("aria-label","Watch "+item.title);
  const details=document.createElement("button");details.type="button";details.className="explore-reco-details";
  details.textContent="Details";details.dataset.recoDetail=id;
  controls.append(watch,details);body.append(label,title,controls);card.append(image,body);area.append(card);
 }
}
async function fetchReleaseCandidates(category,generation){
 const controller=new AbortController();
 recommendationControllers.add(controller);
 const timeout=setTimeout(()=>controller.abort(),RECO_FEED_TIMEOUT);
 try{
  const data=await requestJSON("/api/recent?category="+encodeURIComponent(category),controller.signal);
  if(generation!==recommendationSequence)return [];
  return (Array.isArray(data.candidates)?data.candidates:[])
   .filter(x=>x&&typeof x.title==="string"&&x.title.trim().length>=2
    &&x.title.length<=100&&Number.isInteger(x.year)).slice(0,RECO_MAX_SEEDS);
 }finally{clearTimeout(timeout);recommendationControllers.delete(controller)}
}
async function findRecommendation(candidate,category,generation){
 // Keep requests globally bounded across the four shelves. Each failed
 // alternative provider is skipped without dropping other matching results.
 let successfulProviders=0;
 for(const provider of recoProviders(category)){
  if(generation!==recommendationSequence)return null;
  let match=null;
  try{
   match=await recoEnqueue(async()=>{
    if(generation!==recommendationSequence)return null;
    const controller=new AbortController();recommendationControllers.add(controller);
    const timer=setTimeout(()=>controller.abort(),RECO_SEARCH_TIMEOUT);
    try{
     const path="/api/search?provider="+encodeURIComponent(provider)+
      "&query="+encodeURIComponent(candidate.title)+"&page=1";
     const data=await requestJSON(path,controller.signal);
     if(generation!==recommendationSequence)return null;
     successfulProviders++;
     const list=Array.isArray(data.items)?data.items.map(normalize):[];
     return list.find(item=>item.provider===provider&&candidateMatch(item,candidate,category))||null;
    }finally{clearTimeout(timer);recommendationControllers.delete(controller)}
   });
  }catch(error){
   if(generation!==recommendationSequence)return null;
   console.warn("Recommendation lookup unavailable:",provider,String(error?.message||error));
  }
  if(match)return {...match,releaseDate:candidate.release_date||null,
   discoverySource:candidate.source||"metadata"};
 }
 if(!successfulProviders&&generation===recommendationSequence)throw Error("All alternative catalog endpoints unavailable");
 return null;
}
async function loadRecommendationCategory(category,generation,force=false){
 if(!RECOMMENDATION_CATEGORIES.includes(category)||generation!==recommendationSequence)return;
 if(recommendationStarted.has(category)&&!force)return;
 recommendationStarted.add(category);
 const cached=cachedRecommendations(),prior=force?[]:(cached?.categories[category]||[]);
 if(prior.length)renderRecommendationSection(category,prior);
 else renderRecommendationSection(category,[],true);
 let candidates;
 try{candidates=await fetchReleaseCandidates(category,generation)}
 catch(error){
  if(generation!==recommendationSequence)return;
  if(!prior.length){
   const area=$("#reco-"+category);area.replaceChildren();
   const msg=document.createElement("p");msg.className="explore-reco-empty";
   const message=String(error?.message||"");
   msg.textContent=/(?:404|not found)/i.test(message)?
    "New-release suggestions are being updated. Movie search above is still available.":
    /(?:no release metadata|tmdb_read_access_token|no recent titles)/i.test(message)?
    "No recent titles could be confirmed in this category yet. Try Refresh later or search for a specific title above.":
    /(?:abort|timeout|network|failed to fetch)/i.test(message)?
    "The release feed couldn't connect. Try Refresh shortly.":
    "New releases are temporarily unavailable for this category. Please try Refresh later.";
   area.appendChild(msg);
  }
  return;
 }
 if(generation!==recommendationSequence)return;
 const found=[],seen=new Set();let successes=0,failures=0;
 await Promise.all(candidates.map(async candidate=>{
  if(generation!==recommendationSequence)return;
  try{
   const item=await findRecommendation(candidate,category,generation);
   if(generation!==recommendationSequence)return;
   successes++;
   if(item&&!seen.has(key(item))){
    seen.add(key(item));found.push(item);
    renderRecommendationSection(category,found.slice(0,4));
   }
  }catch{failures++}
 }));
 if(generation!==recommendationSequence)return;
 if(!successes&&failures){
  if(prior.length)renderRecommendationSection(category,prior);
  else renderRecommendationSection(category,[]);
  return;
 }
 renderRecommendationSection(category,found.slice(0,4));
 cacheRecommendationCategory(category,found.slice(0,4));
}
async function loadRecommendations(force=false){
 const shelves=$("#explore-recommendations");if(!shelves)return;
 const cached=!force&&cachedRecommendations();
 if(cached)for(const category of RECOMMENDATION_CATEGORIES)renderRecommendationSection(category,cached.categories[category]);
 const stale=RECOMMENDATION_CATEGORIES.filter(category=>
  force||!cached||Date.now()-(cached.checkedAt[category]||0)>=RECO_TTL);
 if(!stale.length)return;
 recommendationSequence++;recommendationStarted.clear();
 for(const controller of recommendationControllers)controller.abort();
 const generation=recommendationSequence;
 const refresh=$("#recommendations-refresh");refresh.disabled=true;refresh.textContent="Refreshing…";
 if("IntersectionObserver" in window&&!force){
  const observer=new IntersectionObserver(entries=>{
   for(const entry of entries){
    if(!entry.isIntersecting)return;
    const category=entry.target.dataset.recoSection;
    if(category)loadRecommendationCategory(category,generation);
    observer.unobserve(entry.target);
   }
  },{rootMargin:"300px 0px"});
  for(const category of stale)observer.observe(document.querySelector('[data-reco-section="'+category+'"]'));
 }else await Promise.all(stale.map(category=>loadRecommendationCategory(category,generation,force)));
 refresh.disabled=false;refresh.textContent="↻ Refresh";
}
$("#explore-recommendations").addEventListener("click",async event=>{
 const button=event.target.closest("[data-reco-watch],[data-reco-detail]");
 if(!button||button.disabled)return;
 const id=button.dataset.recoWatch||button.dataset.recoDetail;
 button.disabled=true;
 const label=button.textContent;
 button.textContent=button.dataset.recoWatch?"Opening player…":"Opening details…";
 try{
  if(button.dataset.recoWatch)await detail(id,true);
  else await detail(id);
 }finally{
  button.disabled=false;button.textContent=label;
 }
});
$("#recommendations-refresh").addEventListener("click",()=>loadRecommendations(true));
loadRecommendations();

$("#discover-form").addEventListener("submit",e=>{e.preventDefault();search($("#q").value,1)});
$("#provider").addEventListener("change",()=>{if(lastQuery)search(lastQuery,1)});
$("#movies").addEventListener("change",render);$("#series").addEventListener("change",render);
$("#results").addEventListener("click",e=>{const b=e.target.closest("[data-detail],[data-save]");if(!b)return;const id=b.dataset.detail||b.dataset.save;if(b.dataset.detail){detail(id);return;}const x=findItem(id);if(!x)return;if(saved[id])delete saved[id];else saved[id]=x;save();render();});
$("#saved-filter").addEventListener("click",()=>{
 showSaved=!showSaved;
 $("#saved-filter").classList.toggle("selected",showSaved);
 render();
});
$("#q").addEventListener("input",()=>{
 if(!$("#q").value.trim())clearSearchResults();
});
$("#q").addEventListener("search",()=>{
 if(!$("#q").value.trim())clearSearchResults();
});
$("#prev-page").addEventListener("click",()=>{if(page>1)search(lastQuery,page-1)});
$("#next-page").addEventListener("click",()=>{if(lastCount)search(lastQuery,page+1)});
$("#detail-close").addEventListener("click",()=>$("#detail").close());
$("#detail").addEventListener("click",e=>{if(e.target===$("#detail"))$("#detail").close()});

function validStream(url){
 try{
  const u=new URL(url);
  return (u.protocol==="https:"||u.protocol==="http:")&&!u.username&&!u.password;
 }catch{return false}
}
function browserCompatibleURL(url){
 try{return new URL(url).protocol==="https:"}catch{return false}
}
function setWatchStatus(msg){$("#watch-status").textContent=msg}
let playbackAttempt=0;
function haltVideo(){
 if(progressTracker)progressTracker.saveNow();
 playbackAttempt++;
 if(progressTracker)progressTracker.cancelResume();
 activePlaybackMedia=null;
 const v=$("#watch-video");v.pause();
 if(playerHls){playerHls.destroy();playerHls=null}
 v.removeAttribute("src");v.load();v.hidden=true;
}
function clearStream(){
 selectedUrl="";playerSource=null;haltVideo();
 $("#watch-vlc").disabled=true;$("#watch-copy").disabled=true;
 $("#watch-play").disabled=true;$("#watch-fullscreen").disabled=true;
}
function isHlsStream(url){
 try{const u=new URL(url);return u.pathname.toLowerCase().endsWith(".m3u8")}catch{return false}
}
function movieLinkInfo(url){
 try{
  const u=new URL(url);
  const hevc=/(?:^|\/)h265(?:\/|$)/i.test(u.pathname)||/(?:hevc|h265)/i.test(u.searchParams.get("codec")||"");
  // Some providers use t as an expiry timestamp. Treat it as an indicator, not a guarantee.
  const timestamp=u.searchParams.get("t")||"";
  const expires=/^1\d{9}$/.test(timestamp)?Number(timestamp)*1000:null;
  const expired=expires!==null&&expires<Date.now();
  return {hevc,expires,expired};
 }catch{return {hevc:false,expires:null,expired:false}}
}
function hevcSupport(){
 const video=$("#watch-video");
 return video.canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"')||video.canPlayType('video/mp4; codecs="hev1.1.6.L93.B0"');
}
function browserCanTry(url,capabilities){
 if(!validStream(url))return false;
 // An ordinary HTTPS MP4 can be attempted directly even when provider metadata
 // lists extra headers. <video> cannot attach arbitrary headers; playback may
 // still fail, but rejecting it before testing prevents usable sources on iOS.
 if(browserCompatibleURL(url)){
  try{
   const path=new URL(url).pathname.toLowerCase();
   const looksLikeVideo=[".mp4",".m4v",".webm",".m3u8"].some(ext=>path.endsWith(ext));
   return looksLikeVideo||Boolean(capabilities.direct&&!capabilities.needsHeaders);
  }catch{return false}
 }
 // The HTTP gateway cannot forward provider-specific headers and requires a
 // provider-verified direct file and an operator-approved hostname.
 return capabilities.direct&&!capabilities.needsHeaders&&url.startsWith("http://")&&!isHlsStream(url);
}
async function browserPlaybackURL(url,capabilities){
 if(browserCompatibleURL(url))return url;
 if(!browserCanTry(url,capabilities))throw Error("This source cannot use the in-app player.");
 const result=await authorizedSourceRequest("/api/playback/prepare",{
  method:"POST",body:JSON.stringify({url,direct_file:capabilities.direct,needs_headers:capabilities.needsHeaders})
 });
 if(typeof result.playback_url!=="string"||!/^\/api\/playback\/file\/[0-9a-f]{64}$/.test(result.playback_url))
  throw Error("The server returned an invalid playback address.");
 return API+result.playback_url;
}
async function playInBrowser(){
 const source=playerSource;
 if(!source||!browserCanTry(selectedUrl,source)){
  setWatchStatus("This source cannot be played directly by the browser. Select another source or use VLC.");
  return;
 }
 const info=movieLinkInfo(selectedUrl);
 if(info.expired){
  setWatchStatus("This signed link appears expired. Choose Find sources to request a new one.");
  return;
 }
 const chosenURL=selectedUrl,video=$("#watch-video");
 haltVideo();
 activePlaybackMedia=currentPlaybackMedia();
 resumeMessage(null);
 showProgressSync("checking");
 const attempt=playbackAttempt;
 video.hidden=false;
 $("#watch-fullscreen").disabled=false;
 $("#watch-play").disabled=true;
 setWatchStatus("Opening source in MovieBox…");
 try{
  const playbackURL=await browserPlaybackURL(chosenURL,source);
  if(attempt!==playbackAttempt||!$("#watch-dialog").open)return;
  // Restore the movie/episode timestamp only when native seeking is supported.
  const tracker=progressTracker||(await progressReady).createPlaybackTracker(video,()=>activePlaybackMedia,setWatchStatus,showProgressSync);
  if(!progressTracker)progressTracker=tracker;
  const resume=await tracker.prepareResume(activePlaybackMedia);
  if(attempt!==playbackAttempt||!$("#watch-dialog").open)return;
  resumeMessage(resume);
  if(isHlsStream(playbackURL)&&window.Hls?.isSupported()){
   playerHls=new window.Hls({enableWorker:true,maxBufferLength:35});
   playerHls.on(window.Hls.Events.ERROR,(_,event)=>{
    if(attempt!==playbackAttempt||!event.fatal)return;
    const detail=event.type===window.Hls.ErrorTypes.MEDIA_ERROR?
     "This browser couldn't decode the HLS video. Try a different quality or VLC.":
     "The HLS stream couldn't load. The host may block cross-origin access, or the link may have expired.";
    setWatchStatus(detail);
   });
   playerHls.on(window.Hls.Events.MANIFEST_PARSED,()=>{
    if(attempt!==playbackAttempt)return;
    video.play().catch(err=>{
     if(attempt!==playbackAttempt)return;
     setWatchStatus(err.name==="NotAllowedError"?
      "Tap the Play control in the video to begin on this device.":
      "Could not start HLS playback: "+err.message);
    });
   });
   playerHls.attachMedia(video);
   playerHls.loadSource(playbackURL);
   setWatchStatus("Loading HLS movie in MovieBox…");
  }else{
   video.src=playbackURL;video.load();
   try{
    await video.play();
    if(attempt===playbackAttempt)setWatchStatus("Playing inside MovieBox.");
   }catch(err){
    if(attempt!==playbackAttempt)return;
    if(err.name==="NotAllowedError"){
     setWatchStatus("Tap Play on the video to start. Your browser blocked automatic playback.");
    }else if(err.name!=="AbortError"){
     setWatchStatus("Browser playback couldn't start. The link may be unavailable, require provider headers, or use an unsupported codec. Try another source.");
    }
   }
  }
 }catch(err){
  if(attempt!==playbackAttempt)return;
  setWatchStatus("Browser playback unavailable: "+(err.message||"Check source access.")+" Try another source or VLC.");
 }finally{
  if(attempt===playbackAttempt)$("#watch-play").disabled=false;
 }
}
async function movieFullscreen(){
 const v=$("#watch-video");if(v.hidden)return;
 try{
  if(document.fullscreenElement)await document.exitFullscreen();
  else if(v.requestFullscreen)await v.requestFullscreen();
  else if(typeof v.webkitEnterFullscreen==="function")v.webkitEnterFullscreen();
 }catch{setWatchStatus("Fullscreen isn't supported on this browser or device.")}
}
function watchClose(){
 if(sourceAbort)sourceAbort.abort();sourceAbort=null;clearStream();
 $("#watch-dialog").close();
}
function openWatch(autoFind=false){
 if(!selectedTitle)return;
 if($("#detail").open)$("#detail").close();
 clearStream();
 $("#watch-title").textContent="Watch · "+selectedTitle.title;
 $("#watch-sources").replaceChildren();
 $("#watch-episode-selectors").replaceChildren();
 const dubs=Array.isArray(selectedDetails?.dubs)?selectedDetails.dubs:[];
 if(dubs.length){
  const label=document.createElement("label");
  label.textContent="Audio ";
  const select=document.createElement("select");
  select.id="watch-audio";
  const original=document.createElement("option");
  original.value=selectedTitle.id;
  original.textContent="Original";
  select.appendChild(original);
  for(const dub of dubs){
   const subjectId=String(dub.subject_id||"");
   if(!subjectId||subjectId===selectedTitle.id)continue;
   const opt=document.createElement("option");
   opt.value=subjectId;
   opt.textContent=String(dub.language||dub.label||"Alternate audio");
   select.appendChild(opt);
  }
  const selectedLang=/\[(Hindi|Tamil|Telugu|Kannada|Malayalam)\]/i.exec(selectedTitle.title)?.[1];
  if(selectedLang){
   const match=Array.from(select.options).find(o=>o.textContent.toLowerCase()===selectedLang.toLowerCase());
   if(match)select.value=match.value;
  }
  label.appendChild(select);
  $("#watch-episode-selectors").appendChild(label);
  select.addEventListener("change",()=>{clearStream();$("#watch-sources").replaceChildren();setWatchStatus("Audio selection changed. Choose Find sources.");});
 }
 const seasons=Array.isArray(selectedDetails?.seasons)?selectedDetails.seasons:[];
 if(seasons.length){
  const season=document.createElement("select"),episode=document.createElement("select");
  season.id="watch-season";episode.id="watch-episode";
  for(const row of seasons){
   const opt=document.createElement("option");
   opt.value=String(row.number);opt.textContent="Season "+row.number;season.appendChild(opt);
  }
  const refresh=()=>{
   const row=seasons.find(x=>String(x.number)===season.value);
   episode.replaceChildren();
   for(const ep of row?.episodes||[]){
    const opt=document.createElement("option");
    opt.value=String(ep.number);
    opt.textContent="Episode "+ep.number+(ep.title?" · "+ep.title:"");
    episode.appendChild(opt);
   }
   if(!episode.options.length){
    const opt=document.createElement("option");opt.value="1";opt.textContent="Episode 1";episode.appendChild(opt);
   }
   clearStream();$("#watch-sources").replaceChildren();
  };
  season.addEventListener("change",refresh);
  const ls=document.createElement("label");ls.textContent="Season ";ls.appendChild(season);
  const le=document.createElement("label");le.textContent="Episode ";le.appendChild(episode);
  $("#watch-episode-selectors").append(ls,le);
  refresh();
  const params=new URLSearchParams(location.search);
  if(params.has("progress")||pendingEpisodeSelection){
   const wantedSeason=pendingEpisodeSelection?.season||params.get("season");
   const wantedEpisode=pendingEpisodeSelection?.episode||params.get("episode");
   if(wantedSeason&&Array.from(season.options).some(o=>o.value===wantedSeason)){
    season.value=wantedSeason;refresh();
    if(wantedEpisode&&Array.from(episode.options).some(o=>o.value===wantedEpisode))episode.value=wantedEpisode;
   }
  }
 }
 pendingEpisodeSelection=null;
 setWatchStatus("Your MovieBox account authorizes source lookup automatically. No separate token required.");
 resumeMessage(null);
 showProgressSync("");
 $("#watch-dialog").showModal();
 if(autoFind)queueMicrotask(()=>{if($("#watch-dialog").open)loadSources()});
}
// External VLC launchers receive only a URL, not MovieBox-TUI's request headers.
// Do not advertise resolver pages or header-bound media as ready-to-play VLC files.
function vlcURLReady(url,capabilities){
 // A provider's suggested headers don't always mean VLC requires them.
 // Only allow a header-marked link after the server has resolved it to direct media.
 return validStream(url)&&capabilities?.direct===true&&
  (!capabilities.needsHeaders||capabilities.serverResolved===true)&&
  !movieLinkInfo(url).expired;
}
function sourceScore(source){
 if(!source.browserReady||source.expired)return -1000;
 let score=0;
 if(source.url.startsWith("https://"))score+=100;
 if(source.url.startsWith("http://"))score-=70;
 if(source.needsHeaders)score-=30;
 const hevc=source.hevc||/(?:hevc|h265)/i.test(source.codec);
 if(hevc&&!hevcSupport())return -1000;
 if(hevc&&hevcSupport())score+=5;
 if(/(?:^|[^a-z])(?:h264|avc)(?:[^a-z]|$)/i.test(source.codec))score+=35;
 if(isHlsStream(source.url))score+=10;
 // 720p is an efficient default on phones; users can select higher quality.
 if(preferredQuality&&source.quality.toLowerCase()===preferredQuality.toLowerCase())score+=40;
 if(source.quality.match(/720p/i))score+=18;
 else if(source.quality.match(/1080p/i))score+=12;
 else if(source.quality.match(/480p/i))score+=8;
 return score;
}
function orderSources(releases){
 const list=[];
 for(const [releaseIndex,rel] of releases.entries()){
  for(const [mirrorIndex,mirror] of (Array.isArray(rel.mirrors)?rel.mirrors:[]).entries()){
   const url=String(mirror.resolver_url||"");
   if(!validStream(url))continue;
   const headers=Array.isArray(mirror.headers)?mirror.headers:[];
   const info=movieLinkInfo(url);
   const direct=mirror.direct_file===true,needsHeaders=headers.length>0;
   list.push({rel,mirror,releaseIndex,mirrorIndex,url,direct,needsHeaders,hevc:info.hevc,
    expired:info.expired,codec:String(rel.codec||""),
    quality:String(rel.quality||""),browserReady:browserCanTry(url,{direct,needsHeaders})});
  }
 }
 return list.sort((a,b)=>sourceScore(b)-sourceScore(a));
}
function releaseRows(releases){
 const dest=$("#watch-sources");dest.replaceChildren();
 const sources=orderSources(releases);
 let browserReady=0;
 let recommended=null;
 sources.forEach(source=>{
  const {rel,mirror,url,direct,needsHeaders,expired}=source;
  if(source.browserReady&&!expired)browserReady++;
  const card=document.createElement("div");card.className="source-row";
  const info=document.createElement("div");
  const title=document.createElement("strong");
  title.textContent=(rel.quality||"Quality unspecified")+" · "+(mirror.label||rel.filename||"Source");
  const sub=document.createElement("small");
  const descriptor=expired?"Signed link may be expired":source.browserReady?
   (url.startsWith("http:")?"Approved gateway required":needsHeaders?"Browser may be blocked by provider headers":"Browser playback supported by format"):
   needsHeaders?"Requires provider headers (URL alone may fail in VLC)":direct?"Direct file · VLC may work":"Resolver address · not a verified VLC video";
  sub.textContent=[source.codec,source.hevc?"H.265 / HEVC":null,rel.language,
   rel.size_bytes?Math.round(rel.size_bytes/1048576)+" MB":null,descriptor].filter(Boolean).join(" · ");
  info.append(title,sub);card.appendChild(info);
  const btn=document.createElement("button");btn.type="button";
  const needsResolution=selectedTitle?.provider==="fourkhdhub"&&(!direct||needsHeaders);
  btn.textContent=needsResolution?"Resolve":"Select";
  const capabilities={direct,needsHeaders,browserReady:source.browserReady};
  btn.addEventListener("click",()=>needsResolution?
   resolveFourkMirror(source,card,btn):chooseStream(url,card,capabilities,source.quality));
  card.appendChild(btn);dest.appendChild(card);
  if(!recommended&&sourceScore(source)>0)recommended={url,card,capabilities};
 });
 if(recommended){
  chooseStream(recommended.url,recommended.card,recommended.capabilities);
  recommended.card.classList.add("recommended");
  const mark=document.createElement("span");mark.className="source-recommended";mark.textContent="Suggested for browser";
  recommended.card.querySelector("strong").append(" ",mark);
 }
 return {available:sources.length,browserReady,recommended:Boolean(recommended)};
}
async function resolveFourkMirror(source,card,button){
 const title=selectedTitle;
 if(!title||title.provider!=="fourkhdhub"||button.disabled)return;
 const controller=sourceAbort;
 if(!controller||controller.signal.aborted)return;
 const isSeries=title.type==="TV Show";
 const season=isSeries?Number($("#watch-season")?.value||1):0;
 const episode=isSeries?Number($("#watch-episode")?.value||1):0;
 const id=$("#watch-audio")?.value||title.id;
 button.disabled=true;button.textContent="Resolving…";
 setWatchStatus("Checking this 4KHDHub mirror for a playable video…");
 try{
  const resolved=await authorizedSourceRequest("/api/resolve",{
   method:"POST",signal:controller.signal,
   body:JSON.stringify({provider:"fourkhdhub",id,season,episode,
    release_index:source.releaseIndex,mirror_index:source.mirrorIndex})
  });
  if(controller.signal.aborted||selectedTitle!==title||!$("#watch-dialog").open)return;
  if(!validStream(resolved.url))throw Error("The resolver returned no usable HTTP/HTTPS video URL.");
  const relayPath=typeof resolved.relay_url==="string"&&
   /^\/api\/playback\/file\/[0-9a-f]{64}$/.test(resolved.relay_url)
   ?resolved.relay_url:null;
  const viaRelay=Boolean(relayPath)&&!resolved.requires_local_relay;
  const mediaURL=viaRelay?API+relayPath:resolved.url;
  const capabilities={
   direct:viaRelay||(resolved.direct_file===true&&!resolved.requires_local_relay),
   needsHeaders:!viaRelay&&resolved.needs_headers===true,
   browserReady:false,
   serverResolved:!viaRelay,
  };
  capabilities.browserReady=browserCanTry(mediaURL,capabilities);
  if(resolved.requires_local_relay){
   button.textContent="Needs DASH relay";
   setWatchStatus(resolved.note||"This DASH stream needs MovieBox-TUI's local relay. It cannot be played directly by this web app.");
   return;
  }
  chooseStream(mediaURL,card,capabilities,source.quality);
  button.textContent=viaRelay?"Selected · Relay":"Selected";
  const summary=card.querySelector("small");
  if(summary)summary.textContent=(source.quality||"Source")+
   (viaRelay?" · Authenticated relay ready · Limited session":
    " · Resolved media"+(capabilities.needsHeaders?" · Header hints listed · Try in VLC":" · Direct link"));
  setWatchStatus(viaRelay?
   "An authorized, temporary relay link is ready. Try Play in browser or Open in VLC. Large files and unsupported codecs may still fail.":
   (resolved.note||"Media source resolved. Try playback if compatible."));
 }catch(error){
  if(error.name!=="AbortError"&&!controller.signal.aborted){
   button.textContent="Retry resolve";
   setWatchStatus("Source could not be resolved: "+String(error.message||error));
  }
 }finally{
  button.disabled=false;
 }
}
function chooseStream(url,card,capabilities,userQuality){
 if(userQuality){preferredQuality=userQuality;try{localStorage.setItem(QUALITY_PREF_KEY,userQuality)}catch{}}
 if(!validStream(url))return;
 selectedUrl=url;
 document.querySelectorAll(".source-row").forEach(x=>x.classList.remove("chosen"));
 card.classList.add("chosen");
 $("#watch-copy").disabled=false;
 $("#watch-vlc").disabled=!vlcURLReady(url,capabilities);
 $("#watch-vlc").textContent=capabilities.needsHeaders&&capabilities.serverResolved?"Try in VLC":"Open in VLC";
 haltVideo();playerSource=capabilities;
 $("#watch-play").disabled=!capabilities.browserReady;
 $("#watch-fullscreen").disabled=true;
 const info=movieLinkInfo(url);
 if(info.expired){
  setWatchStatus("This URL appears expired. Open in VLC is disabled. Select Find sources to request a fresh link.");
 }else if(capabilities.needsHeaders){
  setWatchStatus(capabilities.serverResolved?"This is a resolved direct media URL. Try in VLC may work without the provider's suggested headers; if VLC rejects it, choose another source. Browser playback is not guaranteed.":"This source requires provider HTTP headers. Open in VLC is disabled for unverified links; select Resolve to check it first.");
 }else if(!capabilities.direct){
  setWatchStatus("This is a resolver address, not a verified direct media file. Open in VLC is disabled; choose a direct source instead.");
 }else if(info.hevc&&!hevcSupport()){
  setWatchStatus("H.265/HEVC may not decode in this browser. You can try a direct source in VLC if the host permits playback, or choose H.264.");
 }else if(capabilities.browserReady){
  setWatchStatus(url.startsWith("http:")?"HTTP media selected. Play in browser will request a secure link from your approved media gateway.":"This HTTPS source may play in MovieBox. Select Play in browser"+(isHlsStream(url)?" for HLS.":"."));
 }else{
  setWatchStatus("HTTP direct media selected. VLC may work if the host permits playback; Copy URL is also available. Browser playback is disabled on this HTTPS website.");
 }
}
async function loadSources(){
 if(!selectedTitle)return;

 if(sourceAbort)sourceAbort.abort();
 sourceAbort=new AbortController();
 const b=$("#load-sources");b.disabled=true;clearStream();
 $("#watch-sources").replaceChildren();
 setWatchStatus("Requesting source listings from your Rust API…");
 const isSeries=selectedTitle.type==="TV Show";
 const season=isSeries?($("#watch-season")?.value||"1"):"0";
 const episode=isSeries?($("#watch-episode")?.value||"1"):"0";
 try{
  const audioId=$("#watch-audio")?.value||selectedTitle.id;
  const path="/api/streams?provider="+encodeURIComponent(selectedTitle.provider)+"&id="+encodeURIComponent(audioId)+"&season="+encodeURIComponent(season)+"&episode="+encodeURIComponent(episode);
  const payload=await authorizedSourceRequest(path,{signal:sourceAbort.signal});
  const releases=Array.isArray(payload.releases)?payload.releases:[];
  const ready=releaseRows(releases);
  setWatchStatus(releases.length?releases.length+" release(s), "+ready.available+" source link(s). "+(ready.recommended?"A browser-friendly source is preselected. Tap Play in browser.":ready.browserReady?"Select a source and tap Play in browser.":"No browser-ready source detected; try another episode or use VLC where supported."):"No releases returned for this title/episode.");
 }catch(e){
  if(e.name!=="AbortError"){
   const message=String(e.message||"");
   if(/no stream sources available|no playable files|no usable streams|placeholder/i.test(message)){
    setWatchStatus("No playable source was returned for this title or episode. Search and details can work even when a provider has no stream. Try another title or episode; VLC cannot play without an actual network URL.");
   }else{
    setWatchStatus("Source lookup failed: "+message);
   }
  }
 }finally{b.disabled=false}
}
async function copyWatchURL(){
 if(!selectedUrl)return;
 try{await navigator.clipboard.writeText(selectedUrl);setWatchStatus("Copied stream URL. Paste it into VLC → Open Network Stream.");}
 catch{setWatchStatus("Clipboard unavailable. Use the browser share sheet or a different browser.");}
}
function openWatchVLC(){
 if(!selectedUrl||!playerSource)return;
 if(!vlcURLReady(selectedUrl,playerSource)){
  setWatchStatus("This is not a resolved direct media URL supported by the VLC launcher. Try Resolve or another source.");
  return;
 }
 const ua=navigator.userAgent||"";
 if(/iPhone|iPad|iPod/.test(ua)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1)){
  $("#watch-instructions").textContent="If VLC does not launch, copy the URL and paste it into VLC's Network Stream option.";
  location.href="vlc-x-callback://x-callback-url/stream?url="+encodeURIComponent(selectedUrl);
 }else if(/Android/i.test(ua)){
  $("#watch-instructions").textContent="If Android does not offer VLC, copy the URL and paste it in VLC → New Stream.";
  if(navigator.share)navigator.share({url:selectedUrl,title:selectedTitle?.title||"Stream"}).catch(()=>{});
  else copyWatchURL();
 }else{
  // Desktop launch requires a custom protocol registered on this device.
  // Do not silently substitute clipboard copying for the Open button.
  const launch="movieboxvlc://open?url="+encodeURIComponent(selectedUrl);
  $("#watch-instructions").textContent="Requesting VLC launch… If your browser says no app is registered, install the one-time Windows VLC launcher below. You can also use Copy URL.";
  setWatchStatus("Attempting to open VLC on your desktop. Approve your browser's external-app prompt if shown.");
  window.location.href=launch;
 }
}
$("#detail-content").addEventListener("click",e=>{
 const episode=e.target.closest("[data-watch-season][data-watch-episode]");
 if(episode){
  pendingEpisodeSelection={season:episode.dataset.watchSeason,episode:episode.dataset.watchEpisode};
  openWatch(true);return;
 }
 const related=e.target.closest("[data-related]");
 if(related){detail(related.dataset.related);return}
 if(e.target.closest("#watch-now")){pendingEpisodeSelection=null;openWatch();return}
 if(e.target.closest("#detail-save")){
  const id=key(selectedTitle);
  if(saved[id])delete saved[id];else saved[id]=selectedTitle;
  save();e.target.closest("#detail-save").textContent=saved[id]?"♥ Saved":"♡ Save";
  return;
 }
 if(e.target.closest("#detail-retry")&&selectedTitle){
  detailMemory.delete(key(selectedTitle));detail(key(selectedTitle));
 }
});
$("#watch-close").addEventListener("click",watchClose);
$("#watch-dialog").addEventListener("cancel",e=>{e.preventDefault();watchClose()});
$("#load-sources").addEventListener("click",loadSources);
$("#watch-copy").addEventListener("click",copyWatchURL);
$("#watch-play").addEventListener("click",playInBrowser);
$("#watch-fullscreen").addEventListener("click",movieFullscreen);
$("#watch-vlc").addEventListener("click",openWatchVLC);
$("#desktop-vlc-setup").hidden=!/Windows NT/i.test(navigator.userAgent);
$("#watch-video").addEventListener("error",()=>{
 if(!selectedUrl||$("#watch-video").hidden)return;
 const info=movieLinkInfo(selectedUrl);
 setWatchStatus(info.expired?"This signed movie link appears expired. Choose Find sources for a fresh one.":info.hevc?"The H.265/HEVC video could not load. Try a different codec or source.":"Video failed to load. The source may be expired, blocked by its host, or incompatible with your browser. Select another source.");
});
$("#resume-restart").addEventListener("click",()=>{
 progressTracker?.cancelResume();
 const video=$("#watch-video");
 try{if(video.readyState>=1)video.currentTime=0}catch{}
 resumeMessage(null);
 setWatchStatus("Playing from the beginning on this device.");
});
$("#watch-video").addEventListener("playing",()=>{
 if(selectedUrl)setWatchStatus("Playing inside MovieBox. Use fullscreen or seek with the video controls.");
});

window.addEventListener("moviebox:remote-update",()=>{try{const v=JSON.parse(localStorage.getItem(STORE)||"{}");saved=v&&typeof v==="object"&&!Array.isArray(v)?v:{}}catch{saved={}}count();render()});
count();render();
const queryParams=new URLSearchParams(location.search);
const requestedItem=queryParams.get("item");
const progressKey=queryParams.get("progress");
if(progressKey&&/^[a-z0-9_-]{1,40}:[a-zA-Z0-9_-]{1,120}$/.test(progressKey)){
 status("Loading saved playback progress…");
 progressReady.then(async mod=>{
  const [provider,id]=progressKey.split(":");
  const rows=await mod.listProgress(true);
  const progress=rows.find(row=>row.provider===provider&&row.media_id===id);
  if(!progress){status("No saved progress found for this account.");return}
  suggestedItems.set(progressKey,{
   id,provider,title:progress.title,year:"—",
   type:progress.media_type==="series"?"TV Show":"Movie",
   image:validImage(progress.poster_url)
  });
  await detail(progressKey,true);
 }).catch(()=>status("Could not load Continue Watching. Open Account & Sync to check your login."));
}else if(requestedItem&&saved[requestedItem])detail(requestedItem,queryParams.get("watch")==="1");
else {
 const q=queryParams.get("q");if(q){$("#q").value=q;search(q,1)}
}
})();