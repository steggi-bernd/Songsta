/**
 * The mixes this computer makes (lib/mixes.ts), for Home Assistant on the sync service (sync-server/ha.mjs): a
 * voice or an automation asks for "the Morning mix" by name, and the Pi plays it with no app open. They go to the
 * service's "mixes" document when it has Home Assistant, only when they changed, at most every ten minutes.
 */
import type { Mix } from "./mixes";
import { useHomeSync } from "./homeSync";
import { toWireTrack } from "./playlistSync";

const EVERY_MS = 10 * 60_000;
/** Not connected yet at the start: looked at again in a while. */
const AGAIN_MS = 60_000;
const FIRST_MS = 15_000;

let offered: Mix[] | null = null;
let offeredScope: Promise<string | null> = Promise.resolve(null);
let sentKey = "";
let sentAt = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;

async function scope(): Promise<string | null> {
  try {
    const info = await window.bytune?.homeSyncInfo();
    return info?.ready ? JSON.stringify([info.serverKey, info.deviceId, info.address]) : null;
  } catch { return null; }
}

function soon(ms: number): void {
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(() => void send(), ms);
}

/** The mixes as the library showed them last ("Choose music" for a room, views/HomeAssistantView.tsx). */
export const offeredMixes = (): Mix[] => offered ?? [];

/** The mixes as the library shows them now: they go out in a while, if the service wants them. */
export function offerMixes(mixes: Mix[]): void {
  offered = mixes;
  offeredScope = scope();
  if (timer === null) soon(Math.max(FIRST_MS, sentAt + EVERY_MS - Date.now()));
}

async function send(): Promise<void> {
  timer = null;
  if (sending) return soon(AGAIN_MS);
  const mixes = offered;
  if (!mixes) return;
  const identity = offeredScope;
  const { status, service } = useHomeSync.getState();
  if (status !== "connected" || !service) return soon(AGAIN_MS);
  // A service without Home Assistant has no use for them.
  if (!service.features?.includes("ha") || !service.docs?.includes("mixes")) return;
  sending = true;
  try {
    const owner = await identity;
    if (!owner) { soon(AGAIN_MS); return; }
    if (owner !== await scope() || offered !== mixes || identity !== offeredScope) return;
    const rows = mixes.map((m) => ({ id: m.id, title: m.title, subtitle: m.subtitle, tracks: m.tracks.map(toWireTrack) }));
    const key = JSON.stringify([owner, rows]);
    if (key === sentKey) return;
    sentAt = Date.now();
    const doc = { at: Date.now(), mixes: rows };
    const res = await window.bytune?.homeSyncRequest("PUT", "/v1/docs/mixes", { doc }, 20_000);
    if (res?.status === 200) sentKey = key;
    else soon(AGAIN_MS);
  } catch {
    soon(AGAIN_MS);
  } finally { sending = false; }
}
