/** Real Android playback with silent, private QA WAVs; no production app access. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const out='.test-build/qa-android',events=[],checks=[];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function command(action,args){const start=Date.now();const value=JSON.parse(execFileSync(process.execPath,['scripts/qa-android-device.mjs','command',action,...(args?[JSON.stringify(args)]:[])],{encoding:'utf8',windowsHide:true,timeout:35000}));assert.equal(value.pass,true);events.push({action,start,end:Date.now(),...value});return value.result;}
function check(name,condition,detail){checks.push({name,pass:!!condition,detail});assert.ok(condition,name+': '+JSON.stringify(detail));}
const total=s=>s.replay.totalMs;
try{
  command('seed');command('clear-history');command('speed',{speed:1});
  const first=command('play');await wait(2500);const paused=command('pause');
  const elapsed=total(paused)-total(first),advance=paused.native.positionMs-first.native.positionMs;
  check('foreground measured time follows native playback',Math.abs(elapsed-advance)<550&&elapsed>2400&&elapsed<6500,{elapsed,advance});
  check('short playback earns no full play',paused.replay.plays===0&&paused.journal.length===0,{plays:paused.replay.plays,journal:paused.journal.length});
  await wait(1800);const idle=command('state');check('pause adds no heard time',total(idle)===total(paused),{before:total(paused),after:total(idle)});
  const sought=command('seek',{ms:35000});check('paused seek adds no heard time',total(sought)===total(idle)&&sought.native.positionMs>=34900,{before:total(idle),after:total(sought),position:sought.native.positionMs});
  const resumed=command('resume');await wait(2000);const stopped=command('pause');
  check('resume after seek counts only heard interval',total(stopped)-total(resumed)>1800&&total(stopped)-total(resumed)<5000,{heard:total(stopped)-total(resumed),position:stopped.native.positionMs});
  command('seek',{ms:0});command('speed',{speed:2});const fast=command('resume');await wait(2200);const fastEnd=command('pause');
  const heard=total(fastEnd)-total(fast),media=fastEnd.native.positionMs-fast.native.positionMs;
  check('double speed counts wall listening time',heard>2000&&heard<5000&&media/heard>1.65&&media/heard<2.35,{heard,media,ratio:media/heard});
  command('speed',{speed:1});const beforeNext=command('state');const next=command('next');
  check('next while paused stays paused',next.player.index===1&&!next.native.isPlaying&&total(next)===total(beforeNext),{index:next.player.index,playing:next.native.isPlaying});
  command('resume');await wait(1500);const nextEnd=command('pause');
  check('queue switch attributes time to the new track',nextEnd.player.index===1&&nextEnd.replay.every.some(t=>t.id===nextEnd.player.queue[1]&&t.ms>1000),{before:total(beforeNext),after:total(nextEnd),tracks:nextEnd.replay.every,index:next.player.index});
  const volume=command('volume-check');const restored=command('state');check('media volume is restored after native gain checks',Math.abs(restored.mediaVolume-volume.baseline)<.001,volume);
  check('partial native file write preserves valid recovery copy',command('storage-recovery').ms===12345);
}catch(error){checks.push({name:'run completed',pass:false,error:String(error.stack??error)});process.exitCode=1;}
finally{try{command('pause');command('speed',{speed:1});}catch{}fs.writeFileSync(out+'/playback-results.json',JSON.stringify({at:new Date().toISOString(),device:'SM-S918B / Android 17',audio:'silent PCM; supplied metadata is synthetic',checks,events},null,2));console.log(JSON.stringify({checks},null,2));}
