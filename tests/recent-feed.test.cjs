const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const backend=fs.readFileSync(path.join(__dirname,"..","backend/src/recent.rs"),"utf8");
const router=fs.readFileSync(path.join(__dirname,"..","backend/src/main.rs"),"utf8");
const frontend=fs.readFileSync(path.join(__dirname,"..","discover.js"),"utf8");
const markup=fs.readFileSync(path.join(__dirname,"..","discover.html"),"utf8");
test("server supplies four dynamic metadata shelves without hardcoded release titles",()=>{
 assert.match(router,/route\("\/api\/recent",get\(recent::recent\)\)/);
 for(const key of ["hollywood","bollywood","indian-series","series"])assert.match(backend,new RegExp('"'+key+'"'));
 assert.doesNotMatch(frontend,/RECOMMENDATION_SEEDS/);
 assert.match(frontend,/\/api\/recent\?category=/);
});
test("recent releases are server cached and TMDB key is optional",()=>{
 assert.match(backend,/Duration::from_secs\(6\*60\*60\)/);
 assert.match(backend,/TMDB_READ_ACCESS_TOKEN/);
 assert.match(backend,/tmdb:Option<String>/);
 assert.match(backend,/saved\.elapsed\(\)<CACHE_TTL/);
});
test("metadata source fallbacks do not declare playable movie sources",()=>{
 assert.match(backend,/cinemeta/);
 assert.match(backend,/tvmaze/);
 assert.match(backend,/wikipedia_bollywood/);
 assert.match(backend,/release_date:None,source:"wikipedia"/);
 assert.match(backend,/Metadata candidates only/);
 assert.doesNotMatch(backend,/resolver_url|direct_file|stream_access_token/);
});
test("Explore checks candidates against alternate provider catalogs before showing Watch Now",()=>{
 assert.match(frontend,/candidateMatch\(item,candidate,category\)/);
 assert.match(frontend,/if\(match\)return \{\.\.\.match,releaseDate:/);
 assert.match(frontend,/for\(const provider of recoProviders\(category\)\)/);
 assert.doesNotMatch(frontend.slice(frontend.indexOf("async function findRecommendation("),frontend.indexOf("async function loadRecommendationCategory(")),/provider=moviebox/);
 assert.match(frontend,/RECO_MAX_CONCURRENT=4/);
 assert.match(frontend,/RECO_FEED_TIMEOUT=14000/);
 assert.match(markup,/available BDIX catalogs/);
});

test("dated Indian fallback handles Wikimedia 429 without making up stream URLs",()=>{
 assert.match(backend,/fn indian_fallback\(category:&str,today:NaiveDate\)->Vec<Candidate>/);
 assert.match(backend,/candidates\.is_empty\(\)&&matches!\(category,"bollywood"\|"indian-series"\)/);
 assert.match(backend,/source:"editorial_fallback"/);
 assert.match(backend,/NaiveDate::from_ymd_opt\(2027,2,28\)/);
 assert.match(backend,/if day>today\|\|day<today-chrono::Duration::days\(160\)/);
 assert.doesNotMatch(backend,/resolver_url|direct_file/);
});
