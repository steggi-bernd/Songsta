/** A physically separate, short Android build tree. Never build/install over the production package. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { androidSdk } from "./qa-local.mjs";
const source=process.cwd(),root="C:\\sqt",mobile=path.join(root,"m"),marker=path.join(root,".songsta-qa-workspace.json"),out=path.join(source,".test-build/qa-android");
const appId="com.bytune.mobile.qa";assert.equal(path.resolve(root),"C:\\sqt");assert.notEqual(appId,"com.bytune.mobile");
const sourceHashes={};function remember(dir){for(const item of fs.readdirSync(path.join(source,dir),{withFileTypes:true})){if(["node_modules",".expo","build",".cxx",".gradle"].includes(item.name)||(dir==='mobile'&&['android','ios'].includes(item.name)))continue;const file=path.join(dir,item.name);if(item.isDirectory())remember(file);else if(/\.(ts|tsx|js|json|kt|java|cpp|xml|gradle|properties)$/.test(file))sourceHashes[file.replaceAll("\\","/")]=createHash("sha256").update(fs.readFileSync(path.join(source,file))).digest("hex");}}
for(const dir of ["mobile","src","electron"])remember(dir);
fs.mkdirSync(out,{recursive:true});
if(fs.existsSync(root)&&!fs.existsSync(marker))throw Error("The short QA build directory already exists and is not ours");
if(fs.existsSync(marker))assert.equal(JSON.parse(fs.readFileSync(marker,"utf8")).source,source);
else{fs.mkdirSync(root);fs.writeFileSync(marker,JSON.stringify({source,appId,purpose:"isolated Songsta Android QA"}));}
console.log("Copying current app/shared source into the isolated build tree");
fs.mkdirSync(mobile,{recursive:true});
for(const name of fs.readdirSync(path.join(source,"mobile"))){if(["node_modules","android","ios",".expo"].includes(name))continue;fs.cpSync(path.join(source,"mobile",name),path.join(mobile,name),{recursive:true});}
for(const name of ["src","electron"])fs.cpSync(path.join(source,name),path.join(root,name),{recursive:true});
if(!fs.existsSync(path.join(mobile,"node_modules/expo/package.json"))){
  console.log("Copying installed native build dependencies to the short path");let files=0;
  fs.cpSync(path.join(source,"mobile/node_modules"),path.join(mobile,"node_modules"),{recursive:true,dereference:true,filter(file){const relative=path.relative(path.join(source,"mobile/node_modules"),file).replaceAll("\\","/");if(/(^|\/)android\/(build|\.cxx)(\/|$)|(^|\/)\.gradle(\/|$)/.test(relative))return false;if(++files%10000===0)console.log(`Dependency entries: ${files}`);return true;}});
}
const config=JSON.parse(fs.readFileSync(path.join(mobile,"app.json"),"utf8"));config.expo.name="Songsta Test";config.expo.slug="songsta-qa";config.expo.scheme="songsta-qa";config.expo.android.package=appId;config.expo.android.allowBackup=false;
config.expo.plugins.push("./plugins/with-qa-isolation");fs.writeFileSync(path.join(mobile,"app.json"),JSON.stringify(config,null,2));
fs.writeFileSync(path.join(mobile,"plugins/with-qa-isolation.js"),`const{withAndroidManifest}=require('expo/config-plugins');module.exports=c=>withAndroidManifest(c,x=>{const a=x.modResults.manifest.application[0];a.$['android:debuggable']='true';a.$['android:allowBackup']='false';a.$['tools:ignore']='HardcodedDebugMode';a.receiver=(a.receiver||[]).filter(r=>r.$['android:name']!=='expo.modules.media3player.QaControlReceiver');a.receiver.push({$:{'android:name':'expo.modules.media3player.QaControlReceiver','android:exported':'true','android:permission':'android.permission.DUMP'}});return x});`);
fs.mkdirSync(path.join(mobile,"qa"),{recursive:true});
fs.writeFileSync(path.join(mobile,"qa/seed.ts"),`import {File,Paths} from 'expo-file-system';export function prepareQaFiles(){const root=Paths.document.uri;if(!root.includes('/com.bytune.mobile.qa/'))throw Error('QA refused a non-test data directory');const marker=new File(Paths.document,'qa-install.json');if(marker.exists)return;const data:any={'settings.json':{setupDone:true,lastVersion:'2.0.0',language:'en',checkNewVersion:false,autoUpdate:false,netOwnOnly:true,discordPresence:false,soundAnalysis:false,recordListening:true,shareListens:false},'local-music.json':{folders:[],files:[],withoutServer:true},'own-profile.json':{name:'Songsta QA',color:'#9d8fd6',updatedAt:Date.now()}};for(const[name,value]of Object.entries(data))new File(Paths.document,name).writeSync(JSON.stringify(value));marker.writeSync(JSON.stringify({app:'com.bytune.mobile.qa',createdAt:Date.now(),synthetic:true}));}`);
const index=path.join(mobile,"index.ts");let entry=fs.readFileSync(index,"utf8");entry=entry.replace("setApp(() => require('./App').default);","setApp(() => require('./App').default);\n      require('./qa/runner').startQaRunner();");fs.writeFileSync(index,"import {prepareQaFiles} from './qa/seed';prepareQaFiles();\n"+entry);
const native=path.join(mobile,"modules/media3-player/android/src/main/java/expo/modules/media3player/Media3PlayerModule.kt");let nativeCode=fs.readFileSync(native,"utf8");assert.ok(nativeCode.includes('Name("Media3Player")'));nativeCode=nativeCode.replace('Name("Media3Player")','Name("Media3Player")\n    Function("qaCrash") { check(context.packageName == "com.bytune.mobile.qa"); android.os.Process.killProcess(android.os.Process.myPid()) }');nativeCode=nativeCode.replace('"isPlaying" to player.isPlaying,','"qaVolume" to player.volume.toDouble(),\n    "qaAudioUsage" to player.audioAttributes.usage,\n    "isPlaying" to player.isPlaying,');fs.writeFileSync(native,nativeCode);
const env={...process.env,JAVA_HOME:"C:\\Program Files\\Android\\Android Studio\\jbr",ANDROID_HOME:androidSdk,ANDROID_SDK_ROOT:androidSdk,EXPO_OFFLINE:"1",CI:"1"};
const pathKey=Object.keys(env).find(key=>key.toLowerCase()==="path")??"Path",oldPath=env[pathKey]??"";
for(const key of Object.keys(env))if(key.toLowerCase()==="path")delete env[key];
env[pathKey]=[path.join(env.JAVA_HOME,"bin"),path.dirname(process.execPath),oldPath].join(path.delimiter);
async function run(exe,args,cwd){const child=spawn(exe,args,{cwd,env,windowsHide:true,stdio:"inherit"});const code=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("exit",resolve)});assert.equal(code,0,exe+" failed");}
console.log("Generating native Android project with QA application ID");
await run(process.execPath,[path.join(mobile,"node_modules/expo/bin/cli"),"prebuild","--platform","android","--no-install"],mobile);
const gradle=path.join(mobile,"android/app/build.gradle");assert.equal(fs.readFileSync(gradle,"utf8").match(/applicationId\s+['"]([^'"]+)['"]/)?.[1],appId);
const staleReceiver=path.join(mobile,"android/app/src/main/java/com/bytune/mobile/qa/QaControlReceiver.kt");if(fs.existsSync(staleReceiver))fs.unlinkSync(staleReceiver);
const receiver=path.join(mobile,"modules/media3-player/android/src/main/java/expo/modules/media3player/QaControlReceiver.kt");fs.mkdirSync(path.dirname(receiver),{recursive:true});
fs.writeFileSync(receiver,`package expo.modules.media3player
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.ComponentName
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File
@androidx.media3.common.util.UnstableApi
class QaControlReceiver: BroadcastReceiver() {
 override fun onReceive(receiverContext: Context, intent: Intent) {
  val context=receiverContext.applicationContext
  check(context.packageName == "com.bytune.mobile.qa")
  val pending=goAsync()
  val request=intent.getStringExtra("request")
  fun failed(e:Exception) { File(context.filesDir,"qa-native-result.json").writeText(JSONObject().put("package",context.packageName).put("request",request).put("error",e.toString()).toString()) }
  try {
  val future=MediaController.Builder(context,SessionToken(context,ComponentName(context,"expo.modules.media3player.PlaybackService"))).buildAsync()
  future.addListener({
   try {
    val player=future.get()
    when(intent.getStringExtra("op")) { "pause"->player.pause(); "play"->player.play(); "seek"->player.seekTo(intent.getLongExtra("ms",0).coerceAtLeast(0)); }
    val result=JSONObject().put("package",context.packageName).put("request",request).put("isPlaying",player.isPlaying).put("positionMs",player.currentPosition).put("count",player.mediaItemCount).put("volume",player.volume).put("at",System.currentTimeMillis())
    File(context.filesDir,"qa-native-result.json").writeText(result.toString())
   } catch(e:Exception) { failed(e) }
   finally { MediaController.releaseFuture(future);pending.finish() }
  },ContextCompat.getMainExecutor(context))
  } catch(e:Exception) { failed(e);pending.finish() }
 }
}`);
const activity=path.join(mobile,"android/app/src/main/java/com/bytune/mobile/qa/MainActivity.kt");
let activityCode=fs.readFileSync(activity,"utf8");
activityCode=activityCode.replace("super.onCreate(null)","super.onCreate(null)\n    window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)");
fs.writeFileSync(activity,activityCode);
fs.writeFileSync(path.join(mobile,"android/local.properties"),`sdk.dir=${androidSdk.replaceAll("\\","/")}\n`);
console.log("Building isolated ARM64 release (debuggable manifest, bundled production JS)");
await run(process.env.ComSpec??"cmd.exe",["/d","/s","/c","gradlew.bat assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon --max-workers=2 --console=plain"],path.join(mobile,"android"));
const changed=Object.keys(sourceHashes).filter(file=>createHash("sha256").update(fs.readFileSync(path.join(source,file))).digest("hex")!==sourceHashes[file]);
const bundleSources=JSON.parse(fs.readFileSync(path.join(mobile,'android/app/build/generated/sourcemaps/react/release/index.android.bundle.map'),'utf8')).sources;
const usedChange=file=>file.startsWith('mobile/')||bundleSources.includes('/'+file);
assert.deepEqual(changed.filter(usedChange),[],"Android input sources changed during QA build");
const apk=path.join(mobile,"android/app/build/outputs/apk/release/app-release.apk"),copy=path.join(out,"Songsta-QA.apk");fs.copyFileSync(apk,copy);fs.writeFileSync(path.join(out,"build.json"),JSON.stringify({appId,apk:copy,buildRoot:root,sha256:createHash("sha256").update(fs.readFileSync(apk)).digest("hex"),builtAt:new Date().toISOString(),sourceHashes,bundleSources,unusedDesktopChanges:changed.filter(file=>!usedChange(file))},null,2));console.log(JSON.stringify({appId,apk:copy,sourceCount:Object.keys(sourceHashes).length}));
