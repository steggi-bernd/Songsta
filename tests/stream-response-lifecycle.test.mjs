import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import os from "node:os";
import { vmBundle } from "./qa-analysis-harness.mjs";
const before=process.env.QA_STREAM_BEFORE==='1'?{'electron/stream-proxy.ts':fs.readFileSync(new URL('../.test-build/qa-stream-proxy-before.ts',import.meta.url),'utf8')}:{};
async function fixture(t,finishIncoming){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"songsta-local-response-")),file=path.join(dir,"audio.wav"),active=new Set();fs.writeFileSync(file,Buffer.alloc(8*1024*1024,23));let server,finishedEarly=false;
  const transport={...http,createServer(listener){server=http.createServer((req,res)=>{if(finishIncoming){req.once("close",()=>{if(!res.writableEnded)finishedEarly=true;});const timer=setTimeout(()=>req.resume(),80);res.once("close",()=>clearTimeout(timer));}return listener(req,res);});return server;}};
  const disk={...fs,createReadStream(...args){const stream=fs.createReadStream(...args);active.add(stream);stream.once("close",()=>active.delete(stream));return stream;}};
  const api=await vmBundle('export * from "./electron/stream-proxy";',{
    "electron/local-library.ts":"export const lookForSong=async()=>{};export const localStreamPath=()=>globalThis.__file;",
    "electron/transcode.ts":"export const servedPathFor=p=>p;",
    "electron/jellyfin.ts":"export const fetchStream=async()=>{throw Error('not a local file')};",
    "electron/subsonic.ts":"export const fetchStream=async()=>{throw Error('not a local file')};",
  },{__file:file,URL},{http:transport,fs:disk});
  const port=await api.startStreamProxy();t.after(async()=>{api.stopStreamProxy();server.closeAllConnections();await new Promise(r=>server.close(()=>r()));for(const stream of active)stream.destroy();await new Promise(r=>setTimeout(r,30));assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});});
  return{url:`http://127.0.0.1:${port}/?lid=local:fixture`,active,finishedEarly:()=>finishedEarly};
}
test("a local audio response survives incoming request completion while the listener reads slowly",async t=>{
  const h=await fixture(t,true);
  const bytes=await new Promise((resolve,reject)=>{const req=http.get(h.url,res=>{if(res.statusCode!==200){reject(Error("Unexpected HTTP "+res.statusCode));req.destroy();return;}let bytes=0;res.pause();const resume=setTimeout(()=>res.resume(),250);res.on("data",part=>{bytes+=part.length;});res.once("end",()=>{clearTimeout(resume);resolve(bytes);});res.once("error",reject);});const timeout=setTimeout(()=>req.destroy(Error("Local response did not complete")),3000);req.once("error",reject);req.once("close",()=>clearTimeout(timeout));});
  assert.equal(bytes,8*1024*1024);assert.equal(h.finishedEarly(),true);
});
test("closing the actual local audio response promptly releases its file stream",async t=>{
  const h=await fixture(t,false);
  await new Promise((resolve,reject)=>{const req=http.get(h.url,res=>res.once("data",()=>{try{assert.equal(res.statusCode,200);assert.ok(h.active.size>0);res.destroy();resolve();}catch(error){res.destroy();reject(error);}}));req.once("error",reject);});
  const until=Date.now()+1000;while(h.active.size&&Date.now()<until)await new Promise(r=>setTimeout(r,10));assert.equal(h.active.size,0);
});

test("an already flushed upstream write finishes even when its drain event preceded the waiter",async t=>{
  let server,finished=false;const transport={...http,createServer(listener){server=http.createServer((req,res)=>{
    const write=res.write.bind(res);res.write=(part,...args)=>{write(part,...args);res.emit('drain');return false;};
    res.once('finish',()=>finished=true);listener(req,res);
  });return server;}};
  const api=await vmBundle('export * from "./electron/stream-proxy";',{...before,
    'electron/jellyfin.ts':"export const fetchStream=async()=>new Response(new Uint8Array(1024),{headers:{'Content-Length':'1024'}});",
    'electron/subsonic.ts':"export const fetchStream=async()=>{throw Error('unused')};",
    'electron/local-library.ts':"export const lookForSong=async()=>{};export const localStreamPath=()=>null;",
    'electron/transcode.ts':"export const servedPathFor=p=>p;",
  },{Response,URL,AbortController},{http:transport});
  const port=await api.startStreamProxy();t.after(()=>api.stopStreamProxy());
  const response=await fetch(`http://127.0.0.1:${port}/?jf=${'a'.repeat(32)}`,{signal:AbortSignal.timeout(1500)});assert.equal((await response.arrayBuffer()).byteLength,1024);
  const until=Date.now()+500;while(!finished&&Date.now()<until)await new Promise(r=>setTimeout(r,10));
  assert.equal(finished,true,'the full body reaching the client must also finish its HTTP response');
});

test("a coalesced analysis response is paced before delivery and its final byte promptly finishes HTTP",async t=>{
  let server,finished=false,budget=0,sent=0;const deliveries=[];
  const transport={...http,createServer(listener){server=http.createServer((req,res)=>{
    const write=res.write.bind(res);res.write=(part,...args)=>{sent+=part.length;deliveries.push({bytes:part.length,sent,budget});return write(part,...args);};
    res.once('finish',()=>finished=true);listener(req,res);
  });return server;}};
  const api=await vmBundle('export * from "./electron/stream-proxy";',{...before,
    'electron/jellyfin.ts':"export const fetchStream=async()=>new Response(new Uint8Array(512*1024),{headers:{'Content-Length':String(512*1024)}});",
    'electron/subsonic.ts':"export const fetchStream=async()=>{throw Error('unused')};",
    'electron/local-library.ts':"export const lookForSong=async()=>{};export const localStreamPath=()=>null;",
    'electron/transcode.ts':"export const servedPathFor=p=>p;",
    'electron/server-line.ts':"export const scanPacer=()=>bytes=>globalThis.__pace(bytes);",
  },{Response,URL,AbortController,__pace:bytes=>{budget+=bytes;return 10;}},{http:transport});
  const port=await api.startStreamProxy();t.after(()=>api.stopStreamProxy());
  const response=await fetch(`http://127.0.0.1:${port}/?jf=${'a'.repeat(32)}&analysis=fixture`,{signal:AbortSignal.timeout(1500)});assert.equal((await response.arrayBuffer()).byteLength,512*1024);
  assert.ok(deliveries.every(p=>p.budget>=p.sent),'no bytes may be delivered before their pacing budget');
  assert.ok(deliveries.every(p=>p.bytes<=64*1024),'one coalesced read must not cause a long silent pacing wait');
  const until=Date.now()+100;while(!finished&&Date.now()<until)await new Promise(r=>setTimeout(r,5));assert.equal(finished,true);
});
