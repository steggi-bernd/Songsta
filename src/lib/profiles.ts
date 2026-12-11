/**
 * Profiles (2026-11-28, docs/GERAETEPROFILE-KONZEPT.md; the user picked the mockups' series D): a profile
 * is one person with their music, their liked songs, playlists, history and Replay. A device belongs to
 * one; people who share a home see each other, look at each other's lists, play from them and copy them,
 * and change only their own. The sync service keeps each profile's documents apart and says who's at home
 * (sync-server/server.mjs, GET /v1/home); on a computer's own service the people it paired are its home.
 *
 * Here: what a profile and a home look like to the apps, read safely; a name's initial and a colour of its
 * own; how a person's devices are said ("Listening on Leas Pixel"); what a pairing shows before a device
 * chooses; and the mixes two people make together. Pure, one copy for the desktop and the phone.
 */
import { T } from "./i18n";
import { recordDeletionChanges, type DeletionChange } from "./deletion-sync";
import type { PlaylistDoc, WirePlaylist, WireTrack } from "./playlistSync";

/**
 * A profile's colours, light enough for black text on them, and calmer than the first ones (the user,
 * 2026-12-04: the pink stood out): the same families plus a slate. A new profile starts in lavender.
 */
export const PROFILE_COLORS = ["#9d8fd6", "#7fb8ae", "#cfae72", "#cf8f8f", "#86a3d1", "#93b884", "#b597cf", "#8e939c"] as const;
export const DEFAULT_PROFILE_COLOR: string = PROFILE_COLORS[0];
/** The louder colours of 2.0.0, each to its calmer twin: a profile that had one looks calm too. */
const LOUDER: Readonly<Record<string, string>> = {
  "#a78bfa": "#9d8fd6",
  "#2dd4bf": "#7fb8ae",
  "#fbbf24": "#cfae72",
  "#fb7185": "#cf8f8f",
  "#60a5fa": "#86a3d1",
  "#4ade80": "#93b884",
  "#f472b6": "#b597cf",
};
export const calmer = (color: string): string => LOUDER[color.toLowerCase()] ?? color.toLowerCase();

export interface ProfileDoc {
  name: string;
  /** one of PROFILE_COLORS, or another "#rrggbb" */
  color: string;
  /** a round picture of its own (the user's pick A, 2026-12-04): a small JPEG that travels with the profile */
  picture?: string;
  updatedAt?: number;
}

export const MAX_PROFILE_NAME = 40;
/** A picture is 256 px square as a JPEG: well under this. */
export const MAX_PICTURE_CHARS = 90_000;
export const PICTURE_SIZE = 256;
const safePicture = (picture: unknown): string | undefined =>
  typeof picture === "string" && picture.length <= MAX_PICTURE_CHARS && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(picture) ? picture : undefined;

/** A profile as it's kept, or null for anything that isn't one. */
export function readProfileDoc(raw: unknown): ProfileDoc | null {
  const r = raw as { name?: unknown; color?: unknown; picture?: unknown; updatedAt?: unknown } | null;
  if (!r || typeof r !== "object") return null;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, MAX_PROFILE_NAME) : "";
  if (!name) return null;
  const color = typeof r.color === "string" && /^#[0-9a-f]{6}$/i.test(r.color) ? calmer(r.color) : colorFor(name);
  const picture = safePicture(r.picture);
  return { name, color, ...(picture ? { picture } : {}), ...(typeof r.updatedAt === "number" ? { updatedAt: r.updatedAt } : {}) };
}

/**
 * Where a square cut of a picture lies in its own pixels, for a round profile picture: the picture shown
 * covering a `box`-wide square at `zoom` (1 = just covering it), moved by `dx`,`dy` box pixels from the
 * middle. The move is held inside the picture; the cut and the held move come back.
 */
export function cropSquare(w: number, h: number, box: number, zoom: number, dx: number, dy: number): { left: number; top: number; side: number; dx: number; dy: number } {
  const scale = (box / Math.max(1, Math.min(w, h))) * Math.max(1, zoom);
  const roomX = Math.max(0, (w * scale - box) / 2);
  const roomY = Math.max(0, (h * scale - box) / 2);
  const x = Math.max(-roomX, Math.min(roomX, dx));
  const y = Math.max(-roomY, Math.min(roomY, dy));
  return { left: (roomX - x) / scale, top: (roomY - y) / scale, side: box / scale, dx: x, dy: y };
}

/** The first letter of a name, as the round picture shows it ("Mara" → "M", "émile" → "É"). */
export function initialOf(name: string): string {
  const first = [...name.trim()][0] ?? "?";
  return first.toLocaleUpperCase();
}

/** A colour of its own for a name or an id, the same each time. */
export function colorFor(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PROFILE_COLORS[h % PROFILE_COLORS.length];
}

/** "#a78bfa" → "167 139 250", the shape the desktop's accent variable takes. */
export function rgbTriplet(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** A name for this device's first profile, out of the device's own ("Maras PC" → "Mara"). */
export function nameFromDevice(device: string): string {
  const plain = device.trim();
  const owned = /^(.+?)(?:'s|’s|s)[\s_-]+(?:pc|computer|laptop|notebook|rechner|mac|macbook|desktop|phone|handy|pixel|galaxy|iphone|tablet)\b/i.exec(plain);
  if (owned && owned[1].length >= 2 && !/\d/.test(owned[1])) return owned[1].slice(0, MAX_PROFILE_NAME);
  // A hostname like "DESKTOP-4KQ1A2" or a phone's model says nobody's name.
  if (!plain || /\d/.test(plain) || /^(desktop|laptop|pc|win|localhost|pixel|galaxy|iphone|oneplus|xiaomi|redmi|moto|phone|android)\b/i.test(plain)) return T("You");
  return plain.slice(0, MAX_PROFILE_NAME);
}

/* ------------------------------------------------------------------ the home */

export interface HomeDevice {
  id: string;
  updatedAt: number;
  name: string;
  /** "room": a Home Assistant speaker of theirs (sync-server/ha.mjs) */
  kind?: "phone" | "computer" | "room";
  playing: boolean;
  track: { id: string; title: string; artist: string } | null;
}

export interface HomeProfile {
  id: string;
  self: boolean;
  profile: ProfileDoc;
  devices: HomeDevice[];
  playlists: number;
  likes: number;
  /** another person's (profile protection, 2026-11-30): they set a password */
  protected?: boolean;
  /** their lists and history are shut to this device until it gives their password */
  locked?: boolean;
  /** this device may change their playlists */
  editable?: boolean;
  /** this device was given their password (and can give that back) */
  granted?: boolean;
}

export interface HomeView {
  /** null: in no home with anybody */
  id: string | null;
  self: string;
  /** this service makes homes with invitation codes (not a computer's own, whose pairing is the way in) */
  invites: boolean;
  profiles: HomeProfile[];
}

/** A device counts as there when it spoke this recently (lib/syncEngine.ts DEVICE_ONLINE_MS). */
export const HOME_DEVICE_ONLINE_MS = 100_000;

/** The service's answer to GET /v1/home, or null. A profile without a document yet gets a name of its device's. */
export function readHome(raw: unknown): HomeView | null {
  const r = raw as { id?: unknown; self?: unknown; invites?: unknown; profiles?: unknown } | null;
  if (!r || typeof r !== "object" || typeof r.self !== "string" || !Array.isArray(r.profiles)) return null;
  const profiles: HomeProfile[] = [];
  for (const p of r.profiles as { id?: unknown; self?: unknown; profile?: unknown; devices?: unknown; playlists?: unknown; likes?: unknown; protected?: unknown; locked?: unknown; editable?: unknown; granted?: unknown }[]) {
    if (!p || typeof p.id !== "string") continue;
    const devices: HomeDevice[] = (Array.isArray(p.devices) ? p.devices : [])
      .map((d: { id?: unknown; updatedAt?: unknown; name?: unknown; kind?: unknown; playing?: unknown; track?: unknown }): HomeDevice => {
        const t = d?.track as { id?: unknown; title?: unknown; artist?: unknown } | null;
        return {
          id: typeof d?.id === "string" ? d.id : "",
          updatedAt: typeof d?.updatedAt === "number" ? d.updatedAt : 0,
          name: typeof d?.name === "string" ? d.name : "",
          kind: d?.kind === "phone" ? "phone" : d?.kind === "computer" ? "computer" : d?.kind === "room" ? "room" : undefined,
          playing: d?.playing === true,
          track: t && typeof t.title === "string" ? { id: typeof t.id === "string" ? t.id : "", title: t.title, artist: typeof t.artist === "string" ? t.artist : "" } : null,
        };
      })
      .filter((d) => !!d.id);
    // A room is named after the room, not after a person.
    const own = devices.find((d) => d.kind !== "room");
    const fallback = own?.name ? nameFromDevice(own.name) : T("Somebody");
    profiles.push({
      id: p.id,
      self: p.self === true,
      profile: readProfileDoc(p.profile) ?? { name: fallback, color: colorFor(p.id) },
      devices,
      playlists: typeof p.playlists === "number" ? p.playlists : 0,
      likes: typeof p.likes === "number" ? p.likes : 0,
      ...(p.self === true ? {} : { protected: p.protected === true, locked: p.locked === true, editable: p.editable === true, granted: p.granted === true }),
    });
  }
  if (!profiles.some((p) => p.self)) return null;
  return { id: typeof r.id === "string" ? r.id : null, self: r.self, invites: r.invites === true, profiles };
}

/** The others at home, in the order the service gave them. */
export const othersAtHome = (home: HomeView | null): HomeProfile[] => (home ? home.profiles.filter((p) => !p.self) : []);

/**
 * After the home was asked afresh: others' lists are kept only for those still in it, and a visit to
 * somebody who isn't there any more ends (Codex's review, 2026-11-30: a visit and its lists outlived the
 * person's leaving).
 */
/**
 * Somebody whose lists are shut to this device now (they switched their read lock on, or took back this
 * device's access): what was kept of their lists goes, and their name and colour stay. Their page then
 * shows the lock, and listening together has nothing of theirs left to mix from.
 */
export function withoutShut<T extends { playlists: unknown[]; likes: unknown[]; played: OtherPlayed; at: number }>(home: HomeView, others: Readonly<Record<string, T>>): Record<string, T> {
  const out: Record<string, T> = { ...others };
  for (const p of home.profiles) {
    const kept = out[p.id];
    if (p.self || !p.locked || !kept || (!kept.at && !kept.playlists.length && !kept.likes.length && !kept.played?.recent.length && !kept.played?.top.length)) continue;
    out[p.id] = { ...kept, playlists: [], likes: [], played: { recent: [], top: [] }, at: 0 } as T;
  }
  return out;
}

export function keepAtHome<T>(home: HomeView, others: Readonly<Record<string, T>>, guest: string | null): { others: Record<string, T>; guest: string | null } {
  const there = new Set(othersAtHome(home).map((p) => p.id));
  const kept: Record<string, T> = {};
  for (const [id, other] of Object.entries(others)) if (there.has(id)) kept[id] = other;
  return { others: kept, guest: guest && there.has(guest) ? guest : null };
}

/** How a person is doing: what they play where, or whether any of their devices is around. */
export function presenceOf(p: HomeProfile, now = Date.now()): { line: string; around: boolean; playing: boolean } {
  const around = p.devices.filter((d) => now - d.updatedAt < HOME_DEVICE_ONLINE_MS).sort((a, b) => b.updatedAt - a.updatedAt);
  const playing = around.find((d) => d.playing && d.track);
  if (playing) return { line: T("Listening on {device}", { device: playing.name || T("a device") }), around: true, playing: true };
  if (around[0]) return { line: T("{device} is on", { device: around[0].name || T("A device") }), around: true, playing: false };
  return { line: T("Not around right now"), around: false, playing: false };
}

/* ------------------------------------------------------------------ what a pairing shows first */

/** "artist|title", as liked songs are counted once across two people (electron/home-link-server.ts likeKey). */
export const likeKey = (t: { artist?: unknown; title?: unknown }): string =>
  `${String(t.artist ?? "").trim().toLowerCase()}|${String(t.title ?? "").trim().toLowerCase()}`;

/** How many liked songs a pairing answer names one by one (electron/home-link-server.ts): it stays small. */
export const MAX_LIKE_KEYS = 5000;

/** What the computer's person's profile holds, as the pairing answer says it. */
export interface OwnerSummary {
  profile: ProfileDoc | null;
  playlists: number;
  likes: number;
  listens: number;
  songs?: number;
  likeKeys: string[];
}

export function readOwnerSummary(raw: unknown): OwnerSummary | null {
  const r = raw as { profile?: unknown; playlists?: unknown; likes?: unknown; listens?: unknown; songs?: unknown; likeKeys?: unknown } | null;
  if (!r || typeof r !== "object") return null;
  const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
  return {
    profile: readProfileDoc(r.profile),
    playlists: n(r.playlists),
    likes: n(r.likes),
    listens: n(r.listens),
    ...(typeof r.songs === "number" ? { songs: n(r.songs) } : {}),
    likeKeys: Array.isArray(r.likeKeys) ? r.likeKeys.filter((k): k is string => typeof k === "string").slice(0, MAX_LIKE_KEYS) : [],
  };
}

/** One row of "what it looks like after": this device's, the computer's, and together. */
export interface PreviewRow {
  mine: number;
  theirs: number;
  together: number;
  /** how many both have, counted once */
  both: number;
}

/**
 * What one profile for both would hold: playlists side by side (two of the same name stay two), liked
 * songs once each, the histories added up. Songs stay where they are, so they're only added up.
 */
export function pairingPreview(mine: { playlists: number; likes: readonly { artist?: unknown; title?: unknown }[]; listens: number; songs: number }, owner: OwnerSummary): Record<"playlists" | "likes" | "listens" | "songs", PreviewRow> {
  const theirs = new Set(owner.likeKeys);
  const ownKeys = new Set(mine.likes.map(likeKey));
  let both = 0;
  for (const k of ownKeys) if (theirs.has(k)) both++;
  // The keys stop at MAX_LIKE_KEYS: past that, the count the answer gives stands, less the doubles seen
  // among the keys (Codex's review, 2026-11-30: 6,200 liked songs showed as 5,000).
  const doubles = owner.likeKeys.length - theirs.size;
  const theirLikes = !owner.likeKeys.length ? owner.likes : owner.likeKeys.length >= MAX_LIKE_KEYS ? Math.max(theirs.size, owner.likes - doubles) : theirs.size;
  return {
    playlists: { mine: mine.playlists, theirs: owner.playlists, together: mine.playlists + owner.playlists, both: 0 },
    likes: { mine: ownKeys.size, theirs: theirLikes, together: ownKeys.size + theirLikes - both, both },
    listens: { mine: mine.listens, theirs: owner.listens, together: mine.listens + owner.listens, both: 0 },
    songs: { mine: mine.songs, theirs: owner.songs ?? 0, together: mine.songs + (owner.songs ?? 0), both: 0 },
  };
}

/* ------------------------------------------------------------------ another person's lists */

/** A song as another device saw it: a wire track, with the web cover its history kept, if any. */
export type SeenTrack = WireTrack & { thumb?: string };

export interface OtherPlayed {
  recent: (SeenTrack & { at: number })[];
  top: (SeenTrack & { plays: number })[];
}

/** What GET /v1/home/profiles/:id/listens says, or nothing. */
export function readOtherPlayed(raw: unknown): OtherPlayed {
  const r = raw as { recent?: unknown; top?: unknown } | null;
  const track = (t: { id?: unknown; title?: unknown; artist?: unknown; album?: unknown; thumb?: unknown }): SeenTrack | null =>
    t && typeof t.id === "string" && typeof t.title === "string"
      ? { id: t.id, title: t.title, artist: typeof t.artist === "string" ? t.artist : "", duration: 0, ...(typeof t.album === "string" ? { album: t.album } : {}), ...(typeof t.thumb === "string" && /^https?:\/\//i.test(t.thumb) ? { thumb: t.thumb } : {}) }
      : null;
  const recent = (Array.isArray(r?.recent) ? r!.recent : []).flatMap((x: { at?: unknown }) => {
    const t = track(x as never);
    return t && typeof x.at === "number" ? [{ ...t, at: x.at }] : [];
  });
  const top = (Array.isArray(r?.top) ? r!.top : []).flatMap((x: { plays?: unknown }) => {
    const t = track(x as never);
    return t && typeof x.plays === "number" ? [{ ...t, plays: x.plays }] : [];
  });
  return { recent, top };
}

/** A person's playlists as their document holds them, the ones with songs or a name; folders don't matter here. */
export function readOtherPlaylists(raw: unknown): WirePlaylist[] {
  const lists = (raw as { playlists?: unknown } | null)?.playlists;
  if (!Array.isArray(lists)) return [];
  return lists.filter((p): p is WirePlaylist => !!p && typeof p.id === "string" && typeof p.name === "string" && Array.isArray(p.tracks)).map((p) => ({ ...p, tracks: p.tracks.filter((t) => t && typeof t.id === "string" && typeof t.title === "string") }));
}

/** A person's liked songs, newest first as their document keeps them. */
export function readOtherLikes(raw: unknown): WireTrack[] {
  const tracks = (raw as { tracks?: unknown } | null)?.tracks;
  return Array.isArray(tracks) ? tracks.filter((t): t is WireTrack => !!t && typeof t.id === "string" && typeof t.title === "string") : [];
}

/* ------------------------------------------------------------------ listening together */

/** How far apart two lengths may be for one recording (lib/duplicates.ts, the library's own rule). */
const SAME_LENGTH_SEC = 3;

type Comparable = { id: string; artist?: unknown; title?: unknown; duration?: unknown };

/**
 * Songs known again: the same id, or the same artist and title with a length that fits. A studio take and a
 * live one of the same title are two songs (Codex's review, 2026-11-30: "Ihr mögt beide" took a 3:00 studio
 * take and a 5:20 concert one for one song). An unknown length fits any.
 */
export function songSet(list: readonly Comparable[] = []): { has(t: Comparable): boolean; add(t: Comparable): void } {
  const ids = new Set<string>();
  const lengths = new Map<string, number[]>();
  const len = (t: Comparable): number => (typeof t.duration === "number" && t.duration > 0 ? t.duration : 0);
  const set = {
    has(t: Comparable): boolean {
      if (ids.has(t.id)) return true;
      const d = len(t);
      return (lengths.get(likeKey(t)) ?? []).some((x) => !d || !x || Math.abs(x - d) <= SAME_LENGTH_SEC);
    },
    add(t: Comparable): void {
      ids.add(t.id);
      const k = likeKey(t);
      lengths.set(k, [...(lengths.get(k) ?? []), len(t)]);
    },
  };
  for (const t of list) set.add(t);
  return set;
}

/**
 * Songs both like: liked by both, or liked by one and among the other's most played. Each once, in the
 * order of the first list.
 */
export function bothLike<T extends WireTrack>(mine: readonly T[], theirs: readonly WireTrack[], theirTop: readonly WireTrack[] = [], myTop: readonly WireTrack[] = []): T[] {
  const theirLiked = songSet(theirs);
  const theirPlayed = songSet(theirTop);
  const myPlayed = songSet(myTop);
  const out: T[] = [];
  const seen = songSet();
  for (const t of mine) {
    if (seen.has(t) || !(theirLiked.has(t) || theirPlayed.has(t))) continue;
    seen.add(t);
    out.push(t);
  }
  // Theirs that I play a lot, not liked by me.
  for (const t of theirs) {
    if (seen.has(t) || !myPlayed.has(t)) continue;
    seen.add(t);
    out.push(t as unknown as T);
  }
  return out;
}

/**
 * Two people's songs in turn, one of each while both have any: "Lea & du". A song both have comes once,
 * where it first came; songs that can't play here are left out by `playable`.
 */
export function inTurn<T extends Comparable>(a: readonly T[], b: readonly T[], playable: (t: T) => boolean = () => true, limit = 50): T[] {
  const out: T[] = [];
  const seen = songSet();
  const take = (t: T | undefined): boolean => {
    if (!t || !playable(t)) return false;
    if (seen.has(t)) return false;
    seen.add(t);
    out.push(t);
    return true;
  };
  let i = 0;
  let j = 0;
  while (out.length < limit && (i < a.length || j < b.length)) {
    while (i < a.length && !take(a[i++]));
    if (out.length >= limit) break;
    while (j < b.length && !take(b[j++]));
  }
  return out;
}

/* ------------------------------------------------------------------ protection (2026-11-30, the user's pick A) */

/** A device of another person that was given this person's password: it keeps that until taken back. */
export interface AccessGrant {
  id: string;
  device: string;
  name: string;
  at: number;
  profile: ProfileDoc | null;
}

/** This person's own protection, as the service says it (never the password itself). */
export interface ProtectView {
  password: boolean;
  setAt: number;
  readLock: boolean;
  othersEdit: boolean;
  /** the service couldn't read what was kept: shut until a password is set again */
  broken: boolean;
  grants: AccessGrant[];
}

/** A password's least length, the same as the service's. */
export const MIN_PASSWORD = 4;

export function readProtectView(raw: unknown): ProtectView | null {
  const r = raw as { password?: unknown; setAt?: unknown; readLock?: unknown; othersEdit?: unknown; broken?: unknown; grants?: unknown } | null;
  if (!r || typeof r !== "object" || typeof r.password !== "boolean") return null;
  const grants = (Array.isArray(r.grants) ? r.grants : []).flatMap((g: { id?: unknown; device?: unknown; name?: unknown; at?: unknown; profile?: unknown }) =>
    g && typeof g.id === "string" && typeof g.device === "string"
      ? [{ id: g.id, device: g.device, name: typeof g.name === "string" && g.name ? g.name : g.device, at: typeof g.at === "number" ? g.at : 0, profile: readProfileDoc(g.profile) }]
      : []
  );
  return { password: r.password, setAt: typeof r.setAt === "number" ? r.setAt : 0, readLock: r.readLock === true, othersEdit: r.othersEdit === true, broken: r.broken === true, grants };
}

/** A change to one of another person's playlists, as a device they gave their password makes it. */
export interface PlaylistEdit {
  name?: string;
  remove?: string[];
  /** the songs' ids in their new order */
  order?: string[];
  add?: WireTrack[];
}

/**
 * One of another person's playlists changed in their document, with the versions their own devices merge by
 * (lib/deletion-sync.ts): a rename as the list's change, a new order as the order's, songs out and in as the
 * songs'. Their devices put it together with what they changed meanwhile. Null when nothing changes or the
 * list isn't there (any more).
 */
export function editPlaylistDoc(doc: PlaylistDoc, playlistId: string, edit: PlaylistEdit): PlaylistDoc | null {
  const list = doc.playlists.find((p) => p.id === playlistId);
  if (!list) return null;
  const changes: DeletionChange[] = [];
  let tracks = list.tracks;
  if (edit.remove?.length) {
    const out = new Set(edit.remove);
    for (const t of tracks) if (out.has(t.id)) changes.push({ kind: "delete", group: "tracks", id: t.id, parent: playlistId });
    tracks = tracks.filter((t) => !out.has(t.id));
  }
  if (edit.add?.length) {
    const have = new Set(tracks.map((t) => t.id));
    const fresh = edit.add.filter((t) => !have.has(t.id) && !!have.add(t.id));
    for (const t of fresh) changes.push({ kind: "add", group: "tracks", id: t.id, parent: playlistId });
    tracks = [...tracks, ...fresh];
  }
  if (edit.order) {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const named = new Set(edit.order);
    const ordered = edit.order.map((id) => byId.get(id)).filter((t): t is WireTrack => !!t);
    const next = [...ordered, ...tracks.filter((t) => !named.has(t.id))];
    if (next.some((t, i) => t.id !== tracks[i]?.id)) {
      tracks = next;
      changes.push({ kind: "edit", group: "order", id: playlistId });
    }
  }
  const name = edit.name?.trim().slice(0, 200);
  const renamed = !!name && name !== list.name;
  if (renamed) changes.push({ kind: "edit", group: "playlists", id: playlistId });
  if (!changes.length) return null;
  const next = { playlists: doc.playlists.map((p) => (p.id === playlistId ? { ...p, ...(renamed ? { name } : {}), tracks } : p)) };
  return { ...doc, ...next, deletionSync: recordDeletionChanges(doc, next, changes) };
}
