const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const js=fs.readFileSync(path.join(__dirname,"..","discover.js"),"utf8");
function functionBlock(from,to){
 const start=js.indexOf(from),end=js.indexOf(to,start+from.length);
 assert.ok(start>=0&&end>start);
 return js.slice(start,end);
}
test("source scoring favors direct HTTPS H264 over incompatible HEVC",()=>{
 const part=functionBlock("function sourceScore(","function orderSources(");
 const sourceScore=new Function("preferredQuality","hevcSupport","isHlsStream",part+"return sourceScore")("",()=>false,()=>false);
 const base={url:"https://example.com/movie.mp4",browserReady:true,expired:false,needsHeaders:false,hevc:false,codec:"H264",quality:"720p"};
 const hevc={...base,hevc:true,codec:"HEVC"};
 assert.ok(sourceScore(base)>sourceScore(hevc));
 assert.ok(sourceScore(base)>sourceScore({...base,expired:true}));
 assert.ok(sourceScore(base)>sourceScore({...base,url:"http://example.com/movie.mp4"}));
});
test("source list preselects a candidate but does not automatically start playback",()=>{
 const block=functionBlock("function releaseRows(","function chooseStream(");
 assert.match(block,/const sources=orderSources\(releases\)/);
 assert.match(block,/chooseStream\(recommended\.url,recommended\.card,recommended\.capabilities\)/);
 assert.doesNotMatch(block,/playInBrowser\(/);
 assert.match(block,/Suggested for browser/);
});
test("video player survives autoplay policy and rejects stale playback attempts",()=>{
 assert.match(js,/err\.name==="NotAllowedError"/);
 assert.match(js,/Tap Play on the video to start/);
 assert.match(js,/if\(attempt!==playbackAttempt\|\|!\$\("#watch-dialog"\)\.open\)return/);
 assert.match(js,/playerHls\.destroy\(\)/);
 assert.match(js,/Hls\.ErrorTypes\.MEDIA_ERROR/);
});

test("user-selected quality is saved without treating automatic selection as a preference",()=>{
 assert.match(js,/const QUALITY_PREF_KEY="moviebox-quality-preference-v1"/);
 assert.match(js,/if\(preferredQuality&&source\.quality\.toLowerCase\(\)===preferredQuality\.toLowerCase\(\)\)score\+=40/);
 assert.match(js,/btn\.addEventListener\("click",\(\)=>chooseStream\(url,card,capabilities,source\.quality\)\)/);
 assert.match(js,/if\(userQuality\)\{preferredQuality=userQuality;/);
});
