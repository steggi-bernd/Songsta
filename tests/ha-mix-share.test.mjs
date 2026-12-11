import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/lib/mixShare.ts'],bundle:true,format:'esm',platform:'node',write:false,plugins:[{name:'QA boundaries',setup(b){b.onResolve({filter:/^\.\/homeSync$/},()=>({path:'home',namespace:'qa'}));b.onResolve({filter:/^\.\/playlistSync$/},()=>({path:'wire',namespace:'qa'}));b.onLoad({filter:/.*/,namespace:'qa'},args=>({contents:args.path==='home'?'export const useHomeSync={getState:()=>globalThis.qaState};':'export const toWireTrack=t=>({...t});',loader:'js'}));}}]});
let serial=0;
async function fixture(t){
  const previous={setTimeout,clearTimeout,window:globalThis.window};const timers=new Map(),calls=[];let n=0,status=200;
  globalThis.setTimeout=(fn,ms)=>{timers.set(++n,{fn,ms});return n;};globalThis.clearTimeout=id=>timers.delete(id);
  globalThis.qaState={status:'connected',address:'http://first.test',service:{features:['ha'],docs:['mixes']}};
  let info={ready:true,serverKey:'first',deviceId:'device-a',address:'http://first.test'};
  globalThis.window={bytune:{homeSyncInfo:async()=>({...info}),homeSyncRequest:async(method,path,body)=>{calls.push({method,path,body});return{status};}}};
  t.after(()=>{globalThis.setTimeout=previous.setTimeout;globalThis.clearTimeout=previous.clearTimeout;if(previous.window===undefined)delete globalThis.window;else globalThis.window=previous.window;delete globalThis.qaState;});
  const lib=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text+'\n// '+serial++).toString('base64'));
  return{offer:lib.offerMixes,calls,timers,status:v=>status=v,info:v=>Object.assign(info,v),async flush(){const next=timers.entries().next().value;assert.ok(next,'expected scheduled publication');timers.delete(next[0]);await next[1].fn();for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));}};
}
const mixes=(extra={})=>[{id:'morning',title:'Morning mix',subtitle:'For you',tracks:[{id:'jf:1',title:'Song',artist:'Artist',duration:180,...extra}]}];
test('HA mix sharing clears the service document when the local mixes become empty',async t=>{const h=await fixture(t);h.offer(mixes());await h.flush();h.offer([]);await h.flush();assert.equal(h.calls.length,2);assert.deepEqual(h.calls[1].body.doc.mixes,[]);});
test('HA mix sharing republishes corrected track metadata for the same song ids',async t=>{const h=await fixture(t);h.offer(mixes());await h.flush();h.offer(mixes({title:'Corrected title'}));await h.flush();assert.equal(h.calls.length,2);assert.equal(h.calls[1].body.doc.mixes[0].tracks[0].title,'Corrected title');});
test('HA mix sharing retries failed publication without another library edit',async t=>{const h=await fixture(t);h.status(503);h.offer(mixes());await h.flush();assert.ok(h.timers.size);h.status(200);await h.flush();assert.equal(h.calls.length,2);});
test('HA mix sharing deduplication is scoped to the destination and current device login',async t=>{const h=await fixture(t);h.offer(mixes());await h.flush();h.info({deviceId:'device-b'});h.offer(mixes());await h.flush();assert.equal(h.calls.length,2);globalThis.qaState.address='http://second.test';h.info({serverKey:'second',address:'http://second.test'});h.offer(mixes());await h.flush();assert.equal(h.calls.length,3);});
test('HA mix sharing skips ordinary services and does not send duplicate unchanged documents',async t=>{const h=await fixture(t);globalThis.qaState.service.features=[];h.offer(mixes());await h.flush();assert.equal(h.calls.length,0);globalThis.qaState.service.features=['ha'];h.offer(mixes());await h.flush();h.offer(mixes());await h.flush();assert.equal(h.calls.length,1);});
test('HA mix sharing drops an old offer after the login changes before its timer fires',async t=>{const h=await fixture(t);h.offer(mixes());await new Promise(r=>setImmediate(r));h.info({deviceId:'different-person'});await h.flush();assert.equal(h.calls.length,0);});
