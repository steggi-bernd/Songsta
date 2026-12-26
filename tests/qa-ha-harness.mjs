/** Real service and HTTP, isolated Jellyfin fixture, no real home devices or credentials. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {createSyncServer} from '../sync-server/server.mjs';
export const OWNER='a'.repeat(32),OTHER='b'.repeat(32),KEY='qaJellyfinKey00000000000000000000',ENTITY='media_player.qa_kitchen',ROOM='ha.'+ENTITY;
export const track=(n=1,extra={})=>({id:'jf:'+String(n).repeat(32),title:'QA song '+n,artist:'QA Artist',album:'QA Album',duration:180,...extra});
const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r('http://127.0.0.1:'+s.address().port)));
export const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
/**
 * The service's waits of seconds (from `from` ms up to `to`) in the test's hands: they never end by themselves; `await due()`
 * ends those set by now, all at once.
 */
export function heldTimers(t,{from=1000,to=60_000}={}){
  const real=globalThis.setTimeout,clear=globalThis.clearTimeout,held=new Set();
  globalThis.setTimeout=(run,ms,...args)=>{
    if(!(ms>=from&&ms<=to))return real(run,ms,...args);
    const timer={ms,run:()=>run(...args),unref(){return timer;},ref(){return timer;}};held.add(timer);return timer;
  };
  globalThis.clearTimeout=timer=>{if(!held.delete(timer))clear(timer);};
  t.after(()=>{globalThis.setTimeout=real;globalThis.clearTimeout=clear;});
  return Object.assign(async()=>{const now=[...held];held.clear();for(const timer of now)timer.run();await new Promise(r=>real(r,60));},{waits:()=>[...held].map(timer=>timer.ms)});
}
export async function haHarness(t,{clock=false}={}){
  const realNow=Date.now;let time=realNow(),catalogGate=null,catalogEntered=null,audio=null;
  if(clock)Date.now=()=>time;
  const users={owner:{Id:OWNER,Policy:{IsAdministrator:true}},other:{Id:OTHER,Policy:{IsAdministrator:true}},guest:{Id:'c'.repeat(32),Policy:{IsAdministrator:false}}};
  const calls=[];
  const items=[track(1),track(2)].map(s=>({Id:s.id.slice(3),Type:'Audio',Name:s.title,Artists:[s.artist],AlbumArtist:s.artist,Album:s.album,RunTimeTicks:s.duration*10000000}));
  const jf=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://fixture'),token=/Token="([^"]+)"/.exec(req.headers.authorization??'')?.[1];
    calls.push({path:url.pathname,query:url.search,range:req.headers.range});
    const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body));};
    if(url.pathname==='/Users/Me')return send(users[token]?200:401,users[token]??{});
    if(url.pathname==='/System/Info')return send(token===KEY?200:401,{Id:'qa-server'});
    if(url.pathname==='/Items'){
      if(catalogGate){catalogEntered.resolve();await catalogGate.promise;}
      return send(200,{Items:items,TotalRecordCount:items.length});
    }
    if(url.pathname.includes('/Audio/')){
      if(token!==KEY)return send(401,{});
      if(audio)return audio(req,res,url);
      res.writeHead(200,{'Content-Type':'audio/flac','Content-Length':4});return res.end('AUDIO'.slice(0,4));
    }
    send(404,{});
  });
  const jellyfinUrl=await listen(jf),dir=fs.mkdtempSync(path.join(os.tmpdir(),'songsta-ha-adversarial-'));
  let server=createSyncServer({dataDir:dir,jellyfinUrl,ha:true}),base=await listen(server),key=null;
  t.after(async()=>{catalogGate?.resolve();server.closeAllConnections();await new Promise(r=>server.close(r));jf.closeAllConnections();await new Promise(r=>jf.close(r));if(clock)Date.now=realNow;assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});});
  async function request(method,route,body,{token='owner',headers={},integration=false}={}){
    const authorization=integration?'Bearer '+key:token?`MediaBrowser Token="${token}"`:null;
    const response=await fetch(base+route,{method,headers:{Connection:'close',...(authorization?{Authorization:authorization}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(6000)});
    const text=await response.text();let data;try{data=JSON.parse(text);}catch{data=text;}return{status:response.status,body:data,headers:response.headers};
  }
  const integration=(method,route,body,options={})=>request(method,route,body,{...options,integration:true});
  async function pair(token='owner'){
    const p=await request('POST','/v1/ha/pair',{jellyfinKey:KEY},{token});assert.equal(p.status,200,JSON.stringify(p.body));
    const linked=await request('POST','/v1/ha/link',{code:p.body.code},{token:null});assert.equal(linked.status,200);key=linked.body.key;
    const hello=await integration('POST','/v1/ha/link/hello',{base:'http://192.168.1.50:8196',players:[{entity:ENTITY,name:'QA speaker',state:'idle',volume:.2}]});assert.equal(hello.status,200);
    assert.equal((await request('PUT','/v1/ha/players/'+ENTITY,{on:true,startVolume:.2,maxVolume:.5},{token})).status,200);
    return key;
  }
  async function command(command,token='owner'){
    const posted=await request('POST','/v1/devices/'+ROOM+'/commands',{command},{token});assert.equal(posted.status,200,JSON.stringify(posted.body));
    for(let n=0;n<100;n++){const r=await request('GET','/v1/devices/'+ROOM+'/commands/'+posted.body.id,undefined,{token});if(r.body.state==='done')return r.body.result;await new Promise(r=>setTimeout(r,10));}throw Error('HA command did not finish');
  }
  return{request,integration,pair,command,calls,dir,advance(ms){assert.ok(clock);time+=ms;},now:()=>time,
    report:(state,position,extra={})=>integration('POST','/v1/ha/link/states',{players:[{entity:ENTITY,state,...(position===undefined?{}:{position}),...extra}]}),
    async words(since=0){const r=await integration('GET','/v1/ha/link/commands?wait=0&since='+since);assert.equal(r.status,200);return r.body;},
    async doc(name){return(await request('GET','/v1/docs/'+name)).body;},
    // `told`: stopped as Docker does it (it writes what's left first), not cut off.
    async restart(between,{told=false}={}){if(told)await server.rest?.();server.closeAllConnections();await new Promise(r=>server.close(r));await between?.();server=createSyncServer({dataDir:dir,jellyfinUrl,ha:true});base=await listen(server);},
    // What Jellyfin answers for a song, instead of four bytes; and a song fetched as a speaker does it.
    audio(answer){audio=answer;},
    fetchSong:(word,init)=>fetch(base+new URL(word.url).pathname,{...init,headers:{Connection:'close',...init?.headers}}),
    fetch:(route,init)=>fetch(base+route,init),
    holdCatalog(){catalogGate=deferred();catalogEntered=deferred();return{entered:catalogEntered.promise,release:()=>{catalogGate.resolve();catalogGate=null;}};},
  };
}
export const BED='media_player.qa_bedroom',BATH='media_player.qa_bath',PC='qa-computer';
export const until=async(look,what,ms=4000)=>{for(const end=performance.now()+ms;performance.now()<end;await new Promise(r=>setTimeout(r,15))){const got=await look();if(got)return got;}assert.fail('waited in vain for '+what);};
/** Three rooms (kitchen, bedroom, bath) and a computer, with the words short: `room(BED,{action:'pause'})`, `report(BED,'playing',12)`. */
export async function home(t,options){
  // `catalogHeld`: the server's song list isn't read before `gate.release()`.
  const h=await haHarness(t,options),gate=options?.catalogHeld?h.holdCatalog():null;await h.pair();
  const speaker=(entity,name,area)=>({entity,name,area,state:'idle',volume:.2});
  const hello=(extra={})=>h.integration('POST','/v1/ha/link/hello',{base:'http://192.168.1.50:8196',players:[speaker(ENTITY,'QA speaker','Kitchen'),speaker(BED,'Bed speaker','Bedroom'),speaker(BATH,'Bath speaker','Bath')],...extra});
  assert.equal((await hello()).status,200);
  for(const entity of [BED,BATH])assert.equal((await h.request('PUT','/v1/ha/players/'+entity,{on:true,maxVolume:.5})).status,200);
  let since=0;
  return{h,gate,hello,
    async room(entity,command){const r=await h.integration('POST','/v1/ha/commands',{room:entity,command});return r.status===200?r.body.result:r.status;},
    report:(entity,state,position,extra={})=>h.integration('POST','/v1/ha/link/states',{players:[{entity,state,...(position===undefined?{}:{position}),...extra}]}),
    async now(){return Object.fromEntries((await h.integration('GET','/v1/ha/now')).body.rooms.map(r=>[r.entity,r]));},
    /** What the speakers were told since the last look, the volume aside: ['bedroom play 0', 'kitchen stop']. */
    async words(){const said=(await h.words(since)).commands;if(said.length)since=said.at(-1).n;return said.filter(c=>c.type!=='volume').map(c=>c.entity.slice(16)+' '+c.type+(c.type==='play'?' '+c.title.slice(8)+' '+Math.round(c.positionMs/1000):''));},
    /** The integration did everything it was told so far. */
    async took(state='succeeded',type){await h.integration('POST','/v1/ha/link/results',{results:(await h.words()).commands.filter(c=>!type||c.type===type).map(c=>({n:c.n,state}))});},
    /** The computer plays that song, in the shared documents and its presence. */
    async computerPlays(song,playing=true){
      await h.request('PUT','/v1/docs/queue',{doc:{id:'qa-queue',tracks:[song],from:0,total:1}});
      await h.request('PUT','/v1/docs/position',{doc:{device:{id:PC,name:'PC'},at:Date.now(),playing,positionMs:30_000,track:song,queueId:'qa-queue',place:0}});
      await h.request('PUT','/v1/devices/'+PC,{doc:{name:'PC',kind:'computer',playing,positionMs:30_000,durationMs:song.duration*1000,track:song,queueId:'qa-queue'}});
    },
    computerTold:async()=>(await h.request('GET','/v1/devices/'+PC+'/commands?keep=1')).body.commands.map(c=>c.action),
    doc:async name=>(await h.doc(name)).doc,
  };
}
