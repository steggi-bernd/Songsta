/** Measured Replay totals, owned by the device that measured them. Snapshots replace, never add to,
 * that device's previous snapshot or the estimates imported through the play journal. */
import type { MonthBucket, NameEntry, TrackEntry } from "../../electron/stats";
import type { Track } from "../types";

export interface ReplaySnapshot {
  at: number;
  name: string;
  buckets: MonthBucket[];
  epoch?: number;
  previous?: Record<string, MonthBucket[]>;
  previousAt?: Record<string, number>;
  /** Older publications remain removed even if they arrive after a new epoch. */
  removedBefore?: number;
  removed?: boolean;
}
export interface ReplayDoc { devices: Record<string, ReplaySnapshot> }
export const emptyReplay = (): ReplayDoc => ({ devices: {} });
export const cloneBuckets = (b: readonly MonthBucket[]): MonthBucket[] => JSON.parse(JSON.stringify(b));
export const replayMonth = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
export const emptyBucket = (month: string): MonthBucket => ({ month, tracks: {}, artists: {}, albums: {}, hours: Array(24).fill(0), days: {}, plays: 0 });
export const bucketPlays = (b: MonthBucket): number => b.plays ?? Object.values(b.tracks).reduce((sum, t) => sum + t.plays, 0);

/** Split measured elapsed time at local clock-hour boundaries, including repeated DST hours. */
export function listeningSpans(ms: number, end: number): { ms: number; at: number }[] {
  if (!Number.isFinite(ms) || ms <= 0 || ms > 7 * 86_400_000 || !Number.isFinite(end) || !Number.isFinite(new Date(end - ms).getTime())) return [];
  const spans: { ms: number; at: number }[] = [];
  for (let cursor = end - ms; cursor < end;) {
    const date = new Date(cursor);
    const next = cursor + (60 - date.getMinutes()) * 60_000 - date.getSeconds() * 1000 - date.getMilliseconds() - (cursor - Math.trunc(cursor));
    const until = Math.min(end, next);
    spans.push({ ms: until - cursor, at: until === next ? until - 1 : until });
    cursor = until;
  }
  return spans;
}
const put = <T>(record: Record<string, T>, key: string, value: T): T => {
  Object.defineProperty(record, key, { value, enumerable: true, writable: true, configurable: true });
  return value;
};
const entry = <T>(record: Record<string, T>, key: string, make: () => T): T => Object.hasOwn(record, key) ? record[key] : put(record, key, make());

/** Time is independent of play credit: short listens count time too; seeking earns none. */
export function addReplaySpan(buckets: MonthBucket[], track: Pick<Track, "id" | "title" | "artist" | "album" | "thumb">, ms: number, plays: number, at: number): void {
  if (!Number.isFinite(ms) || ms < 0 || ms > Number.MAX_SAFE_INTEGER || !Number.isSafeInteger(plays) || plays < 0 || !Number.isFinite(at) || !track.id) return;
  const date = new Date(at);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() < 0 || date.getFullYear() > 9999) return;
  const month = replayMonth(date);
  let b = buckets.find((v) => v.month === month);
  if (!b) { b = emptyBucket(month); buckets.push(b); }
  const beforePlays = bucketPlays(b);
  const t = entry(b.tracks, track.id, () => ({ title: track.title, artist: track.artist, thumb: track.thumb || "", ms: 0, plays: 0, lastAt: 0 }));
  t.ms += ms; t.plays += plays; t.lastAt = Math.max(t.lastAt, at);
  if (track.thumb) t.thumb = track.thumb;
  const artist = track.artist || "Unknown artist";
  const key = artist.toLowerCase();
  const a = entry(b.artists, key, () => ({ name: artist, ms: 0, plays: 0 }));
  a.ms += ms; a.plays += plays;
  if (track.album) {
    const al = entry(b.albums, `${track.album.toLowerCase()}|${key}`, () => ({ name: track.album!, artist: track.artist, ms: 0, plays: 0, thumb: "" }));
    al.ms += ms; al.plays += plays;
    if (track.thumb) al.thumb = track.thumb;
  }
  b.hours[date.getHours()] += ms;
  const day = `${month}-${String(date.getDate()).padStart(2, "0")}`;
  b.days[day] = (b.days[day] ?? 0) + ms;
  b.plays = beforePlays + plays;
}

/** Combine independent devices, or remove a known contribution without changing the saved originals. */
export function combineBuckets(base: readonly MonthBucket[], other: readonly MonthBucket[], sign = 1): MonthBucket[] {
  const out = cloneBuckets(base);
  for (const source of other) {
    let b = out.find((v) => v.month === source.month);
    if (!b) { if (sign < 0) continue; b = emptyBucket(source.month); out.push(b); }
    const plays = Math.max(0, bucketPlays(b) + sign * bucketPlays(source));
    for (const field of ["tracks", "artists", "albums"] as const) {
      const target = b[field] as Record<string, TrackEntry | NameEntry>;
      for (const [id, entry] of Object.entries(source[field])) {
        if (!Object.hasOwn(target, id)) { if (sign < 0) continue; put(target, id, { ...entry, ms: 0, plays: 0 }); }
        const row = target[id];
        row.ms = Math.max(0, row.ms + sign * entry.ms);
        row.plays = Math.max(0, row.plays + sign * entry.plays);
        if (!row.thumb && sign > 0) row.thumb = entry.thumb;
        if ("lastAt" in row && "lastAt" in entry && sign > 0) row.lastAt = Math.max(row.lastAt, entry.lastAt);
        if (!row.ms && !row.plays) delete target[id];
      }
    }
    b.hours = b.hours.map((ms, h) => Math.max(0, ms + sign * source.hours[h]));
    b.estimatedMs = Math.max(0, (b.estimatedMs ?? 0) + sign * (source.estimatedMs ?? 0));
    b.plays = plays;
    for (const [day, ms] of Object.entries(source.days)) {
      b.days[day] = Math.max(0, (b.days[day] ?? 0) + sign * ms);
      if (!b.days[day]) delete b.days[day];
    }
  }
  return out.sort((a, b) => a.month.localeCompare(b.month));
}

const object = (v: unknown): Record<string, any> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, any> : {};
const safe = (key: string): boolean => !!key && !["__proto__", "constructor", "prototype"].includes(key);
const num = (v: unknown): number => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
/** Local stores need the same shape checks, while retaining artwork only this device can read. */
export function readReplayBuckets(raw: unknown, local = false): MonthBucket[] {
  const buckets: MonthBucket[] = [];
  for (const r of (Array.isArray(raw) ? raw : []).slice(-37)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(r?.month)) continue;
    const b = emptyBucket(r.month);
    for (const field of ["tracks", "artists", "albums"] as const) {
      const target = b[field] as Record<string, any>;
      for (const [key, e] of Object.entries(object(r[field])).slice(0, 20_000)) {
        if (!key || typeof e !== "object" || !e) continue;
        const label = field === "tracks" ? e.title : e.name;
        if (typeof label !== "string") continue;
        put(target, key, { [field === "tracks" ? "title" : "name"]: local ? label : label.slice(0, 300), artist: typeof e.artist === "string" ? local ? e.artist : e.artist.slice(0, 300) : "", thumb: typeof e.thumb === "string" ? local ? e.thumb : /^https?:\/\//i.test(e.thumb) ? e.thumb.slice(0, 1000) : "" : "", ms: num(e.ms), plays: num(e.plays), ...(field === "tracks" ? { lastAt: num(e.lastAt) } : {}) });
      }
    }
    if (Array.isArray(r.hours) && r.hours.length === 24) b.hours = r.hours.map(num);
    b.plays = typeof r.plays === "number" ? num(r.plays) : Object.values(b.tracks).reduce((sum, t) => sum + t.plays, 0);
    b.estimatedMs = num(r.estimatedMs);
    for (const [day, ms] of Object.entries(object(r.days))) if (day.startsWith(`${b.month}-`) && /^\d{4}-\d{2}-\d{2}$/.test(day)) b.days[day] = num(ms);
    buckets.push(b);
  }
  return buckets;
}
/** Local scheme addresses cannot travel to another device. Its own library supplies those pictures. */
export function readReplayDoc(raw: unknown, readPrevious = true): ReplayDoc {
  const devices: ReplayDoc["devices"] = {};
  for (const [id, s] of Object.entries(object(object(raw).devices)).slice(0, 100)) {
    if (!safe(id) || !num(s?.at) || !Array.isArray(s?.buckets)) continue;
    const buckets = readReplayBuckets(s.buckets);
    const previous: Record<string, MonthBucket[]> = {};
    const previousAt: Record<string, number> = {};
    if (readPrevious) for (const [epoch, prior] of Object.entries(object(s.previous)).slice(0, 100)) {
      if (!/^\d+$/.test(epoch) || !Array.isArray(prior)) continue;
      previous[epoch] = readReplayDoc({ devices: { prior: { at: 1, buckets: prior } } }, false).devices.prior.buckets;
      previousAt[epoch] = Math.min(num(s.at), num(object(s.previousAt)[epoch]));
    }
    devices[id] = { at: num(s.at), name: typeof s.name === "string" ? s.name.slice(0, 80) : "", buckets,
      ...(num(s.epoch) ? { epoch: num(s.epoch) } : {}), ...(s.removed === true ? { removed: true } : {}), ...(Object.keys(previous).length ? { previous } : {}),
      ...(Object.keys(previousAt).length ? { previousAt } : {}), ...(num(s.removedBefore) ? { removedBefore: num(s.removedBefore) } : {}),
    };
  }
  return { devices };
}

export function mergeReplayDocs(a: ReplayDoc, b: ReplayDoc): ReplayDoc {
  const devices = { ...a.devices };
  for (const [id, snapshot] of Object.entries(b.devices)) {
    const old = devices[id];
    if (!old) { devices[id] = snapshot; continue; }
    const winner = snapshot.at > old.at || (snapshot.at === old.at && stable(snapshot) > stable(old)) ? snapshot : old;
    const removedBefore = Math.max(old.removedBefore ?? 0, snapshot.removedBefore ?? 0, old.removed ? old.at : 0, snapshot.removed ? snapshot.at : 0);
    const epochs = new Map<string, { at: number; buckets: MonthBucket[] }>();
    for (const source of [old, snapshot]) {
      const candidates = Object.entries(source.previous ?? {}).map(([epoch, buckets]) => ({ epoch, at: source.previousAt?.[epoch] ?? 0, buckets }));
      if (!source.removed) candidates.push({ epoch: String(source.epoch ?? 0), at: source.at, buckets: source.buckets });
      for (const candidate of candidates) {
        if (removedBefore && candidate.at <= removedBefore) continue;
        const kept = epochs.get(candidate.epoch);
        if (!kept || candidate.at > kept.at || (candidate.at === kept.at && stable(candidate.buckets) > stable(kept.buckets))) epochs.set(candidate.epoch, candidate);
      }
    }
    const previous: Record<string, MonthBucket[]> = {}, previousAt: Record<string, number> = {};
    for (const [epoch, segment] of [...epochs].sort(([x], [y]) => x.localeCompare(y))) if (epoch !== String(winner.epoch ?? 0)) { previous[epoch] = segment.buckets; previousAt[epoch] = segment.at; }
    const { previous: _previous, previousAt: _times, removedBefore: _floor, ...current } = winner;
    devices[id] = { ...current, ...(Object.keys(previous).length ? { previous, previousAt } : {}), ...(removedBefore ? { removedBefore } : {}) };
  }
  return { devices };
}

/** Deterministic tie-breaking is independent of JSON object insertion order. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

export function snapshotBuckets(s: ReplaySnapshot): MonthBucket[] {
  let buckets = cloneBuckets(s.buckets);
  for (const prior of Object.values(s.previous ?? {})) buckets = combineBuckets(buckets, prior);
  return buckets;
}

/** Removing shared plays promises that devices which already received them keep their copy. */
export function retainReplay(next: ReplayDoc, before: ReplayDoc, archives: Record<string, MonthBucket[]> = {}) {
  const kept = { ...archives };
  const remote = mergeReplayDocs(before, next);
  for (const [id, old] of Object.entries(before.devices)) {
    const fresh = remote.devices[id];
    if (!fresh) { remote.devices[id] = old; continue; }
    if ((fresh.epoch ?? 0) !== (old.epoch ?? 0) && !old.removed && !Object.hasOwn(fresh.previous ?? {}, String(old.epoch ?? 0))) kept[id] = combineBuckets(kept[id] ?? [], snapshotBuckets(old));
  }
  return { remote, archives: kept };
}

export function retainedReplay(doc: ReplayDoc, archives: Record<string, MonthBucket[]> = {}): ReplayDoc {
  const devices = { ...doc.devices };
  for (const [id, s] of Object.entries(devices)) devices[id] = { ...s, previous: undefined, buckets: combineBuckets(archives[id] ?? [], snapshotBuckets(s)) };
  return { devices };
}

/** Snapshot replaces every journal estimate from that device, including zero/short listens. */
export function bucketsWithSnapshots(own: readonly MonthBucket[], journal: readonly { device?: string; at: number; id: string; title: string; artist: string; album?: string; thumb?: string; ms: number }[], doc: ReplayDoc): MonthBucket[] {
  let buckets = cloneBuckets(own);
  for (const snapshot of Object.values(doc.devices)) buckets = combineBuckets(buckets, snapshotBuckets(snapshot));
  for (const l of journal) if (l.device && !Object.hasOwn(doc.devices, l.device)) {
    addReplaySpan(buckets, { ...l, thumb: l.thumb || "" }, l.ms, 1, l.at);
    const b = buckets.find((v) => v.month === replayMonth(new Date(l.at)));
    if (b) b.estimatedMs = (b.estimatedMs ?? 0) + l.ms;
  }
  return buckets;
}
