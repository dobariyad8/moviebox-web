const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"..","discover.js"),"utf8");
const css=fs.readFileSync(path.join(__dirname,"..","discover.css"),"utf8");
function extract(from,to){
 const start=source.indexOf(from),end=source.indexOf(to,start+from.length);
 assert.ok(start>=0&&end>start,from+" exists before "+to);
 return source.slice(start,end);
}
test("details cache avoids repetitive provider requests",()=>{
 assert.match(source,/const DETAILS_CACHE_TTL=6\*60\*60\*1000/);
 assert.match(source,/moviebox-details-cache-v1/);
 assert.match(source,/if\(cached&&Date\.now\(\)-cached\.savedAt<DETAILS_CACHE_TTL\)return cached\.data/);
 assert.match(source,/storeDetails\(id,data\)/);
});
test("episode Watch button preserves clicked season and episode",()=>{
 assert.match(source,/data-watch-season/);
 assert.match(source,/data-watch-episode/);
 assert.match(source,/pendingEpisodeSelection=\{season:episode\.dataset\.watchSeason,episode:episode\.dataset\.watchEpisode\}/);
 assert.match(source,/const wantedSeason=pendingEpisodeSelection\?\.season\|\|params\.get\("season"\)/);
 assert.match(source,/episode\.value=wantedEpisode/);
});
test("trailers only link to canonical valid YouTube links",()=>{
 const logic=extract("function trailerUrl(","function relatedTitles(");
 const trailerUrl=new Function("URL",logic+"return trailerUrl;")(URL);
 assert.equal(trailerUrl({trailer_url:"https://youtu.be/abcdefghijk"}),"https://www.youtube.com/watch?v=abcdefghijk");
 assert.equal(trailerUrl({trailer_url:"http://youtu.be/abcdefghijk"}),"");
 assert.equal(trailerUrl({trailer_url:"https://evil.example/watch?v=abcdefghijk"}),"");
 assert.equal(trailerUrl({trailer_url:"javascript:alert(1)"}),"");
 assert.match(source,/rel="noopener noreferrer"/);
});
test("details support save action and show supplied cast only",()=>{
 assert.match(source,/id="detail-save"/);
 assert.match(source,/if\(saved\[id\]\)delete saved\[id\];else saved\[id\]=selectedTitle/);
 assert.match(source,/Array\.isArray\(details\.cast\)/);
 assert.match(source,/More from your saved & discovered titles/);
});
test("details remain responsive on iPhone",()=>{
 assert.match(css,/#detail\{max-width:760px/);
 assert.match(css,/@media\(max-width:550px\)/);
 assert.match(css,/\.detail-episode button/);
});

test("related buttons are registered and can reopen catalog titles",()=>{
 assert.match(source,/for\(const item of recommendations\)suggestedItems\.set\(key\(item\),item\)/);
 assert.match(source,/if\(related\)\{detail\(related\.dataset\.related\);return\}/);
 assert.match(source,/if\(saved\[id\]\)delete saved\[id\];else saved\[id\]=selectedTitle/);
});
test("failed detail requests preserve retry identity and fallback to cached metadata",()=>{
 assert.match(source,/selectedTitle=x;selectedDetails=null/);
 assert.match(source,/if\(cached\?\.data&&Object\.keys\(cached\.data\)\.length\)return cached\.data/);
 assert.match(source,/throw Error\("MovieBox returned no details for this title\."\)/);
 assert.match(source,/detailMemory\.delete\(key\(selectedTitle\)\);detail\(key\(selectedTitle\)\)/);
});

test("provider outage uses explicitly labeled catalog-only details rather than a blank modal",()=>{
 assert.match(source,/function catalogDetailsFallback\(x\)/);
 assert.match(source,/__catalogFallback:true/);
 assert.match(source,/details\.__catalogFallback\?/);
 assert.match(source,/Additional details and playback sources are not verified/);
 assert.match(source,/selectedDetails=catalogDetailsFallback\(x\)/);
 assert.match(source,/box\.innerHTML=renderDetails\(x,selectedDetails\)/);
});
