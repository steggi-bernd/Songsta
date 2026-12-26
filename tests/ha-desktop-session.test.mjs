import assert from 'node:assert/strict';
import test from 'node:test';
import {vmBundle} from './qa-analysis-harness.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
async function fixture(){
  const state={login:{server:'http://old.test',serverId:'old',userId:'owner',deviceId:'qa',authorization:'Bearer old'},address:'',fetches:[],drops:[],key:async()=>'qa-old-server-key',reply:async()=>({status:200,text:async()=>JSON.stringify({code:'123456',until:Date.now()+600000})})};
  const api=await vmBundle('export {haPair,haUnlink,haClients,haMakeClient,haDropClient,request} from "./electron/home-sync";',{
    'electron/persist.ts':'export const readData=()=>({address:globalThis.__qa.address}); export const readKept = (n) => readData(n);',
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
test('keys for other systems have calls of their own: only what they need goes out, the key comes back this once',async()=>{
  const h=await fixture(),key='ab'.repeat(32),answer=(status,body)=>{h.state.reply=async()=>({status,text:async()=>JSON.stringify(body)});},plain=v=>JSON.parse(JSON.stringify(v));
  answer(200,{clients:[{id:'0123456789abcdef',name:'Node-RED',scopes:['read','control'],keyHash:'should-not-escape'},{id:5}]});
  assert.deepEqual(plain(await h.api.haClients()),[{id:'0123456789abcdef',name:'Node-RED',control:true}]);
  answer(201,{id:'0123456789abcdef',name:'n8n',scopes:['read'],key,jellyfinKey:'should-not-escape'});
  assert.deepEqual(plain(await h.api.haMakeClient('  n8n  ','yes')),{id:'0123456789abcdef',key});
  assert.equal(h.state.fetches.at(-1).options.body,'{"name":"n8n","scopes":["read"]}','anything but a plain yes only sees');
  await h.api.haMakeClient('n8n',true);assert.deepEqual(JSON.parse(h.state.fetches.at(-1).options.body).scopes,['read','control']);
  answer(201,{id:'0123456789abcdef',key:'short'});await assert.rejects(h.api.haMakeClient('x',true),/gave no key/);
  answer(403,{error:'Only the linked administrator manages clients'});await assert.rejects(h.api.haClients(),/Only the linked administrator/);
  const asked=h.state.fetches.length;for(const id of ['','../link','0123456789abcde','0123456789ABCDEF',null,{}])await assert.rejects(h.api.haDropClient(id),/No such key/);assert.equal(h.state.fetches.length,asked);
  answer(200,{clients:[]});assert.deepEqual(plain(await h.api.haDropClient('0123456789abcdef')),[]);
  assert.equal(h.state.fetches.at(-1).url,'http://old.test:8196/v1/ha/clients/0123456789abcdef');assert.equal(h.state.fetches.at(-1).options.method,'DELETE');
  const gate=deferred();h.state.reply=()=>gate.promise;const pending=h.api.haMakeClient('n8n',true);h.state.login={...h.state.login,userId:'another'};
  gate.resolve({status:201,text:async()=>JSON.stringify({id:'0123456789abcdef',key})});await assert.rejects(pending,/changed/i);
});
