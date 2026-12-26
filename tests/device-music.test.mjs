// "Play on this speaker" and "Switch off" for a speaker that has this computer's music (src/lib/zones.ts,
// deviceSwitchOff.ts): neither may bring that music back to the computer, aloud.
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const lib = fileURLToPath(new URL("../src/lib/", import.meta.url));
const stub = (contents) => ({ contents, resolveDir: lib, loader: "ts" });
const stubs = {
  "lib/cast": `export const useCast = { getState: () => globalThis.__cast, subscribe: () => () => undefined };
    export const leaveCast = async (id) => { globalThis.__calls.push(["leaveCast", id]); };
    export const stopCasting = async (keep = true) => { globalThis.__calls.push(["stopCasting", keep]); };`,
  "lib/bridge": `export const requireBridge = () => globalThis.__bridge;`,
  "lib/deviceFirewall": `export const offerFirewall = () => undefined;`,
  "lib/librarySource": `export const playableVersions = (t) => [t];`,
  "stores/muted": `export const isMuted = () => false;`,
  "stores/player": `export const usePlayer = { getState: () => ({ playQueue: (list, at) => globalThis.__calls.push(["playQueue", list.map((t) => t.id), at]) }) };`,
  "stores/ui": `export const useUI = { getState: () => ({ toast() {}, toasts: [], dismissToast() {} }) };`,
  "stores/settings": `export const useSettings = { getState: () => ({ pairedTvs: [], deviceLinks: [] }), subscribe: () => () => undefined };`,
  "stores/deviceNames": `export const useDeviceNames = { getState: () => ({ names: {} }) };`,
};
const out = await build({
  stdin: { contents: `export { startZone, useZones, zoneStop } from "./zones"; export { switchDeviceOff } from "./deviceSwitchOff";`, resolveDir: lib, loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [
    {
      name: "stubs",
      setup(b) {
        for (const [name, contents] of Object.entries(stubs)) b.onLoad({ filter: new RegExp(`[\\\\/]src[\\\\/]${name.replace("/", "[\\\\/]")}\\.ts$`) }, () => stub(contents));
      },
    },
  ],
});
globalThis.window = globalThis;
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const den = { id: "upnp:den", name: "Den", kind: "upnp" };
const bath = { id: "upnp:bath", name: "Bath", kind: "upnp" };
const song = (id) => ({ id: `jf:${id}`, title: id, artist: "A", duration: 100, thumb: "" });
const calls = () => globalThis.__calls.filter(([name]) => name !== "castStart" && name !== "onCastStatus");

beforeEach(() => {
  globalThis.__calls = [];
  globalThis.__cast = { active: null, members: [], devices: [] };
  globalThis.__bridge = new Proxy(
    {},
    {
      get: (_, name) => async (...args) => {
        globalThis.__calls.push([name, ...args]);
        return name === "castStart" ? { session: args[1], device: den, members: [], state: "stopped", position: 0, duration: 0, volume: 0.3 } : name === "deviceSwitchOff" ? true : undefined;
      },
    }
  );
});

test("a song for the speaker that has all the music: it's that music, changed; nothing comes back to the computer", async () => {
  globalThis.__cast = { active: den, members: [{ id: den.id, name: "Den", volume: 0.3 }], devices: [den] };
  assert.equal(await m.startZone(den, [song("a"), song("b")], 1), null);
  assert.deepEqual(calls(), [["playQueue", ["jf:a", "jf:b"], 1]]);
  assert.equal(m.useZones.getState().zones.length, 0);
});

test("one of several with the music gets songs of its own: it leaves, the others play on", async (t) => {
  globalThis.__cast = { active: den, members: [{ id: den.id, name: "Den", volume: 0.3 }, { id: bath.id, name: "Bath", volume: 0.3 }], devices: [den, bath] };
  const id = await m.startZone(bath, [song("a")]);
  t.after(() => m.zoneStop(id));
  assert.ok(id);
  assert.deepEqual(calls()[0], ["leaveCast", bath.id]);
  assert.ok(!calls().some(([name]) => name === "stopCasting" || name === "playQueue"));
});

test("switched off by hand: its music pauses here instead of playing on from the computer", async () => {
  globalThis.__cast = { active: den, members: [{ id: den.id, name: "Den", volume: 0.3 }], devices: [den] };
  await m.switchDeviceOff(den);
  assert.ok(calls().some(([name, keep]) => name === "stopCasting" && keep === false));
  assert.ok(!calls().some(([name]) => name === "leaveCast"));
  globalThis.__calls = [];
  globalThis.__cast = { active: den, members: [{ id: den.id, name: "Den", volume: 0.3 }, { id: bath.id, name: "Bath", volume: 0.3 }], devices: [den, bath] };
  await m.switchDeviceOff(den);
  assert.ok(calls().some(([name, id]) => name === "leaveCast" && id === den.id), "the others play on");
});
