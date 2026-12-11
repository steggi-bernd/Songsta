import assert from 'node:assert/strict';
import test from 'node:test';
import {vmBundle} from './qa-analysis-harness.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
async function fixture(){
  const state={login:{server:'http://old.test',serverId:'old',userId:'owner',deviceId:'qa',authorization:'Bearer old'},address:'',fetches:[],drops:[],key:async()=>'qa-old-server-key',reply:async()=>({status:200,text:async()=>JSON.stringify({code:'123456',until:Date.now()+600000})})};
  const api=await vmBundle('export {haPair,haUnlink,request} from "./electron/home-sync";',{
    'electron/persist.ts':'export const readData=()=>({address:globalThis.__qa.address});',
    'electron/jellyfin.ts':'export const syncLogin=()=>globalThis.__qa.login;export const homeAssistantKey=()=>globalThis.__qa.key();export const dropHomeAssistantKey=async()=>globalThis.__qa.drops.push(globalThis.__qa.login.server);',
    'electron/home-link-login.ts':'export const homeLinkLogin=()=>null;',
    'src/lib/syncEngine.ts':'export const defaultSyncAddress=server=>server+":8196";',
  },{__qa:state,AbortSignal,fetch:async(url,options)=>{state.fetches.push({url,options});return state.reply();}});
  return{state,api};
}
for(const change of ['server','user','service'])test('HA pairing cannot send a previous key after a '+change+' change',async()=>{
  const h=await fixture(),gate=deferred();h.state.key=()=>gate.promise;const pending=h.api.haPair();
  if(change==='server')h.state.login={...h.state.login,server:'http://new.test',serverId:'new'};
  if(change==='user')h.state.login={...h.state.login,userId:'another',authorization:'Bearer another'};
  if(change==='service')h.state.address='http://different-sync.test';
  gate.resolve('qa-old-server-key');await assert.rejects(pending,/changed/i);assert.equal(h.state.fetches.length,0);
});
test('HA unlink cannot remove another servers Jellyfin key after a delayed response',async()=>{
  const h=await fixture(),gate=deferred();h.state.reply=()=>gate.promise;const pending=h.api.haUnlink();h.state.login={...h.state.login,server:'http://new.test',serverId:'new'};
  gate.resolve({status:200,text:async()=>'{"ok":true}'});await assert.rejects(pending,/changed/i);assert.deepEqual(h.state.drops,[]);
});
test('HA pairing returns only its code and expiry, never a service secret',async()=>{
  const h=await fixture();h.state.reply=async()=>({status:200,text:async()=>JSON.stringify({code:'123456',until:12345,key:'should-not-escape',jellyfinKey:'should-not-escape'})});const reply=await h.api.haPair();assert.deepEqual(JSON.parse(JSON.stringify(reply)),{status:200,body:{code:'123456',until:12345}});assert.equal(h.state.fetches[0].options.body,'{"jellyfinKey":"qa-old-server-key"}');
});
test('HA configuration IPC rejects arbitrary bridge-control and secret-management routes',async()=>{
  const h=await fixture();for(const route of ['/v1/ha/link','/v1/ha/clients','/v1/integrations/generic/clients'])await assert.rejects(h.api.request('POST',route,{}));assert.equal(h.state.fetches.length,0);
});
