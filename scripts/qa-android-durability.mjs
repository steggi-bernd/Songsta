/** Real QA media session in background, then backup/restore and a process-killed commit. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {adbPath,androidDevice} from './qa-local.mjs';
const out='.test-build/qa-android',events=[],checks=[],adb=adbPath,target=androidDevice(),qa='com.bytune.mobile.qa';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const drive=(...args)=>{const text=execFileSync(process.execPath,['scripts/qa-android-device.mjs',...args],{encoding:'utf8',windowsHide:true,timeout:40000});events.push({args,at:Date.now(),text});return args[0]==='start'?text:JSON.parse(text);};
const command=(action,args)=>drive('command',action,...(args?[JSON.stringify(args)]:[])).result;
const shell=(...args)=>execFileSync(adb,['-s',target,'shell',...args],{encoding:'utf8',windowsHide:true,timeout:15000});
function check(name,condition,detail){checks.push({name,pass:!!condition,detail});assert.ok(condition,name+': '+JSON.stringify(detail));}
async function restart(){drive('start');for(let n=0;n<3;n++){await wait(1800);try{return command('state');}catch{}}throw Error('QA app did not return after restart');}
try{
  drive('start');command('seed');command('clear-history');command('speed',{speed:1});const began=command('play');
  check('QA owns the foreground before moving it back',shell('dumpsys','activity','activities').split('\n').some(l=>l.includes('topResumedActivity=')&&l.includes(qa)));
  shell('input','keyevent','3');await wait(32000);const native=drive('native','state');
  check('native media session continues in background',native.isPlaying&&native.positionMs>31000&&native.positionMs<49000,native);
  drive('native','pause');drive('start');await wait(600);const stopped=command('state');
  check('background heard time matches the real position',!stopped.native.isPlaying&&Math.abs(stopped.replay.totalMs-stopped.native.positionMs)<1200,{heard:stopped.replay.totalMs,position:stopped.native.positionMs});
  check('background playback earns exactly one play',stopped.replay.plays===1&&stopped.journal.length===1,{plays:stopped.replay.plays,journal:stopped.journal.length});
  const savedProfile=command('profile');const backup=command('backup');
  command('clear-history');check('QA history was changed after the backup',command('state').replay.totalMs===0);
  const restored=command('restore');check('real native restore committed',restored.restored===true);
  drive('command','restart');await wait(1800);const after=await restart();
  check('backup restores exact measured time after process restart',after.replay.totalMs===backup.total,{saved:backup.total,restored:after.replay.totalMs});
  check('backup restores the own profile and journal',after.profile.name===savedProfile.name&&after.profile.color===savedProfile.color&&after.journal.length===1,{profile:after.profile,journal:after.journal});
  const beforePid=shell('pidof',qa).trim();drive('command','crash-restore');await wait(2500);let pid;try{pid=shell('pidof',qa).trim();}catch(error){if(error.status!==1)throw error;pid='';}check('QA writer really exited at the interrupted commit',pid!==beforePid,{beforePid,afterPid:pid,serviceMayRestart:true});
  const interrupted=JSON.parse(shell('run-as',qa,'cat','files/qa-first.json'));check('process stopped after the first real file replacement',interrupted.new==='first',interrupted);
  await restart();const rollback=command('crash-result');check('interrupted multi-file restore recovers both old native files',rollback.first.old==='first'&&rollback.second.old==='second',rollback);
  drive('check');
}catch(error){checks.push({name:'run completed',pass:false,error:String(error.stack??error)});process.exitCode=1;}
finally{try{command('pause');}catch{}fs.writeFileSync(out+'/durability-results.json',JSON.stringify({at:new Date().toISOString(),checks,events},null,2));console.log(JSON.stringify({checks},null,2));}
