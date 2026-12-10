const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const read=name=>fs.readFileSync(path.join(__dirname,"..",name),"utf8");
const discover=read("discover.js"),mobile=read("mobile-nav.js"),mobileCss=read("mobile-nav.css"),css=read("discover.css");
test("Explore short-lived combined search cache is keyed by scope, page and normalized query",()=>{
 assert.match(discover,/const SEARCH_CACHE_TTL=2\*60\*1000/);
 assert.match(discover,/return provider\+"\|"\+page\+"\|"\+q\.toLocaleLowerCase\(\)/);
 assert.match(discover,/while\(searchCache\.size>16\)/);
 assert.match(discover,/if\(cached&&Date\.now\(\)-cached\.savedAt<SEARCH_CACHE_TTL\)/);
 assert.match(discover,/const cacheKey=searchCacheKey\(q,selectedProvider,page\)/);
 assert.match(discover,/if\(!failures\)\{/);
 assert.match(discover,/rememberSearch\(cacheKey,results\.map\(x=>\(\{/);
});
test("MovieBox API fetches time out and clean up abort listeners",()=>{
 assert.match(discover,/const controller=new AbortController\(\)/);
 assert.match(discover,/clearTimeout\(timeout\)/);
 assert.match(discover,/signal\?\.removeEventListener\("abort",abort\)/);
 assert.match(discover,/server took too long to respond/);
});
test("mobile navigation survives page restore and reports actual device offline state",()=>{
 assert.match(mobile,/addEventListener\("pageshow",\(\)=>\{refresh\(\);updateConnection\(\)\}\)/);
 assert.match(mobile,/addEventListener\("online",updateConnection\)/);
 assert.match(mobile,/addEventListener\("offline",updateConnection\)/);
 assert.match(mobile,/navigator\.onLine!==false/);
 assert.match(mobileCss,/\.mb-connection-status\[hidden\]/);
});
test("mobile bar does not cover dialogs, keyboard or library player",()=>{
 assert.match(mobileCss,/body:has\(dialog\[open\]\) \.mb-mobile-nav/);
 assert.match(mobileCss,/body:has\(\.modal-layer:not\(\.hidden\)\) \.mb-mobile-nav/);
 assert.match(mobileCss,/body:has\(input:focus\) \.mb-mobile-nav/);
 assert.match(mobileCss,/safe-area-inset-bottom/);
});
test("mobile player adjusts to small viewports with accessible controls",()=>{
 assert.match(css,/max-height:calc\(100dvh - 16px\)/);
 assert.match(css,/#watch-video\{max-height:50dvh\}/);
 assert.match(css,/\.watch-actions button\{min-height:44px/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});
