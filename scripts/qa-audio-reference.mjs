/** Real FFmpeg/SQLite acceptance with known synthetic keys, formats, damaged inputs and a long recording. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
const root=process.cwd(), out=path.join(root,".test-build/qa-audio-reference"), dir=fs.mkdtempSync(path.join(os.tmpdir(),"songsta-reference-"));
fs.mkdirSync(out,{recursive:true});
const {runIndex}=createRequire(import.meta.url)("../dist-electron/passage-worker.js");
const rate=11025, checks=[], rows=[], files=[], began=Date.now();
const report={synthetic:true,startedAt:new Date().toISOString(),checks,rows,sourceHashes:Object.fromEntries(["scripts/qa-audio-reference.mjs","electron/passage-worker.ts","electron/full-sound-analysis.ts","electron/key-analysis.ts","electron/sound-analysis.ts","electron/passage-analysis.ts","electron/song-dna.ts"].map(f=>[f,createHash("sha256").update(fs.readFileSync(f)).digest("hex")]))};
const ff=(args)=>execFileSync("ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-threads","1",...args],{windowsHide:true,timeout:60000});
function wav(file,samples){const pcm=Buffer.from(Int16Array.from(samples,v=>Math.round(Math.max(-1,Math.min(1,v))*32767)).buffer),h=Buffer.alloc(44);h.write("RIFF");h.writeUInt32LE(pcm.length+36,4);h.write("WAVEfmt ",8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(rate,24);h.writeUInt32LE(rate*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write("data",36);h.writeUInt32LE(pcm.length,40);fs.writeFileSync(file,Buffer.concat([h,pcm]));}
function tonal(key,minor){const s=new Float32Array(rate*37);for(let part=0;part<4;part++)for(let n=0;n<rate*8;n++){let v=0;for(const note of [0,minor?3:4,7])for(const harmonic of [1,2,3])v+=Math.sin(2*Math.PI*440*2**((48+key+[0,5,7,0][part]+note-69)/12)*harmonic*n/rate)/harmonic**2;s[rate*3+part*rate*8+n]=v*.07;}return s;}
const add=(file,extra={})=>{const t={id:`local:ref-${files.length}`,sig:String(fs.statSync(file).size),path:file,title:path.basename(file),artist:`QA ${files.length}`,...extra};files.push(t);return t;};
function converted(base,extra){for(const [format,args]of [["flac",["-ar","96000","-ac","2","-sample_fmt","s32","-c:a","flac"]],["mp3",["-c:a","libmp3lame","-b:a","192k"]],["ogg",["-c:a","libvorbis","-q:a","5"]],["opus",["-c:a","libopus","-b:a","128k"]],["m4a",["-c:a","aac","-b:a","192k"]]]){const target=base.replace(/\.wav$/,`.${format}`);ff(["-i",base,...args,target]);add(target,{...extra,format});}}
const check=(name,fn)=>{fn();checks.push({name,pass:true});console.log("PASS "+name);};
try{
  for(const minor of [false,true])for(let key=0;key<12;key++){
    const base=path.join(dir,`key-${key}-${minor?"minor":"major"}.wav`);wav(base,tonal(key,minor));add(base,{expectedKey:key,expectedMinor:minor,format:"wav"});
    converted(base,{expectedKey:key,expectedMinor:minor});
  }
  for(const bpm of [90,120,128,150]){
    const samples=new Float32Array(rate*95);let seed=1234567;const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32-.5;};
    for(let beat=0;beat*60/bpm<95;beat++){const at=Math.round(beat*60/bpm*rate);for(let n=0;n<900&&at+n<samples.length;n++)samples[at+n]+=.6*Math.exp(-n/160)*(.8*noise()+.6*Math.sin(2*Math.PI*70*n/rate));}
    const base=path.join(dir,`tempo-${bpm}.wav`);wav(base,samples);add(base,{expectedBpm:bpm,format:"wav"});converted(base,{expectedBpm:bpm});
  }
  const silence=path.join(dir,"silence.wav");wav(silence,new Float32Array(rate*40));add(silence,{unknown:true,format:"silence"});
  let seed=1234567;const noise=new Float32Array(rate*40);for(let n=0;n<noise.length;n++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;noise[n]=(seed/2**32-.5)*.2;}const noiseFile=path.join(dir,"noise.wav");wav(noiseFile,noise);add(noiseFile,{unknown:true,format:"noise"});
  const long=path.join(dir,"long.flac");ff(["-stream_loop","31","-i",files[0].path,"-c:a","flac",long]);add(long,{expectedKey:0,expectedMinor:false,format:"long-flac"});
  const bad=[];for(const [name,data]of [["empty.mp3",Buffer.alloc(0)],["broken.flac",Buffer.from("fLaC broken")],["broken.m4a",Buffer.from("not an mp4")],["truncated.wav",fs.readFileSync(files[0].path).subarray(0,20)]]){const file=path.join(dir,name);fs.writeFileSync(file,data);bad.push(add(file,{broken:true,format:name}));}bad.push({id:"local:missing",sig:"missing",path:path.join(dir,"missing.mp3"),broken:true});files.push(bad.at(-1));
  const dbFile=path.join(dir,"index.sqlite"), start=performance.now();
  const status=await runIndex(dbFile,files,{action:"scan",ffmpeg:"ffmpeg"},()=>{},undefined,s=>{const t=files.find(t=>t.id===s.id);rows.push({id:t.id,format:t.format,expectedKey:t.expectedKey,expectedMinor:t.expectedMinor,expectedBpm:t.expectedBpm,unknown:t.unknown,facts:s.facts});});
  report.scanMs=Math.round(performance.now()-start);report.status=status;
  check("all 144 tonal references are decoded and return paired sound results",()=>assert.equal(rows.filter(r=>r.expectedKey!==undefined&&r.format!=="long-flac").length,144));
  const tonalRows=rows.filter(r=>r.expectedKey!==undefined);report.keyAccuracy={correct:tonalRows.filter(r=>r.facts.key===r.expectedKey&&r.facts.minor===r.expectedMinor).length,total:tonalRows.length};
  check("all 24 reference keys survive six actual audio formats",()=>assert.equal(report.keyAccuracy.correct,report.keyAccuracy.total,JSON.stringify(tonalRows.filter(r=>r.facts.key!==r.expectedKey||r.facts.minor!==r.expectedMinor).map(r=>({format:r.format,expected:[r.expectedKey,r.expectedMinor],actual:[r.facts.key,r.facts.minor]})))));
  const tempoRows=rows.filter(r=>r.expectedBpm);report.tempoAccuracy={correct:tempoRows.filter(r=>Math.abs(r.facts.bpm-r.expectedBpm)<1.5).length,total:tempoRows.length,maxError:Math.max(...tempoRows.map(r=>Math.abs(r.facts.bpm-r.expectedBpm)))};
  check("four steady reference tempos survive six formats and processing boundaries",()=>{assert.equal(tempoRows.length,24);assert.equal(report.tempoAccuracy.correct,24,JSON.stringify(tempoRows.map(r=>({bpm:r.expectedBpm,format:r.format,actual:r.facts.bpm}))));});
  check("encoding preserves loudness and relative energy on the steady references",()=>{for(const r of tempoRows){const baseline=tempoRows.find(b=>b.format==="wav"&&b.expectedBpm===r.expectedBpm);assert.ok(Math.abs(r.facts.loudness-baseline.facts.loudness)<1.5);assert.ok(Math.abs(r.facts.energy-baseline.facts.energy)<.12);}});
  check("silence and noise do not invent a known key",()=>{for(const r of rows.filter(r=>r.unknown))assert.equal(r.facts.key,-1,r.format);});
  check("broken, missing and truncated inputs fail without blocking the remaining library",()=>{assert.equal(status.failed,bad.length);assert.equal(status.indexed,files.length-bad.length);});
  check("full recording endpoints survive encoding and the 19.7-minute reference",()=>{for(const r of tonalRows){assert.ok(Math.abs(r.facts.introSilence-3)<.4,JSON.stringify(r));assert.ok(Math.abs(r.facts.outroSilence-2)<.4,JSON.stringify(r));assert.equal(r.facts.excerpt,undefined);assert.equal(r.facts.analysisVersion,2);}});
  const db=new DatabaseSync(dbFile);try{check("only complete finite paired results are committed to SQLite",()=>{const saved=db.prepare("SELECT sound,sound_version,length(sections) AS bytes FROM songs").all();assert.equal(saved.length,rows.length);for(const r of saved){assert.equal(r.sound_version,2);assert.ok(r.bytes>0);const f=JSON.parse(r.sound);for(const k of ["bpm","energy","loudness","keyConfidence"])assert.ok(Number.isFinite(f[k]),k);}});}finally{db.close();}
  const dna=await runIndex(dbFile,files,{action:"dna",id:files[0].id},()=>{});
  check("DNA recognises the same full reference after lossy conversion",()=>{assert.equal(dna.indexed,true);for(const format of ["mp3","ogg","opus","m4a"]){const id=files.find(t=>t.expectedKey===0&&t.expectedMinor===false&&t.format===format).id;assert.ok(dna.matches.some(m=>m.id===id),format);}});
  report.peakRssMiB=Math.round(process.resourceUsage().maxRSS/1024);check("full analysis remains within a 512-MiB process budget",()=>assert.ok(report.peakRssMiB<512));
  report.pass=true;
}catch(error){report.pass=false;report.error=error.stack;console.error(error.stack);process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();report.elapsedMs=Date.now()-began;fs.writeFileSync(path.join(out,"report.json"),JSON.stringify(report,null,2));assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});console.log(JSON.stringify({pass:report.pass,checks:checks.length,keys:report.keyAccuracy,elapsedMs:report.elapsedMs,peakRssMiB:report.peakRssMiB}));}
