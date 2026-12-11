import assert from 'node:assert/strict';
import test from 'node:test';
import {privateAddress,fromHomeNetwork} from '../sync-server/ha.mjs';
import {haHarness,ENTITY,ROOM,track} from './qa-ha-harness.mjs';

test('HA network gate rejects malformed private-looking IP addresses',()=>{
  for(const ip of ['10.999.1.1','192.168.2.999','127.0.0.999','fd12:bogus','fe80:bad'])assert.equal(privateAddress(ip),false,ip);
});
test('HA network gate checks standardized Forwarded addresses too',()=>{
  assert.equal(fromHomeNetwork({socket:{remoteAddress:'172.18.0.1'},headers:{forwarded:'for=8.8.8.8;proto=https'}}),false);
});
test('HA seeking forward does not immediately earn a play',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();assert.equal(await h.command({action:'playList',tracks:[track()]}),'done');
  await h.report('playing',0);h.advance(1000);await h.command({action:'seek',positionMs:150000});await h.report('playing',0);
  assert.equal((await h.request('GET','/v1/listens')).body.listens.length,0);
});
test('HA short actual listening time is published in measured Replay without a full play',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();await h.command({action:'playList',tracks:[track()]});await h.report('playing',0);
  h.advance(5000);await h.report('playing',5);await h.command({action:'pause'});
  const replay=(await h.doc('replay')).doc;assert.ok(replay?.devices?.ha,'missing measured HA contribution');
  const rows=replay.devices.ha.buckets.flatMap(b=>Object.values(b.tracks));assert.equal(rows.reduce((n,r)=>n+r.ms,0),5000);assert.equal(rows.reduce((n,r)=>n+r.plays,0),0);
});
test('HA buffering does not earn a play just because wall-clock position advances',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();await h.command({action:'playList',tracks:[track()]});await h.report('buffering',0);
  h.advance(100000);await h.report('buffering',0);assert.equal((await h.request('GET','/v1/listens')).body.listens.length,0);
});
test('HA replacing the owner revokes the previous owners stream tickets',async t=>{
  const h=await haHarness(t);await h.pair();await h.command({action:'playList',tracks:[track()]});
  const play=(await h.words()).commands.find(c=>c.type==='play'),route=new URL(play.url).pathname;
  assert.equal((await h.request('GET',route,undefined,{token:null})).status,200);await h.pair('other');
  assert.equal((await h.request('GET',route,undefined,{token:null})).status,404);
});
test('HA unlinking during library lookup cannot resurrect rooms or publish a stale play',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();h.advance(16*60*1000);await h.integration('GET','/v1/ha/now');const gate=h.holdCatalog();
  const posted=await h.request('POST','/v1/devices/'+ROOM+'/commands',{command:{action:'playList',tracks:[track(1,{id:'local:qa'})]}});
  await gate.entered;assert.equal((await h.request('DELETE','/v1/ha/link')).status,200);gate.release();
  for(let n=0;n<30;n++){const state=await h.request('GET','/v1/devices/'+ROOM+'/commands/'+posted.body.id);if(state.body.state==='done')break;await new Promise(r=>setTimeout(r,10));}
  const devices=(await h.request('GET','/v1/devices')).body.devices;assert.ok(!devices.some(d=>d.id===ROOM));
  assert.ok(!(await h.doc('position')).doc?.playing,'stale playback escaped the unlinked bridge');
});
test('HA reconnect performs the intended catalog warm-up',async t=>{
  const h=await haHarness(t);await h.pair();for(let n=0;n<25&&!h.calls.some(c=>c.path==='/Items');n++)await new Promise(r=>setTimeout(r,10));
  assert.ok(h.calls.some(c=>c.path==='/Items'),'hello never warmed the library');
});

test('HA unlink closes an old authenticated long poll before it can receive a new owners commands',async t=>{
  const h=await haHarness(t);await h.pair();const seq=(await h.words()).seq;
  const waiting=h.integration('GET','/v1/ha/link/commands?wait=5&since='+seq);await new Promise(r=>setTimeout(r,30));
  await h.request('DELETE','/v1/ha/link');await h.pair('other');await h.command({action:'playList',tracks:[track()]},'other');
  const stale=await waiting;assert.equal(stale.status,401);assert.equal(stale.body.commands,undefined);
});

test('HA paused time stays unchanged and resume adds only new actual listening',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();await h.command({action:'playList',tracks:[track()]});await h.report('playing',0);h.advance(5000);await h.command({action:'pause'});
  const total=async()=>Object.values((await h.doc('replay')).doc.devices.ha.buckets[0].tracks).reduce((n,t)=>n+t.ms,0);
  assert.equal(await total(),5000);h.advance(60000);await h.report('paused',5);assert.equal(await total(),5000);
  await h.command({action:'play'});await h.report('playing',5);h.advance(3000);await h.command({action:'pause'});assert.equal(await total(),8000);
});

test('HA starts earning heard time only when a speaker really starts',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();await h.command({action:'playList',tracks:[track()]});h.advance(20000);await h.report('playing',0);h.advance(2000);await h.command({action:'pause'});
  const rows=(await h.doc('replay')).doc.devices.ha.buckets.flatMap(b=>Object.values(b.tracks));assert.equal(rows.reduce((n,t)=>n+t.ms,0),2000);
});

test('HA reconnection does not count the disconnected gap as heard time',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();await h.command({action:'playList',tracks:[track(1,{duration:3600})]});await h.report('playing',0);h.advance(4000);await h.report('playing',4);
  h.advance(10*60*1000);await h.report('playing',4);h.advance(2000);await h.command({action:'pause'});
  const rows=(await h.doc('replay')).doc.devices.ha.buckets.flatMap(b=>Object.values(b.tracks));assert.equal(rows.reduce((n,t)=>n+t.ms,0),6000);
});

test('HA late end report cannot count beyond the remaining song length',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();await h.command({action:'playList',tracks:[track(1,{duration:40})]});await h.report('playing',0);h.advance(80000);await h.report('idle');
  const rows=(await h.doc('replay')).doc.devices.ha.buckets.flatMap(b=>Object.values(b.tracks));assert.equal(rows.reduce((n,t)=>n+t.ms,0),40000);
});

test('HA stopping a short clip near its start does not skip to the next song',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();await h.command({action:'playList',tracks:[track(1,{duration:5}),track(2)]});await h.report('playing',0);h.advance(1000);await h.report('idle');
  const plays=(await h.words()).commands.filter(c=>c.type==='play');assert.equal(plays.length,1);
});

test('HA buffering freezes the displayed position as well as Replay time',async t=>{
  const h=await haHarness(t,{clock:true});await h.pair();await h.command({action:'playList',tracks:[track()]});await h.report('playing',0);h.advance(4000);await h.report('buffering',4);h.advance(20000);
  const devices=(await h.request('GET','/v1/devices')).body.devices;assert.equal(devices.find(d=>d.id===ROOM).doc.positionMs,4000);
});

test('HA unlink revokes a search that was already awaiting Jellyfin',async t=>{
  const h=await haHarness(t);await h.pair();const gate=h.holdCatalog();const pending=h.integration('GET','/v1/ha/search?q=QA');await gate.entered;await h.request('DELETE','/v1/ha/link');gate.release();const response=await pending;assert.equal(response.status,401);assert.equal(response.body.songs,undefined);
});

test('HA voice request cannot cross into a replacement owners session during lookup',async t=>{
  const h=await haHarness(t);await h.pair();const gate=h.holdCatalog();const pending=h.integration('POST','/v1/ha/play',{room:ENTITY,what:'QA song 1'});await gate.entered;await h.pair('other');gate.release();const response=await pending;assert.equal(response.status,401);assert.ok(!(await h.doc('position')).doc?.playing);assert.equal((await h.words()).commands.filter(c=>c.type==='play').length,0);
});
