import { client } from "./cloud-sync.js";

// Playback progress intentionally lives in its own RLS-protected table rather
// than the whole-library backup document, avoiding large writes and conflicts.
const TABLE="moviebox_watch_progress";
const FIELDS="provider,media_id,title,poster_url,media_type,season,episode,position_seconds,duration_seconds,completed,updated_at";
let userId=null;
let cache=new Map();
let loadedAt=0;
const dispatch=()=>window.dispatchEvent(new Event("moviebox:progress-updated"));

function idFor(row){
 return [row.provider,row.media_id,Number(row.season||0),Number(row.episode||0)].join(":");
}
function validate(row){
 if(!row||!["movie","series"].includes(row.media_type))throw Error("Invalid media type");
 const valid=x=>typeof x==="string"&&x.length>0;
 if(!valid(row.provider)||!valid(row.media_id)||!valid(row.title))throw Error("Missing progress metadata");
 const season=Number(row.season||0),episode=Number(row.episode||0);
 const position=Number(row.position_seconds||0),duration=Number(row.duration_seconds||0);
 if(!Number.isInteger(season)||season<0||season>10000||!Number.isInteger(episode)||episode<0||episode>10000)throw Error("Invalid episode");
 if(!Number.isFinite(position)||position<0||position>2000000||!Number.isFinite(duration)||duration<0||duration>2000000)throw Error("Invalid playback time");
 return {provider:row.provider.slice(0,40),media_id:row.media_id.slice(0,120),
  title:row.title.slice(0,240),poster_url:row.poster_url?.startsWith("https://")?row.poster_url:null,
  media_type:row.media_type,season,episode,position_seconds:Math.round(position),
  duration_seconds:Math.round(duration),completed:!!row.completed};
}
async function identity(){
 const {data,error}=await client.auth.getUser();
 if(error||!data?.user?.id){if(userId){userId=null;cache=new Map();loadedAt=0;dispatch()}return null}
 if(userId!==data.user.id){userId=data.user.id;cache=new Map();loadedAt=0;dispatch()}
 return userId;
}
export async function listProgress(force=false){
 const owner=await identity();
 if(!owner)return [];
 if(!force&&loadedAt&&Date.now()-loadedAt<30000)return Array.from(cache.values()).sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)));
 const {data,error}=await client.from(TABLE).select(FIELDS).eq("user_id",owner).order("updated_at",{ascending:false}).limit(120);
 if(error)throw error;
 if(userId!==owner)return [];
 cache=new Map((data||[]).map(x=>[idFor(x),x]));loadedAt=Date.now();dispatch();
 return Array.from(cache.values());
}
export async function resumeFor(row){
 const owner=await identity();if(!owner)return null;
 const normalized=validate(row),id=idFor(normalized);
 if(!loadedAt)await listProgress();
 return cache.get(id)||null;
}
export async function saveProgress(row){
 const owner=await identity();
 if(!owner)return false; // No account, no cross-device promise
 const normalized=validate(row);
 const value={...normalized,user_id:owner,updated_at:new Date().toISOString()};
 const {error}=await client.from(TABLE).upsert(value,{onConflict:"user_id,provider,media_id,season,episode"});
 if(error)throw error;
 if(userId===owner){
  cache.set(idFor(value),value);loadedAt=Date.now();dispatch();
 }
 return true;
}
export async function clearProgress(row){
 const owner=await identity();
 if(!owner)return false;
 const normalized=validate(row);
 const {error}=await client.from(TABLE).delete().eq("user_id",owner)
  .eq("provider",normalized.provider).eq("media_id",normalized.media_id)
  .eq("season",normalized.season).eq("episode",normalized.episode);
 if(error)throw error;
 cache.delete(idFor(normalized));loadedAt=0;dispatch();return true;
}
export function createPlaybackTracker(video,getMedia,onStatus=()=>{},onSync=()=>{}){
 let lastWrite=0,inFlight=Promise.resolve(),resumeRequested=false,seekTarget=null,revision=0;
 function signal(state){try{onSync(state)}catch{}}
 const flush=(force=false,completed=false)=>{
  const media=getMedia();
  if(!media||video.hidden||!Number.isFinite(video.currentTime)||video.currentTime<1)return;
  const duration=Number.isFinite(video.duration)?video.duration:0;
  if(!force&&Date.now()-lastWrite<15000)return;
  lastWrite=Date.now();
  const progress={...media,position_seconds:completed&&duration>0?duration:video.currentTime,
   duration_seconds:duration,completed:completed||(duration>0&&video.currentTime/duration>=0.97)};
  signal("saving");
  inFlight=inFlight.catch(()=>{}).then(async()=>{
   const ok=await saveProgress(progress);
   signal(ok?"saved":"sign-in");
  }).catch(err=>{
   console.warn("MovieBox playback progress sync failed",err);
   signal("error");
  });
 };
 const time=()=>flush();
 const pause=()=>flush(true);
 const ended=()=>flush(true,true);
 const seek=()=>{
  if(seekTarget===null||video.readyState<1)return;
  const target=seekTarget;
  if(Number.isFinite(video.duration)&&video.duration>target+5){
   try{
    video.currentTime=target;
    seekTarget=null;
    onStatus("Resumed from your saved position.");
   }catch{}
  }
 };
 video.addEventListener("timeupdate",time);
 video.addEventListener("pause",pause);
 video.addEventListener("ended",ended);
 video.addEventListener("loadedmetadata",seek);
 video.addEventListener("canplay",seek);
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")flush(true)});
 return {
  async prepareResume(media){
   const ticket=++revision;
   seekTarget=null;resumeRequested=true;
   signal("checking");
   try{
    const saved=await resumeFor({...media,position_seconds:0,duration_seconds:0});
    if(ticket!==revision||!resumeRequested)return null;
    if(saved&&!saved.completed&&saved.position_seconds>=15&&saved.duration_seconds>30
     &&saved.position_seconds<saved.duration_seconds-10){
     seekTarget=saved.position_seconds;
     signal("ready");
     return saved;
    }
    signal("ready");
   }catch(e){
    console.warn("MovieBox resume lookup failed",e);
    signal("error");
   }
   return null;
  },
  cancelResume(){revision++;resumeRequested=false;seekTarget=null},
  saveNow(){flush(true)},
 };
}
