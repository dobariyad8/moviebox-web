const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.join(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const progress=read("watch-progress.js"),discover=read("discover.js"),home=read("app.js"),markup=read("discover.html");
test("playback progress uses signed-in Supabase user and dedicated table",()=>{
 assert.match(progress,/import \{ client \} from "\.\/cloud-sync\.js"/);
 assert.match(progress,/client\.auth\.getUser\(\)/);
 assert.match(progress,/const TABLE="moviebox_watch_progress"/);
 assert.match(progress,/onConflict:"user_id,provider,media_id,season,episode"/);
 assert.match(progress,/user_id:owner/);
});
test("progress updates only after video actually advances and throttles writes",()=>{
 assert.match(progress,/video\.currentTime<1/);
 assert.match(progress,/Date\.now\(\)-lastWrite<15000/);
 assert.match(progress,/video\.addEventListener\("timeupdate",time\)/);
 assert.match(progress,/video\.addEventListener\("pause",pause\)/);
 assert.match(progress,/video\.addEventListener\("ended",ended\)/);
});
test("resume only seeks compatible video metadata with remaining content",()=>{
 assert.match(progress,/saved\.position_seconds>=15/);
 assert.match(progress,/saved\.position_seconds<saved\.duration_seconds-10/);
 assert.match(progress,/video\.duration>target\+5/);
 assert.match(progress,/video\.currentTime=target/);
 assert.match(progress,/completed:completed\|\|/);
});
test("watch player includes restart control and exact episode resume",()=>{
 assert.match(discover,/currentPlaybackMedia\(\)/);
 assert.match(discover,/progressTracker\.saveNow\(\)/);
 assert.match(discover,/await tracker\.prepareResume\(activePlaybackMedia\)/);
 assert.match(markup,/id="resume-restart"/);
 assert.match(discover,/wantedSeason=pendingEpisodeSelection\?\.season\|\|params\.get\("season"\)/);
 assert.match(discover,/wantedEpisode=pendingEpisodeSelection\?\.episode\|\|params\.get\("episode"\)/);
});
test("home page shows cross-device resume cards without storing stream URLs",()=>{
 assert.match(home,/id="moviebox-resume-shelf"/);
 assert.match(home,/listProgress\(force\)/);
 assert.match(home,/discover\.html\?progress=/);
 assert.match(home,/encodeURIComponent\(p\.season\)/);
 assert.match(home,/encodeURIComponent\(p\.episode\)/);
 assert.doesNotMatch(progress,/resolver_url|signed_stream_url|private_api_token/);
});

test("player confirms successful Supabase sync and shows login or network failure",()=>{
 assert.match(progress,/signal\(ok\?"saved":"sign-in"\)/);
 assert.match(progress,/signal\("error"\)/);
 assert.match(discover,/progress-sync-status/);
 assert.match(markup,/id="progress-sync-status"/);
 assert.match(home,/No playback progress saved yet/);
});
test("resume retries seeking on canplay and ignores cancelled lookups",()=>{
 assert.match(progress,/video\.addEventListener\("canplay",seek\)/);
 assert.match(progress,/if\(ticket!==revision\|\|!resumeRequested\)return null/);
 assert.match(progress,/cancelResume\(\)\{revision\+\+/);
});
