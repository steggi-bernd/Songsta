import vm from "node:vm";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { root } from "./qa-replay-harness.mjs";

const require = createRequire(import.meta.url);
let compiled;
async function bundle() {
  if (compiled) return compiled;
  const stubs = {
    "stores/connection": `export const useConnection={getState:()=>({reach:"online",metered:false}),subscribe(){}};`,
    "stores/devices": `export const useDevices={getState:()=>({others:[]}),setState(){}};export const isAround=()=>true;`,
    "stores/localMusic": `export const fileOfSong=()=>null;`,
    "stores/downloads": `export const useDownloads={getState:()=>({kept:{},covers:{}}),subscribe(){}};export const downloadsLine=()=>"";`,
    "stores/heard": `export const heardCopy = () => null; export const heardMark = () => "m";`,
    "stores/library": `export const useLibrary={getState:()=>({muted:new Set(),byId:new Map(),loaded:true,data:{tracks:[],counts:{}},notePlayed(...args){globalThis.__credits.push(args)}}),subscribe(){}};`,
    "stores/playlists": `export const findSong=(t)=>({thumb:"",...t});`,
    "stores/session": `export const useSession={getState:()=>({session:null})};export const here=(u)=>u;`,
    "stores/settings": `export const useSettings={getState:()=>({autoplay:false,dontRepeat:false,skipEndsRepeatOne:true,...globalThis.__config}),subscribe(){}};`,
    "stores/popups": `export const toast=()=>{};`,
    homeLink: `export const songFromComputer=()=>null, handOutToComputer=async()=>null, toHandOut=()=>false, handedOutAddress=()=>null;`,
    storage: `export const readJson=async()=>null,writeJson=()=>{},removeJson=()=>{};`,
    jellyfin: `export const streamUrl=()=>"http://test/song";`,
    addresses: `export const withoutServer=(s)=>s;`,
    quality: `export const withHeard = (wanted) => wanted; export const ORIGINAL={kind:"original"},chooseStream=()=>ORIGINAL,levelGain=()=>0,sameChoice=()=>true,stepDown=()=>null;`,
  };
  const result = await build({ stdin: { contents: `export {usePlayer,watchPlayer} from "./mobile/src/stores/player";export {useReplay,flushReplay} from "./mobile/src/stores/replay";`, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", write: false, plugins: [{ name: "phone-runtime", setup(b) {
    b.onResolve({ filter: /^react-native$|media3-player$/ }, (args) => ({ path: args.path === "react-native" ? "platform" : "native", namespace: "qa" }));
    b.onLoad({ filter: /.*/, namespace: "qa" }, (args) => ({ contents: args.path === "platform" ? `export const Platform={constants:{Model:"QA"}};` : `export default new Proxy({}, {get:(_,name)=>name==="addListener"?(event,fn)=>{globalThis.__listeners[event]=fn}:name==="getMediaVolume"?async()=>50:async(...args)=>{globalThis.__native.push([name,...args]);}});` }));
    for (const [name, contents] of Object.entries(stubs)) b.onLoad({ filter: new RegExp(`[\\\\/]mobile[\\\\/]src[\\\\/]${name.replaceAll("/", "[\\\\/]")}\\.ts$`) }, () => ({ contents, loader: "ts", resolveDir: root + "mobile/src/stores" }));
  } }] });
  compiled = result.outputFiles[0].text; return compiled;
}
export async function phoneReplayHarness(config = {}) {
  const ctx = { module: { exports: {} }, require, console, Buffer, process, performance, URL, AbortController, setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {}, __native: [], __listeners: {}, __credits: [], __config: { speed: 1, recordListening: true, ...config } };
  ctx.exports = ctx.module.exports;
  vm.runInNewContext(await bundle(), ctx, { filename: "qa-phone-player.cjs" });
  const api = ctx.module.exports;
  await api.useReplay.getState().load(); api.watchPlayer();
  const player = () => api.usePlayer.getState();
  const say = (positionMs, more = {}) => ctx.__listeners.onState({ index: player().index, isPlaying: true, playWhenReady: true, isBuffering: false, isEnded: false, positionMs, durationMs: 60_000, repeat: "off", audio: "", count: player().queue.length, ...more });
  return {
    ...api, player, say, credits: ctx.__credits,
    start(track) { player().playTracks([track], 0, "QA"); say(0); },
    setConfig(patch) { Object.assign(ctx.__config, patch); },
    totals() { const b = api.useReplay.getState().snapshot("QA")?.buckets ?? []; return { ms: b.reduce((sum, b) => sum + Object.values(b.days).reduce((a, v) => a + v, 0), 0), plays: b.reduce((sum, b) => sum + Object.values(b.tracks).reduce((a, t) => a + t.plays, 0), 0), buckets: b }; },
    close() { player().stop(); api.useReplay.getState().clear(); },
  };
}
