/** Portable Replay ownership; no session, login or pairing credentials. */
import type { MonthBucket } from "../../electron/stats";
import { combineBuckets, emptyReplay, mergeReplayDocs, readReplayBuckets, readReplayDoc, type ReplayDoc } from "../../src/lib/replayStats";
export interface ReplayFile { own: MonthBucket[]; at: number; server?: string; remote: ReplayDoc; private: MonthBucket[]; epoch?: number; archives?: Record<string, MonthBucket[]>; clock?: number; owner?: string; origins?: Record<string, ReplayDoc>; seen?: Record<string, ReplayDoc> }
const object=(v:unknown):Record<string,any>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,any>:{};
const moment=(v:unknown):number=>typeof v==="number"&&Number.isFinite(v)&&v>=0?v:0;
const safe=(key:string):boolean=>!["__proto__","constructor","prototype"].includes(key);
export function replayDocs(raw:unknown):Record<string,ReplayDoc>{const out:Record<string,ReplayDoc>={};for(const[key,value]of Object.entries(object(raw)))if(safe(key))out[key]=readReplayDoc(value);return out;}
export function validReplayPrivate(raw:unknown):boolean {
  const record=(v:any)=>!!v&&typeof v==="object"&&!Array.isArray(v),count=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
  return Array.isArray(raw)&&raw.every(b=>record(b)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month)&&Array.isArray(b.hours)&&b.hours.length===24&&b.hours.every(count)&&record(b.days)&&Object.values(b.days).every(count)&&["tracks","artists","albums"].every(field=>record(b[field])&&Object.values(b[field]).every((e:any)=>record(e)&&typeof e[field==="tracks"?"title":"name"]==="string"&&count(e.ms)&&count(e.plays)))&&(b.plays===undefined||count(b.plays))&&(b.estimatedMs===undefined||count(b.estimatedMs)));
}
export function replayOrigins(saved:Partial<ReplayFile>):Record<string,ReplayDoc>{
  const origins=replayDocs(saved.origins);
  if(saved.server&&saved.owner){const own=readReplayBuckets(saved.own,true),kept=saved.private!==undefined&&!validReplayPrivate(saved.private)?own:readReplayBuckets(saved.private,true);const snapshot={at:moment(saved.at)||1,epoch:moment(saved.epoch),name:"Backup",buckets:combineBuckets(own,kept,-1)};origins[saved.server]=mergeReplayDocs(origins[saved.server]??emptyReplay(),readReplayDoc({devices:{[saved.owner]:snapshot}}));}
  return origins;
}
export function replayFromBackup(raw:unknown,target:unknown,now=Date.now()):ReplayFile {
  const saved=object(raw),current=object(target);if(!Array.isArray(saved.own))throw Error("Malformed Replay history in backup");
  const own=readReplayBuckets(saved.own,true),clock=Math.max(moment(saved.clock),moment(current.clock));const at=Math.max(now,moment(saved.at)+1,moment(saved.epoch)+1,moment(current.at)+1,clock+1);
  const archives:Record<string,MonthBucket[]>={};for(const[key,value]of Object.entries(object(saved.archives)))if(safe(key))archives[key]=readReplayBuckets(value,true);
  return{own,private:JSON.parse(JSON.stringify(own)),at,epoch:at,clock,server:typeof saved.server==="string"?saved.server:undefined,remote:readReplayDoc(saved.remote),archives,origins:replayOrigins(saved as Partial<ReplayFile>),seen:replayDocs(saved.seen)};
}
