/**
 * Profiles on the desktop (lib/profiles.ts says what one is): this computer's person, the others at home
 * as the sync service says them, and somebody else's world while visiting it.
 *
 * - Own profile: a name and a colour, kept here and in the service's "profile" document, so every device
 *   of the person shows the same; the later change wins. The first name comes from the computer's.
 * - The home: who else is there and what plays where (GET /v1/home), asked when the service answers, now
 *   and then after, and when the profile menu opens.
 * - Visiting (mockup D4): another person's playlists, liked songs and what they played, to look at, play
 *   and copy; the app takes their colour while it lasts. Nothing of theirs is ever written: a song liked
 *   while visiting is liked by this person, and what plays counts in this person's history.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { lazyJSONStorage } from "../lib/persist";
import { T } from "../lib/i18n";
import { colorFor, DEFAULT_PROFILE_COLOR, editPlaylistDoc, keepAtHome, MIN_PASSWORD, nameFromDevice, othersAtHome, readHome, readOtherLikes, readOtherPlayed, readOtherPlaylists, readProfileDoc, readProtectView, rgbTriplet, withoutShut, type HomeView, type OtherPlayed, type PlaylistEdit, type ProfileDoc, type ProtectView } from "../lib/profiles";
import { otherFileId, songFinder, type PlaylistDoc, type WirePlaylist, type WireTrack } from "../lib/playlistSync";
import { useHomeSync } from "../lib/homeSync";
import { useCatalog } from "./catalog";
import { useLibrary } from "./library";
import { useUI } from "./ui";
import type { Track } from "../types";

/** Another person's lists and plays, as last looked at. */
export interface OtherProfile {
  id: string;
  profile: ProfileDoc;
  playlists: WirePlaylist[];
  likes: WireTrack[];
  played: OtherPlayed;
  at: number;
}

interface ProfilesState {
  /** this computer's person; null until the first start chose a name */
  own: ProfileDoc | null;
  home: HomeView | null;
  /** the linked sync service keeps profiles and homes (one from before 2026-11-28 doesn't) */
  supported: boolean;
  /** it keeps passwords, read locks and who may change whose lists too (2026-11-30) */
  protects: boolean;
  /** this person's own protection, as last asked (the profile dialog asks) */
  protection: ProtectView | null;
  /** whose world this computer shows, when visiting somebody */
  guest: string | null;
  others: Record<string, OtherProfile>;
}

export const useProfiles = create<ProfilesState>()(
  persist(
    () => ({ own: null, home: null, supported: false, protects: false, protection: null, guest: null, others: {} }) as ProfilesState,
    {
      name: "own-profile",
      storage: lazyJSONStorage<ProfilesState>(),
      partialize: (s) => ({ own: s.own }) as unknown as ProfilesState,
      // Kept from before: read as any profile is, so a colour of 2.0.0 comes back calmer (2026-12-04).
      merge: (kept, current) => ({ ...current, own: readProfileDoc((kept as Partial<ProfilesState> | undefined)?.own) ?? current.own }),
    }
  )
);

/** This computer's person as shown: the profile, or a first one out of the computer's name. */
export function ownProfile(): ProfileDoc {
  return useProfiles.getState().own ?? { name: T("You"), color: DEFAULT_PROFILE_COLOR };
}

const bridge = typeof window !== "undefined" ? window.bytune : undefined;
let profileSession = 0;
let visitTurn = 0;
let protectionTurn = 0;
const otherReads = new Map<string, symbol>();

/** Replies from a disconnected or disposed session cannot repopulate its private caches. */
function invalidateProfileSession(): void { profileSession++; visitTurn++; refreshing = null; otherReads.clear(); }

async function ask(method: "GET" | "PUT" | "POST" | "DELETE", path: string, body?: unknown): Promise<{ status: number; body: any } | null> {
  if (!bridge?.homeSyncRequest) return null;
  const session = profileSession;
  try {
    const response = await bridge.homeSyncRequest(method, path, body, 15_000);
    return session === profileSession ? response : null;
  } catch {
    return null;
  }
}

/**
 * The service's own profile of this person, when it was made later than the one here: it stands here too
 * (another device of theirs changed it). A profile without a date isn't one that was ever saved.
 */
function adoptIfNewer(raw: unknown): void {
  const there = readProfileDoc(raw);
  const here = useProfiles.getState().own;
  if (there && typeof there.updatedAt === "number" && (!here?.updatedAt || there.updatedAt > here.updatedAt)) useProfiles.setState({ own: there });
}

/** A name and colour for this person: kept here, and on the service for their other devices. */
/** The own profile changed here; `picture`: a new one, null to take it away, left out to keep it. */
export async function saveOwnProfile(change: { name: string; color: string; picture?: string | null }): Promise<void> {
  const picture = change.picture === undefined ? ownProfile().picture : change.picture ?? undefined;
  const next: ProfileDoc = { name: change.name.trim().slice(0, 40) || ownProfile().name, color: change.color, ...(picture ? { picture } : {}), updatedAt: Math.max(Date.now(), (ownProfile().updatedAt ?? 0) + 1) };
  useProfiles.setState({ own: next });
  if (useProfiles.getState().supported) {
    const res = await ask("PUT", "/v1/docs/profile", { doc: next });
    // The service kept one made later on another device (sync-server: newest wins): that one stands.
    if (res?.body?.kept) adoptIfNewer(res.body.doc);
  }
  void refreshHome();
}

/** The own profile and the service's: the later one stands on both. */
async function settleOwn(): Promise<void> {
  const res = await ask("GET", "/v1/docs/profile");
  if (!res || res.status !== 200) return;
  const there = readProfileDoc(res.body?.doc);
  const here = useProfiles.getState().own;
  if (there && (!here?.updatedAt || (there.updatedAt ?? 0) > here.updatedAt)) {
    useProfiles.setState({ own: there });
  } else if (here && (!there || (here.updatedAt ?? 0) > (there.updatedAt ?? 0))) {
    const put = await ask("PUT", "/v1/docs/profile", { doc: { ...here, updatedAt: here.updatedAt ?? Date.now() } });
    if (put?.body?.kept) adoptIfNewer(put.body.doc);
  }
}

let refreshing: Promise<void> | null = null;

/** Who's at home, asked afresh (the profile menu asks when it opens). */
export function refreshHome(): Promise<void> {
  if (!useProfiles.getState().supported) return Promise.resolve();
  if (refreshing) return refreshing;
  const task = (async () => {
    const res = await ask("GET", "/v1/home");
    const home = res?.status === 200 ? readHome(res.body) : null;
    if (!home) return;
    // Whoever isn't at home any more takes their lists along, and a visit to them ends.
    const { others, guest } = useProfiles.getState();
    const kept = keepAtHome(home, others, guest);
    // Lists shut to this computer now go too (their read lock, or their leave taken back).
    useProfiles.setState({ home, others: withoutShut(home, kept.others) });
    if (guest && !kept.guest) endVisit(others[guest]?.profile.name);
    // This person's own profile, as the home says it: changed on another device, it's changed here too
    // (Codex's review, 2026-11-30: the home showed the new name while the own profile kept the old one).
    adoptIfNewer(home.profiles.find((p) => p.self)?.profile);
  })().finally(() => {
    if (refreshing === task) refreshing = null;
  });
  refreshing = task;
  return task;
}

/** A visit to somebody no longer at home ends: back to this person's own world, with a word why. */
function endVisit(name: string | undefined): void {
  leaveGuest();
  useUI.getState().toast(name ? T("{name} isn't part of this home any more", { name }) : T("Their profile can't be reached right now"), "warning");
}

/** Whether somebody is at home as last heard: when the home isn't known yet, the service decides. */
function atHomeNow(id: string): boolean {
  const home = useProfiles.getState().home;
  return !home || othersAtHome(home).some((p) => p.id === id);
}

/** Nothing of somebody's stays once the service says they aren't at home. */
function forgetOther(id: string): void {
  const { others, guest } = useProfiles.getState();
  const rest = { ...others };
  delete rest[id];
  useProfiles.setState({ others: rest });
  if (guest === id) endVisit(others[id]?.profile.name);
}

/** Another person's lists and what they played, to look at. */
export async function loadOther(id: string): Promise<OtherProfile | null> {
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  const session = profileSession, turn = Symbol();
  otherReads.set(id, turn);
  const [profile, lists, likes, played] = await Promise.all([
    ask("GET", `/v1/home/profiles/${id}/docs/profile`),
    ask("GET", `/v1/home/profiles/${id}/docs/playlists`),
    ask("GET", `/v1/home/profiles/${id}/docs/likes`),
    ask("GET", `/v1/home/profiles/${id}/listens?recent=20&top=60`),
  ]);
  if (session !== profileSession || otherReads.get(id) !== turn) return null;
  otherReads.delete(id);
  if (!lists || lists.status !== 200) {
    // The service says they aren't at home (any more): nothing of theirs stays here.
    if (lists?.status === 404) forgetOther(id);
    if (lists?.status === 403) useProfiles.setState(s => ({
      others: Object.fromEntries(Object.entries(s.others).filter(([key]) => key !== id)),
      home: s.home ? { ...s.home, profiles: s.home.profiles.map(p => p.id === id ? { ...p, locked: true } : p) } : null,
    }));
    return null;
  }
  // Left the home while their lists were on the way: an answer from before that keeps nothing (Codex's
  // review, 2026-11-30: a late answer opened the visit and the cache again).
  if (!atHomeNow(id)) return null;
  if (useProfiles.getState().home?.profiles.some(p => p.id === id && p.locked)) return null;
  const known = useProfiles.getState().home?.profiles.find((p) => p.id === id)?.profile;
  const other: OtherProfile = {
    id,
    profile: readProfileDoc(profile?.body?.doc) ?? known ?? { name: T("Somebody"), color: colorFor(id) },
    playlists: readOtherPlaylists(lists.body?.doc),
    likes: likes?.status === 200 ? readOtherLikes(likes.body?.doc) : [],
    played: played?.status === 200 ? readOtherPlayed(played.body) : { recent: [], top: [] },
    at: Date.now(),
  };
  useProfiles.setState((s) => ({ others: { ...s.others, [id]: other } }));
  return other;
}

/** Into another person's world: their page, their colour, a strip that says so. */
export async function visitProfile(id: string): Promise<boolean> {
  const turn = ++visitTurn;
  // Their lists shut to this device (a read lock): their page shows who it is and asks for the password.
  const shutTo = useProfiles.getState().home?.profiles.find((p) => p.id === id && !p.self);
  if (shutTo?.locked) {
    useProfiles.setState((s) => ({
      guest: id,
      others: { ...s.others, [id]: { id, profile: shutTo.profile, playlists: [], likes: [], played: { recent: [], top: [] }, at: 0 } },
    }));
    useUI.getState().navigate({ name: "profile", param: id });
    return true;
  }
  // Only somebody at home now, before and after their lists came: lists kept from before open no door that's shut.
  const kept = useProfiles.getState().others[id];
  const other = !atHomeNow(id) ? null : kept ?? (await loadOther(id));
  if (turn !== visitTurn) return false;
  if (!other || !atHomeNow(id)) {
    useUI.getState().toast(T("Their profile can't be reached right now"), "error");
    return false;
  }
  useProfiles.setState({ guest: id });
  useUI.getState().navigate({ name: "profile", param: id });
  // Fresh lists in the background, when the ones shown are older than a minute.
  if (Date.now() - other.at > 60_000) void loadOther(id);
  return true;
}

/* ------------------------------------------------------------ protection (the user's pick A, 2026-11-30) */

/** This person's own protection, asked afresh (the profile dialog asks when it opens). */
export async function loadProtection(): Promise<ProtectView | null> {
  const session = profileSession;
  const turn = ++protectionTurn;
  const res = await ask("GET", "/v1/protect");
  if (session !== profileSession || turn !== protectionTurn) return null;
  const view = res?.status === 200 ? readProtectView(res.body) : null;
  useProfiles.setState({ protection: view });
  return view;
}

/** A password for this person's lists, or none (null): kept on the service as a slow hash only. */
export async function setPassword(password: string | null): Promise<"ok" | "short" | "failed"> {
  if (password !== null && password.length < MIN_PASSWORD) return "short";
  const res = await ask("PUT", "/v1/protect", { password });
  if (res?.status !== 200) return res?.status === 400 ? "short" : "failed";
  protectionTurn++; // A preceding read cannot replace this confirmed change.
  useProfiles.setState({ protection: readProtectView(res.body) });
  return "ok";
}

/** The read lock, and whether everybody at home may change this person's playlists. */
export async function setProtection(change: { readLock?: boolean; othersEdit?: boolean }): Promise<boolean> {
  const res = await ask("PUT", "/v1/protect", change);
  if (res?.status !== 200) return false;
  protectionTurn++;
  useProfiles.setState({ protection: readProtectView(res.body) });
  return true;
}

/** Another person's device that was given the password loses its access. */
export async function takeBackAccess(grantId: string): Promise<boolean> {
  const res = await ask("DELETE", `/v1/protect/grants/${grantId}`);
  if (res?.status !== 200) return false;
  protectionTurn++;
  useProfiles.setState({ protection: readProtectView(res.body) });
  return true;
}

export type UnlockResult = { ok: true } | { ok: false; why: "wrong" | "paused" | "none" | "failed"; tries?: number };

/** Another person's password given on this computer: it may look at and change their lists from now on, until they take that back. */
export async function unlockProfile(id: string, password: string): Promise<UnlockResult> {
  const info = await bridge?.homeSyncInfo?.().catch(() => null);
  const res = await ask("POST", `/v1/home/profiles/${id}/unlock`, { password, name: info?.deviceName ?? "" });
  if (res?.status === 200) {
    await refreshHome();
    await loadOther(id);
    return { ok: true };
  }
  if (res?.status === 403) return { ok: false, why: "wrong", ...(typeof res.body?.tries === "number" ? { tries: res.body.tries } : {}) };
  if (res?.status === 429) return { ok: false, why: "paused" };
  if (res?.status === 409) return { ok: false, why: "none" };
  return { ok: false, why: "failed" };
}

/** What this computer was given of another person's lists, given back ("Lock"). */
export async function giveBackAccess(id: string): Promise<void> {
  await ask("DELETE", `/v1/home/profiles/${id}/unlock`);
  await refreshHome();
}

/**
 * One of another person's playlists changed, from here: built on their document as it is, with the versions
 * their devices merge by; written meanwhile, done again on what's there now.
 */
export async function changeTheirPlaylist(id: string, playlistId: string, edit: PlaylistEdit): Promise<"ok" | "denied" | "gone" | "failed"> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const got = await ask("GET", `/v1/home/profiles/${id}/docs/playlists`);
    if (got?.status === 403) return "denied";
    if (got?.status !== 200 || !got.body?.doc) return "failed";
    const raw = got.body.doc as Partial<PlaylistDoc>;
    const doc: PlaylistDoc = { playlists: Array.isArray(raw.playlists) ? raw.playlists : [], folders: Array.isArray(raw.folders) ? raw.folders : [], deletionSync: raw.deletionSync as PlaylistDoc["deletionSync"] };
    if (!doc.playlists.some((p) => p.id === playlistId)) return "gone";
    const next = editPlaylistDoc(doc, playlistId, edit);
    if (!next) return "ok";
    const put = await ask("PUT", `/v1/home/profiles/${id}/docs/playlists`, { rev: got.body.rev, doc: next });
    if (put?.status === 409) continue;
    if (put?.status === 403) {
      void refreshHome();
      return "denied";
    }
    if (put?.status !== 200) return "failed";
    useProfiles.setState((s) => (s.others[id] ? { others: { ...s.others, [id]: { ...s.others[id], playlists: readOtherPlaylists(next), at: Date.now() } } } : {}));
    return "ok";
  }
  return "failed";
}

/** Back to this person's own world. */
export function leaveGuest(): void {
  visitTurn++;
  if (!useProfiles.getState().guest) return;
  useProfiles.setState({ guest: null });
  useUI.getState().navigate({ name: "home" });
}

/** The catalogue's finder, made once per catalogue. */
let finder: { tracks: Track[]; find: (wire: WireTrack) => Track | undefined } | null = null;
function findHere(wire: WireTrack): Track | undefined {
  const { tracks } = useCatalog.getState();
  if (finder?.tracks !== tracks) finder = { tracks, find: songFinder(tracks) };
  return finder.find(wire);
}

/**
 * A song of another person's list as this computer plays it: its own copy when it has one. One it hasn't
 * got, whose id this computer's own file at the same path has too, gets an id of its own: copied or played
 * here, it's never this computer's song (Codex's review, 2026-11-30).
 */
export function songHere(wire: WireTrack): Track {
  const found = findHere(wire);
  if (found) return found;
  const clash = wire.id.startsWith("local:") && useCatalog.getState().byId.has(wire.id);
  return { thumb: "", ...wire, ...(clash ? { id: otherFileId(wire) } : {}) } as Track;
}

/** Whether a song of somebody else's plays here: a copy here, or a server's song this computer reaches. */
export function playsHere(wire: WireTrack): boolean {
  return !!findHere(wire);
}

/** Another person's playlist copied into this person's: songs this computer has are its own copies. */
export function copyPlaylist(list: WirePlaylist, owner: ProfileDoc): void {
  const lib = useLibrary.getState();
  const taken = new Set(lib.playlists.map((p) => p.name.toLowerCase()));
  const name = taken.has(list.name.toLowerCase()) ? T("{name} (from {person})", { name: list.name, person: owner.name }) : list.name;
  const p = lib.createPlaylist(name);
  lib.setPlaylistTracks(p.id, list.tracks.map(songHere));
  // Its picture too (Codex's review, 2026-11-30: the copy came without it).
  if (list.cover) lib.setPlaylistCover(p.id, list.cover);
  useUI.getState().toast(T("Copied “{name}” to your playlists", { name: p.name }), "success", undefined, { label: T("Open"), run: () => useUI.getState().navigate({ name: "playlist", param: p.id }) });
}

/** The person whose world this computer shows: the one visited, or this computer's own. */
export function shownProfile(): ProfileDoc {
  const { guest, others } = useProfiles.getState();
  return (guest && others[guest]?.profile) || ownProfile();
}

/**
 * Mount once (App): the first profile, the service asked whether it keeps profiles, the own profile
 * settled with it, the home asked now and then, and the visited person's colour on the app.
 */
export function watchProfiles(): () => void {
  let timer: number | null = null;
  let closed = false;

  // A first profile out of the computer's name, once.
  const firstName = async (): Promise<void> => {
    if (useProfiles.getState().own) return;
    const info = await bridge?.homeSyncInfo?.().catch(() => null);
    if (closed || useProfiles.getState().own) return;
    const name = nameFromDevice(info?.deviceName ?? "");
    useProfiles.setState({ own: { name, color: DEFAULT_PROFILE_COLOR } });
  };
  if (useProfiles.persist.hasHydrated()) void firstName();
  else useProfiles.persist.onFinishHydration(() => void firstName());

  const look = (): void => {
    const sync = useHomeSync.getState();
    const supported = sync.status === "connected" && !!sync.service?.features?.includes("profiles");
    // A service that keeps passwords and read locks too (2026-11-30): the profile dialog shows its part then.
    const protects = supported && !!sync.service?.features?.includes("protect");
    if (protects !== useProfiles.getState().protects) useProfiles.setState({ protects, ...(protects ? {} : { protection: null }) });
    if (supported !== useProfiles.getState().supported) {
      invalidateProfileSession();
      // Without the service nobody's lists are kept: the next look asks afresh, maybe of another home.
      useProfiles.setState({ supported, ...(supported ? {} : { home: null, others: {} }) });
      if (supported) {
        const session = profileSession;
        void settleOwn().then(() => { if (!closed && session === profileSession) return refreshHome(); });
      } else if (useProfiles.getState().guest) {
        // Their lists can't be reached any more: back home.
        leaveGuest();
      }
    }
  };
  look();
  const offSync = useHomeSync.subscribe(look);
  timer = window.setInterval(() => {
    if (document.visibilityState === "visible") void refreshHome();
  }, 45_000);

  // The visited person's colour on everything, while visiting.
  const paint = (): void => {
    const { guest, others } = useProfiles.getState();
    const color = guest ? others[guest]?.profile.color : undefined;
    const root = document.documentElement;
    if (color) root.style.setProperty("--accent", rgbTriplet(color));
    else root.style.removeProperty("--accent");
  };
  paint();
  const offPaint = useProfiles.subscribe(paint);

  return () => {
    closed = true;
    invalidateProfileSession();
    offSync();
    offPaint();
    if (timer !== null) window.clearInterval(timer);
    document.documentElement.style.removeProperty("--accent");
  };
}
