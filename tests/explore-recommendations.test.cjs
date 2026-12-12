const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const discover=fs.readFileSync(path.join(__dirname,"..","discover.js"),"utf8");
const home=fs.readFileSync(path.join(__dirname,"..","app.js"),"utf8");
const markup=fs.readFileSync(path.join(__dirname,"..","discover.html"),"utf8");
const css=fs.readFileSync(path.join(__dirname,"..","discover.css"),"utf8");
function pureFunction(name,nextName){
 const start=discover.indexOf("function "+name+"(");
 const end=discover.indexOf("function "+nextName+"(",start);
 assert.ok(start>=0&&end>start,"functions "+name+" and "+nextName+" exist");
 return discover.slice(start,end);
}
const providerRules=discover.slice(discover.indexOf("const RECO_PROVIDER_MOVIES="),discover.indexOf("let recommendationSequence="));
const logic=providerRules+pureFunction("normalizedTitle","candidateMatch")+pureFunction("candidateMatch","cachedRecommendations");
const {normalizedTitle,candidateMatch}=new Function(logic+"return {normalizedTitle,candidateMatch};")();
function title(type,year,name,provider="fourkhdhub"){return{id:"catalog-id",provider,title:name,type,year}}
test("all four recommendation shelves remain and use live backend release data",()=>{
 for(const id of ["hollywood","bollywood","indian-series","series"])assert.match(markup,new RegExp('id="reco-'+id+'"'));
 assert.match(discover,/requestJSON\("\/api\/recent\?category="\+encodeURIComponent\(category\)/);
 assert.match(discover,/const path="\/api\/search\?provider="\+encodeURIComponent\(provider\)/);
 assert.doesNotMatch(discover.slice(discover.indexOf("async function findRecommendation("),discover.indexOf("async function loadRecommendationCategory(")),/provider=moviebox/);
});
test("suggestions are lazy, cached and bounded for mobile performance",()=>{
 assert.match(discover,/RECO_MAX_CONCURRENT=4/);
 assert.match(discover,/RECO_SEARCH_TIMEOUT=6500/);
 assert.match(discover,/const RECO_PROVIDER_MOVIES=/);
 assert.match(discover,/const RECO_PROVIDER_SERIES=/);
 assert.match(discover,/RECO_TTL=12\*60\*60\*1000/);
 assert.match(discover,/new IntersectionObserver\(/);
 assert.match(discover,/rootMargin:"300px 0px"/);
 assert.match(discover,/const stale=RECOMMENDATION_CATEGORIES\.filter\(/);
 assert.match(discover,/cacheRecommendationCategory\(category,found\.slice\(0,4\)\)/);
});
test("catalog matching requires exact title, type and plausible release year",()=>{
 assert.equal(candidateMatch(title("Movie","2026","Project Hail Mary"),{title:"Project Hail Mary",year:2026},"hollywood"),true);
 assert.equal(candidateMatch(title("Movie","2025","Project Hail Mary 2"),{title:"Project Hail Mary",year:2026},"hollywood"),false);
 assert.equal(candidateMatch(title("TV Show","2026","Project Hail Mary"),{title:"Project Hail Mary",year:2026},"hollywood"),false);
 assert.equal(candidateMatch(title("TV Show","2025","Wednesday","dramachi"),{title:"Wednesday",year:2026},"series"),true);
 assert.equal(candidateMatch(title("TV Show","2025","Black Warrant","dramachi"),{title:"Black Warrant",year:2026},"indian-series"),true);
 assert.equal(candidateMatch(title("Movie","2025","Black Warrant"),{title:"Black Warrant",year:2026},"indian-series"),false);
 assert.equal(candidateMatch(title("Movie","2019","Border 2"),{title:"Border 2",year:2026},"bollywood"),false);
 assert.equal(candidateMatch({id:"catalog-id",provider:"other",title:"Border 2",type:"Movie",year:"2026"},{title:"Border 2",year:2026},"bollywood"),false);
 assert.equal(candidateMatch(title("Movie","2026","Border 2","moviebox"),{title:"Border 2",year:2026},"bollywood"),false);
 assert.equal(candidateMatch(title("Movie","2026","Border 2","bdix_dhakaflix"),{title:"Border 2",year:2026},"bollywood"),true);
});
test("recommendation Watch Now bypasses detail modal and opens source picker",()=>{
 assert.match(discover,/if\(goStraightToWatch\)\{openWatch\(true\);return;\}/);
 assert.match(discover,/if\(button\.dataset\.recoWatch\)await detail\(id,true\)/);
 assert.match(discover,/const response=await requestJSON\("\/api\/details\?provider="/);
 assert.match(discover,/watch\.textContent="▶ Watch Now"/);
 assert.match(discover,/if\(autoFind\)queueMicrotask\(/);
});
test("saved Home movie uses stable MovieBox ID rather than searching by title",()=>{
 assert.match(home,/discover\.html\?item=/);
 assert.match(home,/class="home-title-watch"/);
 assert.match(home,/watchHref=title\.provider&&title\.id\?searchHref\+"&watch=1"/);
 assert.match(home,/encodeURIComponent\(title\.provider\+":"\+title\.id\)/);
 assert.match(discover,/if\(requestedItem&&saved\[requestedItem\]\)detail\(requestedItem,queryParams\.get\("watch"\)==="1"\)/);
 assert.match(discover,/function findItem\(id\)\{return results\.find/);
});
test("Saved tab includes MovieBox watchlist with direct details and Watch Now",()=>{
 assert.match(home,/if\(route==="favorites"\)\{/);
 assert.match(home,/getSavedTitles\(250\)/);
 assert.match(home,/Your MovieBox watchlist/);
 assert.match(home,/movieboxTitles\.map\(homeTitleCard\)/);
 assert.match(home,/class="home-title-watch"/);
});
test("recommendations are horizontally swipeable on mobile",()=>{
 assert.match(css,/grid-auto-flow:column/);
 assert.match(css,/scroll-snap-type:x mandatory/);
});
test("no provider media URL or private token is stored in recommendation cache",()=>{
 assert.match(discover,/const RECO_STORAGE="moviebox-recommendations-v5"/);
 assert.match(discover,/JSON\.stringify\(\{version:RECO_VERSION,categories,checkedAt\}\)/);
 assert.doesNotMatch(discover.slice(discover.indexOf("const RECOMMENDATION_SEEDS"),discover.indexOf('$("#discover-form")')),/resolver_url|STREAM_ACCESS_TOKEN|sessionToken/);
});

test("search results are before suggestions but hidden by default",()=>{
 const resultsIndex=markup.indexOf('id="explore-results-section"');
 const suggestionsIndex=markup.indexOf('id="explore-recommendations"');
 assert.ok(resultsIndex>=0&&suggestionsIndex>resultsIndex);
 assert.match(markup,/id="explore-results-section"[^>]*hidden/);
 assert.match(css,/\.explore-results-section\[hidden\]\{display:none!important\}/);
});
test("results appear when searching or opening watchlist, hide when query cleared",()=>{
 assert.match(discover,/const visible=showSaved\|\|Boolean\(lastQuery\)/);
 assert.match(discover,/showResultSection\(visible\)/);
 assert.match(discover,/showResultSection\(true\)/);
 assert.match(discover,/if\(!\$\("#q"\)\.value\.trim\(\)\)clearSearchResults\(\)/);
 assert.match(discover,/if\(request\)\{request\.abort\(\);request=null\}/);
 assert.match(discover,/seq\+\+;/);
});

test("web Explore offers All Providers and individual provider choices",()=>{
 for(const id of ["all","moviebox","fourkhdhub","dramachi","bdix_circleftp","bdix_dhakaflix"]){
  assert.match(markup,new RegExp('<option value="'+id+'"'));
 }
 assert.match(markup,/<select id="provider"/);
 assert.match(markup,/<option value="all" selected>All Providers<\/option>/);
 assert.match(discover,/const selectedProvider=\$\("#provider"\)\.value/);
 assert.match(discover,/selectedProvider==="all"\?SEARCH_PROVIDERS:SEARCH_PROVIDERS\.filter/);
 assert.match(discover,/Promise\.all\(providers\.map\(fetchProvider\)\)/);
 assert.match(discover,/\$\("#provider"\)\.addEventListener\("change"/);
 assert.match(discover,/mapped\.provider=id/);
 assert.match(discover,/found\.set\(key\(mapped\),mapped\)/);
 assert.match(discover,/const SEARCH_PROVIDER_TIMEOUT=11000/);
 assert.match(discover,/Partial results/);
});
