import assert from 'node:assert/strict';
import test from 'node:test';
import {haHarness,ENTITY,track} from './qa-ha-harness.mjs';
for(const ending of ['disable','inventory removal','unlink','new owner','same owner re-pair'])test('HA keeps the final heard interval on '+ending,async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();await h.command({action:'playList',tracks:[track()]});await h.report('playing',0);h.advance(5000);
  if(ending==='disable')await h.request('PUT','/v1/ha/players/'+ENTITY,{on:false});
  if(ending==='inventory removal')await h.integration('POST','/v1/ha/link/hello',{base:'http://192.168.1.50:8196',players:[]});
  if(ending==='unlink')await h.request('DELETE','/v1/ha/link');
  if(ending==='new owner')await h.pair('other');
  if(ending==='same owner re-pair')await h.pair();
  const own=(await h.doc('replay')).doc?.devices?.ha;assert.ok(own,'missing final Replay publication');assert.equal(own.buckets.flatMap(b=>Object.values(b.tracks)).reduce((n,r)=>n+r.ms,0),5000);
});

test('HA unlink does not wait behind a catalog lookup for an existing room',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();await h.command({action:'playList',tracks:[track()]});h.advance(16*60000);await h.integration('GET','/v1/ha/now');const gate=h.holdCatalog();
  await h.request('POST','/v1/devices/ha.'+ENTITY+'/commands',{command:{action:'enqueue',tracks:[track(2,{id:'local:queue'})]}});await gate.entered;
  const timeout=Symbol('timeout');let timer;
  try{
    const response=await Promise.race([h.request('DELETE','/v1/ha/link'),new Promise(r=>{timer=setTimeout(()=>r(timeout),1000)})]);assert.notEqual(response,timeout,'unlink waited for the blocked catalog');assert.equal(response.status,200);
  }finally{clearTimeout(timer);gate.release();}
});
