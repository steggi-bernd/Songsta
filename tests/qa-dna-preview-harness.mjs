import fs from "node:fs";
import vm from "node:vm";
import { build } from "esbuild";
import { root } from "./qa-replay-harness.mjs";

let compiled;
function store(initial) {
  let state = initial; const listeners = new Set();
  return {
    getState: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    set(patch) { const before = state; state = { ...state, ...patch }; for (const fn of [...listeners]) fn(state, before); },
    subscribers: () => listeners.size,
  };
}
export const settle = async () => { for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve)); };
export const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

async function bundle() {
  if (compiled) return compiled;
  const stubs = {
    "../components/primitives": "export const Artwork = () => null;",
    "../components/TrackGenreTags": "export const TrackGenreTags = () => null;",
    "../components/SongStrand": "export const DoubleStrand = () => null, Strand = () => null;",
    "../components/PassageIndex": "export const LibraryAudioAnalysis = () => null;",
    "../lib/autoPassages": "export const passageFinished = () => true;",
    "../lib/songDna": "export const familyOf = () => [];",
    "../lib/format": "export const fmtTime = String;",
    "../lib/i18n": "export const T = (text) => text;",
    "../stores/catalog": "export const useCatalog = () => new Map();",
    "../stores/player": "export const usePlayer = globalThis.__player;",
    "../stores/settings": "export const useSettings = globalThis.__settings;",
    "../stores/ui": "export const useUI = () => null;",
    "../stores/songDna": "export const DNA_COLORS = []; export const buildEchoMix = () => []; export const changeOver = (...args) => globalThis.__jumps.push(args); export const loadDna = () => {}; export const playEchoMix = () => {}; export const useSongDna = () => {};",
  };
  const result = await build({ stdin: { contents: `export { __Compare } from "./src/views/SongDnaView";`, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", write: false, jsx: "automatic", plugins: [{ name: "component-boundaries", setup(b) {
    b.onLoad({ filter: /[\\/]src[\\/]views[\\/]SongDnaView\.tsx$/ }, (args) => ({ contents: fs.readFileSync(args.path, "utf8") + "\nexport { Compare as __Compare };", loader: "tsx" }));
    b.onResolve({ filter: /^react$|^react\/jsx-runtime$|^lucide-react$/ }, (args) => ({ path: args.path, namespace: "qa" }));
    b.onResolve({ filter: /^\.\.\// }, (args) => args.importer.endsWith("SongDnaView.tsx") && stubs[args.path] ? { path: args.path, namespace: "qa" } : undefined);
    b.onLoad({ filter: /.*/, namespace: "qa" }, (args) => ({ contents: stubs[args.path] ?? (args.path === "react" ? `export const useState=(v)=>globalThis.__hooks.state(v), useRef=(v)=>globalThis.__hooks.ref(v), useEffect=(f,d)=>globalThis.__hooks.effect(f,d), useMemo=(f)=>f();` : args.path === "react/jsx-runtime" ? "export const Fragment='fragment', jsx=(type,props)=>({type,props}), jsxs=jsx;" : "export const ChevronDown='icon', ChevronRight='icon', Copy='icon', Music2='icon', Network='icon', Pause='icon', Play='icon', Repeat='icon', Sparkles='icon';") }));
  } }] });
  compiled = result.outputFiles[0].text; return compiled;
}

export async function dnaPreviewHarness(options = {}) {
  const elements = [], jumps = [], stateCalls = [], effects = [], hooks = [];
  let cursor = 0, dirty = false, disposed = false, closing = false, afterUnmountUpdates = 0;
  const pending = [];
  const player = store({ queue: [{ id: "local:main" }], index: 0, playing: true, volume: 0.2, muted: false, ...options.player });
  player.set({ setPlaying(playing) { stateCalls.push(playing); player.set({ playing }); } });
  const settings = store({ replayGainMode: "track", replayGainTarget: -18, audioSinkId: "", ...options.settings });
  const componentHooks = {
    state(initial) { const i = cursor++; if (!(i in hooks)) hooks[i] = typeof initial === "function" ? initial() : initial; return [hooks[i], (value) => { if (disposed && !closing) afterUnmountUpdates++; const next = typeof value === "function" ? value(hooks[i]) : value; if (!Object.is(next, hooks[i])) { hooks[i] = next; dirty = true; } }]; },
    ref(initial) { const i = cursor++; if (!(i in hooks)) hooks[i] = { current: initial }; return hooks[i]; },
    effect(fn, deps) { const i = cursor++; if (!effects[i] || deps.some((d, n) => !Object.is(d, effects[i].deps[n]))) pending.push(() => { effects[i]?.cleanup?.(); effects[i] = { deps, cleanup: fn() }; }); },
  };
  class Audio {
    constructor() { this.volume = 1; this.paused = true; this.currentTime = 0; this.src = ""; this.sinkId = ""; this.plays = []; this.sinks = []; elements.push(this); }
    async play() { this.plays.push({ volume: this.volume, src: this.src, sinkId: this.sinkId }); if (options.play) await options.play(this); this.paused = false; }
    pause() { this.paused = true; }
    removeAttribute(name) { if (name === "src") this.src = ""; }
    load() {}
    async setSinkId(id) { this.sinks.push(id); if (options.sink) await options.sink(id); this.sinkId = id; }
  }
  const module = { exports: {} };
  const context = { module, exports: module.exports, console, Audio, __hooks: componentHooks, __player: player, __settings: settings, __jumps: jumps, window: { setTimeout, clearTimeout, bytune: { localTrackUrl: (id) => options.url ? options.url(id) : Promise.resolve(`fake:${id}`) } } };
  vm.runInNewContext(await bundle(), context, { filename: "qa-dna-preview.cjs" });
  let props = { song: { id: "local:a", title: "A", artist: "Band", duration: 200, thumb: "" }, other: { id: "local:b", title: "B", artist: "Band", duration: 200, thumb: "" }, passage: { a: 10, b: 30, length: 5 }, ...options.props };
  let tree;
  function render(next) {
    if (next) props = { ...props, ...next };
    for (let loops = 0; loops < 10; loops++) { dirty = false; cursor = 0; tree = module.exports.__Compare(props); for (const effect of pending.splice(0)) effect(); if (!dirty) return tree; }
    throw new Error("component did not settle");
  }
  const buttons = () => tree.props.children.flatMap((child) => child?.props?.role === "group" ? child.props.children : child?.type === "button" ? [child] : []);
  render();
  return {
    elements, player, settings, jumps, stateCalls, render,
    async click(label) { render(); const index = label === "A" ? 0 : label === "B" ? 1 : label === "Loop" ? 2 : 3; buttons()[index].props.onClick(); await settle(); render(); },
    press(label) { render(); buttons()[label === "A" ? 0 : 1].props.onClick(); },
    close() { if (disposed) return; closing = true; for (const effect of effects) effect?.cleanup?.(); closing = false; disposed = true; },
    afterUnmountUpdates: () => afterUnmountUpdates,
    error: () => tree.props.children.at(-1).props.children,
  };
}
