import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {recordHaReplay} from '../sync-server/ha-replay.mjs';
const bundle=await build({entryPoints:['src/lib/replayStats.ts'],bundle:true,format:'esm',platform:'node',write:false});
const client=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const song={id:'jf:qa',title:'QA song',artist:'QA Artist',album:'QA Album',thumb:'https://example.test/cover'};
function fixture(){
  const user={docs:{},listens:{items:[]}};let fails=0,conflicts=0;
  const core={userState:async()=>user,async write(u,name,rev,doc){await new Promise(r=>setImmediate(r));if(fails-->0)throw Error('QA disk failure');if(conflicts-->0){u.docs.replay={rev:(u.docs.replay?.rev??0)+1,doc:{devices:{phone:{at:1,buckets:[]},...u.docs.replay?.doc.devices}}};return{conflict:true};}if((u.docs[name]?.rev??0)!==rev)return{conflict:true};const next={rev:rev+1,doc};u.docs[name]=next;return{next};}};
  return{core,user,fail:()=>fails++,conflict:()=>conflicts++,buckets:()=>user.docs.replay.doc.devices.ha.buckets};
}
const at=new Date(2026,11,6,12,30).getTime();
const total=b=>b.flatMap(x=>Object.values(x.tracks)).reduce((n,r)=>n+r.ms,0);
for(const[name,end,ms]of[['hour',new Date(2026,11,6,13,0,2).getTime(),5000],['month',new Date(2026,11,1,0,0,2).getTime(),5000],['fractional',at+.25,1000.5]])test('HA measured Replay matches client hour/day/month buckets: '+name,async()=>{
  const h=fixture();await recordHaReplay(h.core,'owner',song,ms,end);const expected=[];for(const span of client.listeningSpans(ms,end))client.addReplaySpan(expected,song,span.ms,0,span.at);assert.deepEqual(h.buckets(),expected);
});
test('HA Replay serializes 100 concurrent room contributions without losing another device',async()=>{
  const h=fixture();h.user.docs.replay={rev:1,doc:{devices:{phone:{at:1,buckets:[]}}}};await Promise.all(Array.from({length:100},()=>recordHaReplay(h.core,'owner',song,100,at)));assert.equal(total(h.buckets()),10000);assert.deepEqual(h.user.docs.replay.doc.devices.phone,{at:1,buckets:[]});
});
test('HA Replay retries a competing device update using its new revision',async()=>{
  const h=fixture();h.conflict();await recordHaReplay(h.core,'owner',song,5000,at);assert.equal(total(h.buckets()),5000);assert.ok(h.user.docs.replay.doc.devices.phone);
});
test('HA Replay recovers after a failed publication without poisoning later work',async()=>{
  const h=fixture();h.fail();await assert.rejects(recordHaReplay(h.core,'owner',song,5000,at),/disk/);await recordHaReplay(h.core,'owner',song,5000,at);assert.equal(total(h.buckets()),5000);
});
test('HA Replay migrates legacy journal estimates once and preserves measured time on later credit',async()=>{
  const h=fixture();h.user.listens.items=[{...song,device:'ha',at:at-10000,ms:180000}];await recordHaReplay(h.core,'owner',song,5000,at,{play:true});await recordHaReplay(h.core,'owner',song,0,at,{play:true});assert.equal(total(h.buckets()),185000);assert.equal(h.buckets()[0].estimatedMs,180000);assert.equal(h.buckets()[0].plays,1);
});
test('HA Replay repeated play publication uses the durable deduplicated journal',async()=>{
  const h=fixture();await recordHaReplay(h.core,'owner',song,35000,at);h.user.listens.items.push({...song,device:'ha',at,ms:180000});await recordHaReplay(h.core,'owner',song,0,at,{play:true});await recordHaReplay(h.core,'owner',song,0,at,{play:true});assert.equal(total(h.buckets()),35000);assert.equal(h.buckets()[0].plays,1);assert.equal(h.buckets()[0].tracks[song.id].plays,1);
});
test('HA Replay removal rejects delayed spans and fresh epoch does not resurrect legacy estimates',async()=>{
  const h=fixture();h.user.docs.replay={rev:1,doc:{devices:{ha:{at,epoch:at,removed:true,buckets:[]}}}};h.user.listens.items=[{...song,device:'ha',at:at-10000,ms:180000}];await recordHaReplay(h.core,'owner',song,5000,at-1);assert.ok(h.user.docs.replay.doc.devices.ha.removed);await recordHaReplay(h.core,'owner',song,2000,at+5000);assert.equal(total(h.buckets()),2000);assert.ok(h.user.docs.replay.doc.devices.ha.epoch>at);
});
test('HA Replay safely stores unusual music tags without changing object prototypes',async()=>{
  const h=fixture();await recordHaReplay(h.core,'owner',{...song,id:'__proto__',artist:'constructor',album:'prototype'},1000,at);assert.ok(Object.hasOwn(h.buckets()[0].tracks,'__proto__'));assert.equal({}.ms,undefined);
});
test('HA Replay replaces missing artwork when a later report has a cover',async()=>{
  const h=fixture();await recordHaReplay(h.core,'owner',{...song,thumb:''},1000,at);await recordHaReplay(h.core,'owner',song,1000,at+1000);assert.equal(h.buckets()[0].tracks[song.id].thumb,song.thumb);assert.equal(Object.values(h.buckets()[0].albums)[0].thumb,song.thumb);
});
test('HA Replay rejects invalid spans before writing anything',async()=>{
  const h=fixture();for(const[ms,end]of[[NaN,at],[-1,at],[Infinity,at],[1,1e30],[8*86400000,at]])await assert.rejects(recordHaReplay(h.core,'owner',song,ms,end));assert.equal(h.user.docs.replay,undefined);
});
test('HA Replay normalizes malformed saved counters and keeps unrelated devices intact',async()=>{
  const h=fixture();h.user.docs.replay={rev:1,doc:{devices:{phone:{at:1,buckets:[]},ha:{at:1,epoch:1,buckets:[{month:'2026-12',tracks:{[song.id]:{...song,ms:'bad',plays:-10}},artists:[],albums:null,hours:Array(24).fill('bad'),days:{'2026-12-06':'bad'},plays:'bad'}]}}}};
  await recordHaReplay(h.core,'owner',song,1000,at);assert.equal(total(h.buckets()),1000);assert.equal(h.buckets()[0].hours[12],1000);assert.ok(h.user.docs.replay.doc.devices.phone);
});
