/**
 * Profiles on the phone (src/lib/profiles.ts says what one is; the desktop's side is src/stores/profiles.ts):
 * this phone's person, the others at home as the sync service says them, and somebody else's world while
 * visiting it. The same rules: the own profile's later change wins between here and the service; others'
 * lists are looked at, played and copied, never written; a song liked while visiting is liked for this
 * person, and what plays counts in this person's history.
 */
import { create } from "zustand";
import {
  colorFor,
  DEFAULT_PROFILE_COLOR,
  editPlaylistDoc,
  keepAtHome,
  MIN_PASSWORD,
  nameFromDevice,
  othersAtHome,
  readHome,
  readOtherLikes,
  readOtherPlayed,
  readOtherPlaylists,
  readProfileDoc,
  readProtectView,
  withoutShut,
  type HomeView,
  type OtherPlayed,
  type PlaylistEdit,
  type ProfileDoc,
  type ProtectView,
} from "../../../src/lib/profiles";
import { otherFileId, songFinder, T, type PlaylistDoc, type Track, type WirePlaylist, type WireTrack } from "../shared";
import { readJson, writeJson } from "../storage";
import { askSync as requestSync, useSync } from "../sync";
import { useLibrary } from "./library";
import { usePlaylists } from "./playlists";
import { toast } from "./popups";

const FILE = "own-profile.json";
let profileSession = 0;
let visitTurn = 0;
let protectionTurn = 0;
const otherReads = new Map<string, symbol>();
function invalidateProfileSession(): void { profileSession++; visitTurn++; refreshing = null; otherReads.clear(); }
async function askSync(...args: Parameters<typeof requestSync>): ReturnType<typeof requestSync> {
  const session = profileSession;
  const response = await requestSync(...args);
  return session === profileSession ? response : null;
}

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
  own: ProfileDoc | null;
  home: HomeView | null;
  supported: boolean;
  /** the service keeps passwords, read locks and who may change whose lists too (2026-11-30) */
  protects: boolean;
  /** this person's own protection, as last asked (the edit sheet asks) */
  protection: ProtectView | null;
  guest: string | null;
  others: Record<string, OtherProfile>;
}

export const useProfiles = create<ProfilesState>(() => ({ own: null, home: null, supported: false, protects: false, protection: null, guest: null, others: {} }));

export function ownProfile(): ProfileDoc {
  return useProfiles.getState().own ?? { name: T("You"), color: DEFAULT_PROFILE_COLOR };
}

function keepOwn(own: ProfileDoc): void {
  useProfiles.setState({ own });
  writeJson(FILE, own);
}

/**
 * The service's own profile of this person, when it was made later than the one here: it stands here too
 * (another device of theirs changed it). A profile without a date isn't one that was ever saved.
 */
function adoptIfNewer(raw: unknown): void {
  const there = readProfileDoc(raw);
  const here = useProfiles.getState().own;
  if (there && typeof there.updatedAt === "number" && (!here?.updatedAt || there.updatedAt > here.updatedAt)) keepOwn(there);
}

/** A name and colour for this person: kept here, and on the service for their other devices. */
/** The own profile changed here; `picture`: a new one, null to take it away, left out to keep it. */
export async function saveOwnProfile(change: { name: string; color: string; picture?: string | null }): Promise<void> {
  const picture = change.picture === undefined ? ownProfile().picture : change.picture ?? undefined;
  const next: ProfileDoc = { name: change.name.trim().slice(0, 40) || ownProfile().name, color: change.color, ...(picture ? { picture } : {}), updatedAt: Math.max(Date.now(), (ownProfile().updatedAt ?? 0) + 1) };
  keepOwn(next);
  if (useProfiles.getState().supported) {
    const res = await askSync("PUT", "/v1/docs/profile", { doc: next });
    // The service kept one made later on another device (sync-server: newest wins): that one stands.
    if (res?.body?.kept) adoptIfNewer(res.body.doc);
  }
  void refreshHome();
}

async function settleOwn(): Promise<void> {
  const res = await askSync("GET", "/v1/docs/profile");
  if (!res || res.status !== 200) return;
  const there = readProfileDoc(res.body?.doc);
  const here = useProfiles.getState().own;
  if (there && (!here?.updatedAt || (there.updatedAt ?? 0) > here.updatedAt)) keepOwn(there);
  else if (here && (!there || (here.updatedAt ?? 0) > (there.updatedAt ?? 0))) {
    const put = await askSync("PUT", "/v1/docs/profile", { doc: { ...here, updatedAt: here.updatedAt ?? Date.now() } });
    if (put?.body?.kept) adoptIfNewer(put.body.doc);
  }
}

/** Whether somebody is at home as last heard: when the home isn't known yet, the service decides. */
function atHomeNow(id: string): boolean {
  const home = useProfiles.getState().home;
  return !home || othersAtHome(home).some((p) => p.id === id);
}

let refreshing: Promise<void> | null = null;

export function refreshHome(): Promise<void> {
  if (!useProfiles.getState().supported) return Promise.resolve();
  if (refreshing) return refreshing;
  const task = (async () => {
    const res = await askSync("GET", "/v1/home");
    const home = res?.status === 200 ? readHome(res.body) : null;
    if (!home) return;
    // Whoever isn't at home any more takes their lists along, and a visit to them ends (Codex's review,
    // 2026-11-30): their page then says they can't be reached.
    const { others, guest } = useProfiles.getState();
    const kept = keepAtHome(home, others, guest);
    // Lists shut to this phone now go too (their read lock, or their leave taken back).
    useProfiles.setState({ home, others: withoutShut(home, kept.others), guest: kept.guest });
    if (guest && !kept.guest) {
      const name = others[guest]?.profile.name;
      toast(name ? T("{name} isn't part of this home any more", { name }) : T("Their profile can't be reached right now"));
    }
    // This person's own profile, as the home says it: changed on another device, it's changed here too
    // (Codex's review, 2026-11-30: the home showed the new name while the own profile kept the old one).
    adoptIfNewer(home.profiles.find((p) => p.self)?.profile);
  })().finally(() => {
    if (refreshing === task) refreshing = null;
  });
  refreshing = task;
  return task;
}

/** Nothing of somebody's stays once the service says they aren't at home. */
function forgetOther(id: string): void {
  const { others, guest } = useProfiles.getState();
  const rest = { ...others };
  delete rest[id];
  useProfiles.setState({ others: rest, ...(guest === id ? { guest: null } : {}) });
}

export async function loadOther(id: string): Promise<OtherProfile | null> {
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  const session = profileSession, turn = Symbol();
  otherReads.set(id, turn);
  const [profile, lists, likes, played] = await Promise.all([
    askSync("GET", `/v1/home/profiles/${id}/docs/profile`),
    askSync("GET", `/v1/home/profiles/${id}/docs/playlists`),
    askSync("GET", `/v1/home/profiles/${id}/docs/likes`),
    askSync("GET", `/v1/home/profiles/${id}/listens?recent=20&top=60`),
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
  // Left the home while their lists were on the way: an answer from before that keeps nothing.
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

/** Into another person's world; the screen that shows it navigates there. */
export async function enterGuest(id: string): Promise<boolean> {
  const turn = ++visitTurn;
  // Their lists shut to this phone (a read lock): their screen shows who it is and asks for the password.
  const shutTo = useProfiles.getState().home?.profiles.find((p) => p.id === id && !p.self);
  if (shutTo?.locked) {
    useProfiles.setState((s) => ({ guest: id, others: { ...s.others, [id]: { id, profile: shutTo.profile, playlists: [], likes: [], played: { recent: [], top: [] }, at: 0 } } }));
    return true;
  }
  // Only somebody at home now, before and after their lists came: lists kept from before open no door that's shut.
  const kept = useProfiles.getState().others[id];
  const other = !atHomeNow(id) ? null : kept ?? (await loadOther(id));
  if (turn !== visitTurn) return false;
  if (!other || !atHomeNow(id)) {
    toast(T("Their profile can't be reached right now"));
    return false;
  }
  useProfiles.setState({ guest: id });
  if (Date.now() - other.at > 60_000) void loadOther(id);
  return true;
}

export function leaveGuest(): void {
  visitTurn++;
  useProfiles.setState({ guest: null });
}

/* ------------------------------------------------------------ protection (the user's pick A, 2026-11-30) */

/** This person's own protection, asked afresh (the edit sheet asks when it opens). */
export async function loadProtection(): Promise<ProtectView | null> {
  const session = profileSession;
  const turn = ++protectionTurn;
  const res = await askSync("GET", "/v1/protect");
  if (session !== profileSession || turn !== protectionTurn) return null;
  const view = res?.status === 200 ? readProtectView(res.body) : null;
  useProfiles.setState({ protection: view });
  return view;
}

/** A password for this person's lists, or none (null): kept on the service as a slow hash only. */
export async function setPassword(password: string | null): Promise<"ok" | "short" | "failed"> {
  if (password !== null && password.length < MIN_PASSWORD) return "short";
  const res = await askSync("PUT", "/v1/protect", { password });
  if (res?.status !== 200) return res?.status === 400 ? "short" : "failed";
  protectionTurn++; // A preceding read cannot replace this confirmed change.
  useProfiles.setState({ protection: readProtectView(res.body) });
  return "ok";
}

/** The read lock, and whether everybody at home may change this person's playlists. */
export async function setProtection(change: { readLock?: boolean; othersEdit?: boolean }): Promise<boolean> {
  const res = await askSync("PUT", "/v1/protect", change);
  if (res?.status !== 200) return false;
  protectionTurn++;
  useProfiles.setState({ protection: readProtectView(res.body) });
  return true;
}

/** Another person's device that was given the password loses its access. */
export async function takeBackAccess(grantId: string): Promise<boolean> {
  const res = await askSync("DELETE", `/v1/protect/grants/${grantId}`);
  if (res?.status !== 200) return false;
  protectionTurn++;
  useProfiles.setState({ protection: readProtectView(res.body) });
  return true;
}

export type UnlockResult = { ok: true } | { ok: false; why: "wrong" | "paused" | "none" | "failed"; tries?: number };

/** Another person's password given on this phone: it may look at and change their lists from now on, until they take that back. */
export async function unlockProfile(id: string, password: string, deviceName: string): Promise<UnlockResult> {
  const res = await askSync("POST", `/v1/home/profiles/${id}/unlock`, { password, name: deviceName });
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

/** What this phone was given of another person's lists, given back. */
export async function giveBackAccess(id: string): Promise<void> {
  await askSync("DELETE", `/v1/home/profiles/${id}/unlock`);
  await refreshHome();
}

/** One of another person's playlists changed, from here, on their document as it is (src/lib/profiles.ts editPlaylistDoc). */
export async function changeTheirPlaylist(id: string, playlistId: string, edit: PlaylistEdit): Promise<"ok" | "denied" | "gone" | "failed"> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const got = await askSync("GET", `/v1/home/profiles/${id}/docs/playlists`);
    if (got?.status === 403) return "denied";
    if (got?.status !== 200 || !got.body?.doc) return "failed";
    const raw = got.body.doc as Partial<PlaylistDoc>;
    const doc: PlaylistDoc = { playlists: Array.isArray(raw.playlists) ? raw.playlists : [], folders: Array.isArray(raw.folders) ? raw.folders : [], deletionSync: raw.deletionSync as PlaylistDoc["deletionSync"] };
    if (!doc.playlists.some((p) => p.id === playlistId)) return "gone";
    const next = editPlaylistDoc(doc, playlistId, edit);
    if (!next) return "ok";
    const put = await askSync("PUT", `/v1/home/profiles/${id}/docs/playlists`, { rev: got.body.rev, doc: next });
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

let finder: { tracks: Track[]; find: (wire: WireTrack) => Track | undefined } | null = null;
function findHere(wire: WireTrack): Track | undefined {
  const tracks = useLibrary.getState().data.tracks;
  if (finder?.tracks !== tracks) finder = { tracks, find: songFinder(tracks) };
  return finder.find(wire);
}

/** A song of another person's list as this phone plays it: its own copy when it has one. */
export function songHere(wire: WireTrack): Track {
  const found = findHere(wire);
  if (found) return found;
  // One this phone hasn't got whose id one of its own songs has too gets an id of its own (playlistSync.ts otherFileId).
  const clash = wire.id.startsWith("local:") && useLibrary.getState().byId.has(wire.id);
  return { thumb: "", ...wire, ...(clash ? { id: otherFileId(wire) } : {}) } as Track;
}

/** Whether a song of somebody else's plays on this phone. */
export const playsHere = (wire: WireTrack): boolean => !!findHere(wire);

/** Another person's playlist copied into this person's: songs this phone has are its own copies. */
export function copyPlaylist(list: WirePlaylist, owner: ProfileDoc): void {
  const lists = usePlaylists.getState();
  const taken = new Set(lists.playlists.map((p) => p.name.toLowerCase()));
  const name = taken.has(list.name.toLowerCase()) ? T("{name} (from {person})", { name: list.name, person: owner.name }) : list.name;
  // All songs and its picture in one go (Codex's review, 2026-11-30: one write per song, and the picture was lost).
  lists.create(name, list.tracks.map(songHere), list.cover);
  toast(T("Copied “{name}” to your playlists", { name }));
}

/** Mount once (App): the first profile, the service asked whether it keeps profiles, the home now and then. */
export function watchProfiles(deviceName: string): () => void {
  let closed = false;
  void readJson<ProfileDoc>(FILE).then((saved) => {
    if (closed) return;
    const own = readProfileDoc(saved);
    if (own) {
      if (!useProfiles.getState().own) useProfiles.setState({ own });
      else adoptIfNewer(own);
    }
    else if (!useProfiles.getState().own) {
      const name = nameFromDevice(deviceName);
      useProfiles.setState({ own: { name, color: DEFAULT_PROFILE_COLOR } });
    }
  });
  const look = (): void => {
    const sync = useSync.getState();
    const supported = sync.status === "connected" && !!sync.service?.features?.includes("profiles");
    // A service that keeps passwords and read locks too (2026-11-30): the edit sheet shows its part then.
    const protects = supported && !!sync.service?.features?.includes("protect");
    if (protects !== useProfiles.getState().protects) useProfiles.setState({ protects, ...(protects ? {} : { protection: null }) });
    if (supported === useProfiles.getState().supported) return;
    invalidateProfileSession();
    // Without the service nobody's lists are kept: the next look asks afresh, maybe of another home.
    useProfiles.setState({ supported, ...(supported ? {} : { home: null, guest: null, others: {} }) });
    if (supported) {
      const session = profileSession;
      void settleOwn().then(() => { if (!closed && session === profileSession) return refreshHome(); });
    }
  };
  look();
  const off = useSync.subscribe(look);
  const timer = setInterval(() => void refreshHome(), 60_000);
  return () => {
    closed = true;
    invalidateProfileSession();
    off();
    clearInterval(timer);
  };
}

/** After choosing "a profile of my own" when pairing: this phone's person is who it said. */
export function becameOwn(profile: { name: string; color: string }): void {
  keepOwn({ name: profile.name, color: profile.color, updatedAt: Date.now() });
}
