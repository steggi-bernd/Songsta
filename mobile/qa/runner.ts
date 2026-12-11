/** Only imported by scripts/qa-android-build.mjs in its separate QA snapshot. */
import {File,Paths} from "expo-file-system";
import Player from "../modules/media3-player";
import {usePlayer} from "../src/stores/player";
import {useReplay,flushReplay,phoneReplayBuckets} from "../src/stores/replay";
import {useListens} from "../src/stores/listens";
import {useLocalMusic} from "../src/stores/localMusic";
import {useLibrary} from "../src/stores/library";
import {useSettings} from "../src/stores/settings";
import {useSoundShare} from "../src/stores/soundShare";
import {useDnaShare} from "../src/stores/dnaShare";
import {useProfiles,saveOwnProfile,refreshHome,loadOther,enterGuest,leaveGuest,unlockProfile,giveBackAccess} from "../src/stores/profiles";
import {useDevices} from "../src/stores/devices";
import {loadHomeLink,homeLink,homeDeviceId,pairWith,chooseProfile,forgetHomeLink} from "../src/homeLink";
import {makeBackup} from "../src/backup";
import {restoreBackup} from "../src/phoneBackup";
import {readJson,writeJson,restoreJsonFiles} from "../src/storage";
import {stopSync,startSync,readListensNow,syncLookNow,useSync} from "../src/sync";
import {soundKeyOf,toWireSound} from "../../src/lib/soundShare";
import {summarizeBuckets} from "../../src/lib/replaySummary";
let started=false,busy=false;
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const check=(value:unknown,message:string)=>{if(!value)throw Error(message);};
const json=(name:string,value:unknown)=>new File(Paths.document,name).writeSync(JSON.stringify(value));
const ownTotal=()=>{flushReplay();return summarizeBuckets(phoneReplayBuckets(useListens.getState().shared),"all");};
const state=async()=>({native:await Player.getState(),replay:ownTotal(),journal:useListens.getState().listens,player:{queue:usePlayer.getState().queue.map(t=>t.id),index:usePlayer.getState().index,isPlaying:usePlayer.getState().isPlaying,error:usePlayer.getState().error},profile:useProfiles.getState().own,mediaVolume:await Player.getMediaVolume(),sync:{status:useSync.getState().status,linked:!!homeLink(),mode:homeLink()?.mode,device:homeDeviceId(),devices:useDevices.getState().others,profiles:useProfiles.getState(),shared:useListens.getState().shared,sentCount:useListens.getState().sentCount,publicSnapshot:useReplay.getState().snapshot("QA state",homeLink()?homeDeviceId():undefined)}});
function seed(){
  const rate=11025,seconds=50,bytes=new Uint8Array(44+rate*seconds*2),view=new DataView(bytes.buffer);const text=(at:number,s:string)=>{for(let n=0;n<s.length;n++)bytes[at+n]=s.charCodeAt(n);};text(0,"RIFF");view.setUint32(4,bytes.length-8,true);text(8,"WAVEfmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,"data");view.setUint32(40,bytes.length-44,true);
  const files=["A","B","C"].map((letter,i)=>{const file=new File(Paths.document,`qa-${letter}.wav`);file.writeSync(bytes);return{uri:file.uri,folder:Paths.document.uri,name:`QA ${letter}.wav`,path:`QA ${letter}.wav`,modified:Date.now()+i,size:bytes.length,title:`QA Reference ${letter}`,artist:`QA Artist ${i}`,album:"QA album",durationMs:seconds*1000,sampleRate:rate,bits:16};});
  useLocalMusic.setState({files,folders:[{uri:Paths.document.uri,name:"QA fixtures"}],restored:true,withoutServer:true});writeJson("local-music.json",{files,folders:[],withoutServer:true});useLibrary.getState().applyLocal();
  const tracks=useLibrary.getState().tracks,songs:any={},dna:any={};check(tracks.length>=3,"Synthetic library missing");
  for(const t of tracks){const key=soundKeyOf(t);if(key)songs[key]=toWireSound({bpm:120,key:0,minor:false,energy:.5,loudness:-18,introSilence:0,outroSilence:0,headDb:-18,tailDb:-18,analysisVersion:2,keyConfidence:.9,keyAgreement:1,keyWindows:4,keyStatus:"known"});}
  const a=soundKeyOf(tracks[0]),b=soundKeyOf(tracks[1]);if(a&&b){dna[a]={at:Date.now(),r:[{k:b,n:"s",l:4,d:12,p:[[8,10,12]]}]};dna[b]={at:Date.now(),r:[{k:a,n:"s",l:4,d:12,p:[[10,8,12]]}]};}
  useSoundShare.getState().keepSounds({songs});useDnaShare.getState().keep({songs:dna});
  return{tracks:tracks.map(t=>({id:t.id,title:t.title,localPath:t.localPath})),audio:"silent PCM; supplied analysis metadata tests shared-data/UI behaviour"};
}
async function action(name:string,args:any){
  if(name==="seed")return seed();
  if(name==="state")return state();
  if(name==="sync-pair"){
    check(/^http:\/\/192\.168\.178\.71:4\d{4}\/home$/.test(args.address),"QA pairing refuses non-test service");
    stopSync();await loadHomeLink();forgetHomeLink();
    const paired=await pairWith({address:args.address,id:"qa-fixture",name:"QA Pi",pairing:true},args.code,{name:"Songsta QA phone"});check(paired==="paired","QA pairing failed: "+paired);
    const chosen=await chooseProfile(args.mode==="new"?"new":"same",{name:"QA phone separate",color:"#7fb8ae"});check(typeof chosen==="object","QA profile choice failed");
    useSettings.getState().change({shareListens:true,recordListening:true});await startSync();await wait(1000);await readListensNow();await refreshHome();return state();
  }
  if(name==="sync-refresh"){syncLookNow();await readListensNow();await refreshHome();return state();}
  if(name==="sync-unlink"){stopSync();forgetHomeLink();return state();}
  if(name==="recording"){check(typeof args.enabled==="boolean","Boolean required");useSettings.getState().change({recordListening:args.enabled});return state();}
  if(name==="sharing"){check(typeof args.enabled==="boolean","Boolean required");useSettings.getState().change({shareListens:args.enabled});return state();}
  if(name==="profile-visit"){check(/^[a-f0-9]{32}$/.test(args.id),"QA profile id required");const other=await loadOther(args.id),entered=await enterGuest(args.id);return{other,entered,profiles:useProfiles.getState()};}
  if(name==="profile-unlock"){const result=await unlockProfile(args.id,args.password,"Songsta QA phone");await refreshHome();return{result,profiles:useProfiles.getState()};}
  if(name==="profile-leave"){if(args.id)await giveBackAccess(args.id);leaveGuest();return useProfiles.getState();}
  if(name==="clear-history"){stopSync();await Player.pause();useListens.getState().clearAll();return state();}
  if(name==="play"){const tracks=useLibrary.getState().tracks;check(tracks.length>0,"Seed the test library first");usePlayer.getState().playTracks(tracks,args?.index??0,"QA playback",false);await wait(800);return state();}
  if(name==="pause"){await Player.pause();await wait(350);flushReplay();return state();}
  if(name==="resume"){await Player.play();await wait(350);return state();}
  if(name==="seek"){usePlayer.getState().seek(Number(args.ms));await wait(400);return state();}
  if(name==="next"){usePlayer.getState().next();await wait(600);return state();}
  if(name==="speed"){check([.5,1,1.5,2].includes(args.speed),"Invalid test speed");useSettings.setState({speed:args.speed});await Player.setTuning(false,args.speed,0,true);return state();}
  if(name==="volume-check"){
    const baseline=await Player.getMediaVolume();json("qa-volume-baseline.json",{baseline,active:true});const samples=[];
    try{for(const asked of [0,.25,.5,.75,1]){await Player.setMediaVolume(asked);await wait(150);const actual=await Player.getMediaVolume();check(Math.abs(asked-actual)<.08,"Media-volume mismatch");samples.push({asked,actual});}for(const db of [0,-6,-20,-80]){await Player.setGain(db);await wait(200);const observed:any=await Player.getState();check(Math.abs(observed.qaVolume-Math.pow(10,db/20))<.025,"Native gain mismatch");samples.push({db,qaVolume:observed.qaVolume});}return{samples,baseline};}
    finally{await Player.setGain(0);await Player.setMediaVolume(baseline);json("qa-volume-baseline.json",{baseline,active:false});}
  }
  if(name==="storage-recovery"){
    const main=new File(Paths.document,"qa-storage.json"),next=new File(Paths.document,"qa-storage.json.next");if(main.exists)main.delete();next.writeSync(JSON.stringify({ms:12345}));
    const descriptor=Object.getOwnPropertyDescriptor(File.prototype,"writeSync"),original=File.prototype.writeSync;
    try{Object.defineProperty(File.prototype,"writeSync",{configurable:true,writable:true,value:function(this:File,data:any){if(/\/qa-storage\.json\.(next|pending)$/.test(this.uri)){original.call(this,'{"cut":');throw Error("QA injected partial native file write");}return original.call(this,data);}});check(writeJson("qa-storage.json",{ms:99999})===false,"Partial write must report failure");}
    finally{if(descriptor)Object.defineProperty(File.prototype,"writeSync",descriptor);else delete (File.prototype as any).writeSync;}
    const recovered:any=await readJson("qa-storage.json");check(recovered?.ms===12345,"Complete native recovery copy was lost");return recovered;
  }
  if(name==="backup"){
    await Player.pause();await wait(250);useReplay.getState().snapshot("QA backup","qa-phone");
    const files:any={};for(const file of ["settings.json","playlists.json","own-profile.json","replay.json","listens.json","listens-shared.json","album-edits.json"])files[file]=await readJson(file);
    const listens=useListens.getState();files["replay.json"]=JSON.parse(JSON.stringify(useReplay.getState()));files["listens.json"]=listens.listens;files["listens-shared.json"]={server:listens.server,sentCount:listens.sentCount,sentFloor:listens.sentFloor,readUpTo:listens.readUpTo,listens:listens.shared};
    const backup=makeBackup({read:n=>files[n]??null,picture:()=>null,folders:[],appVersion:"2.0.0",now:new Date()});json("qa-backup.json",backup);return{total:ownTotal().totalMs,files:Object.keys(backup.files)};
  }
  if(name==="restore"){
    const backup=JSON.parse(new File(Paths.document,"qa-backup.json").textSync());const folders=await restoreBackup(backup);json("qa-restored.json",{at:Date.now(),folders});return{restored:true,folders};
  }
  if(name==="profile"){await saveOwnProfile({name:args.name??"QA saved profile",color:"#7fb8ae"});return useProfiles.getState().own;}
  if(name==="restart"){await Player.restartApp();return{restarting:true};}
  if(name==="crash-restore"){
    await Player.pause();writeJson("qa-first.json",{old:"first"});writeJson("qa-second.json",{old:"second"});json("qa-crash-plan.json",{id:args.commandId,expected:["first","second"]});
    const original=File.prototype.rename;File.prototype.rename=function(this:File,name:string){const result=original.call(this,name);if(name==="qa-first.json")(Player as any).qaCrash();return result;};restoreJsonFiles({"qa-first.json":{new:"first"},"qa-second.json":{new:"second"}});throw Error("QA process did not stop at crash boundary");
  }
  if(name==="crash-result"){const first:any=await readJson("qa-first.json"),second:any=await readJson("qa-second.json");check(first.old==="first"&&second.old==="second","Interrupted native restore did not roll back");return{first,second};}
  throw Error("Unknown QA command: "+name);
}
export function startQaRunner(){
  if(started)return;check(Paths.document.uri.includes("/com.bytune.mobile.qa/"),"QA refused a non-test sandbox");started=true;
  setInterval(()=>{if(busy)return;const command=new File(Paths.document,"qa-command.json");if(!command.exists)return;let input:any;try{input=JSON.parse(command.textSync());const ack=new File(Paths.document,"qa-last-command.json");if(ack.exists&&JSON.parse(ack.textSync()).id===input.id)return;}catch{return;}busy=true;json("qa-last-command.json",{id:input.id});const began=Date.now();void action(input.action,{...input.args,commandId:input.id}).then(result=>json("qa-result.json",{id:input.id,action:input.action,pass:true,ms:Date.now()-began,result}),error=>json("qa-result.json",{id:input.id,action:input.action,pass:false,error:String(error?.stack??error)})).finally(()=>{busy=false;});},400);
}
