/** Shared room/queue/stream engine. Adapter transports use the versioned HTTP contract;
 * no Home Assistant runtime, MQTT broker or desktop UI is required here.
 * The HA adapter retains its existing persisted state and wire protocol.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { isIP } from "node:net";
import { recordHaReplay } from "./ha-replay.mjs";

const PAIR_MS = 10 * 60_000;
const PAIR_TRIES = 5;
const PAIR_PAUSE_MS = 5 * 60_000;
/** A song's ticket holds for its length and this long after it. */
const TICKET_EXTRA_MS = 60 * 60_000;
/** A ticket of a song that's over goes a minute later: a speaker may still read its last bytes. */
const TICKET_AFTER_MS = 60_000;
/** The integration counts as there while it asked within this. */
const SEEN_MS = 90_000;
/** As often as the apps say where they stand (src/lib/syncEngine.ts PRESENCE_EVERY_MS). */
const PRESENCE_EVERY_MS = 40_000;
/** A word for a speaker means now or not at all. */
const COMMAND_KEPT_MS = 60_000;
const MAX_OUTBOX = 200;
const MAX_WAIT_SEC = 30;
const MAX_TRACKS = 2000;
/** What the queue document holds of a long queue. */
const QUEUE_DOC_TRACKS = 500;
/** A speaker that hasn't started a song by then didn't. */
const START_GRACE_MS = 25_000;
/** Stopped this close to its end, a song finished. */
const END_SLACK_MS = 10_000;
/** Past a song's end by this and still said to be playing: on to the next one. */
const STUCK_MS = 20_000;
/** A speaker plays its buffer to the end after this service stopped: until then "playing" doesn't prove that its stream came back. */
const RESUME_KEPT_MS = 90_000;
/** A song that ended while the integration was away (Home Assistant started anew): the next one still comes this long after. */
const MISSED_END_MS = 3 * 60_000;
/** Back to the start of the song rather than the one before, from this far in (as the apps do). */
const RESTART_FROM_MS = 3000;
const DEFAULT_START_VOLUME = 0.25;
const DEFAULT_MAX_VOLUME = 0.7;
/** A song on this Jellyfin server (src/lib/jellyfinItem.ts): only those can play from here. */
const JELLYFIN_SONG = /^jf:([A-Za-z0-9-]{32,36})$/;
const JELLYFIN_TIMEOUT_MS = 10_000;
const MAX_SEARCH = 25;
/** The server's whole song list, for the songs devices name by their own ids: read again on use after this. */
const LIBRARY_MS = 15 * 60_000;
const LIBRARY_TIMEOUT_MS = 60_000;
const LIBRARY_PAGE = 2000;
const LIBRARY_MAX = 200_000;

const text = (v, max) => (typeof v === "string" ? v.slice(0, max).trim() : "");
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");
const newQueueId = () => `ha${Date.now()}${randomBytes(3).toString("hex")}`;

/** What started music from the adapter's side, as its integration says it: shown in the apps' "Recently from Home Assistant". */
const VIA_KINDS = ["voice", "automation", "script", "dashboard", "other"];
const MAX_LOG = 30;
function readVia(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const name = text(raw.name, 80);
  const said = text(raw.said, 200);
  return { kind: VIA_KINDS.includes(raw.kind) ? raw.kind : "other", ...(name ? { name } : {}), ...(said ? { said } : {}) };
}
/** The adapter's areas (Home Assistant's rooms), also those with no speaker yet. */
const readAreas = (raw) => [...new Set((Array.isArray(raw) ? raw : []).map((a) => text(a, 80)).filter(Boolean))].slice(0, 50);

/** Words as they're compared: small letters, no accents, no punctuation. */
export const plain = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const ARTICLE = /^(?:den|die|das|der|dem|meinen|meine|mein|unseren|unsere|unser|the|my|our|a|an|ein|eine|einen)\s+/;
/** What somebody asked for, without "den", "my" or a "mix" at its end: "den Morgen-Mix" is "morgen". */
const asked = (s) => {
  let q = plain(s);
  for (let i = 0; i < 2; i++) q = q.replace(ARTICLE, "");
  return q.replace(/\s*(?:mix|playlist|liste)$/, "").trim();
};
const LIKED = /^(?:lieblingssongs|lieblingslieder|lieblingstitel|favoriten|liked|liked songs|favorites|favourites|gelikte songs|meine lieblingssongs)$/;
/** A part of the day, as the mix of the moment is named ("Samstag Morgen"): "Morgen-Mix" asks for that mix. */
const MOMENT = /^(?:(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+)?(?:morgen|mittag|mittags|nachmittag|nachmittags|abend|abends|nacht|morning|midday|afternoon|evening|night|moment)$/;

/** How well a name fits what was asked: 3 the same, 2 it starts so, 1 one holds the other, 0 not at all. */
function fit(name, q) {
  const n = asked(name);
  if (!n || !q) return 0;
  if (n === q) return 3;
  if (n.startsWith(`${q} `) || q.startsWith(`${n} `)) return 2;
  if (` ${n} `.includes(` ${q} `) || ` ${q} `.includes(` ${n} `)) return 1;
  return 0;
}

/*
 * The same recording in two places, as src/lib/duplicates.ts finds it: a computer's local copy (or a Navidrome
 * song) of a song the Jellyfin server has too plays from the server in a room. Title and lead artist folded
 * alike, the albums agree (or one has none), the lengths within a few seconds, and two track numbers of one
 * album never meet.
 */
const DURATION_TOLERANCE_SEC = 3;
const foldTag = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const titleKey = (title) =>
  foldTag(
    String(title ?? "")
      .replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi, "")
      .replace(/\s+(?:feat\.?|ft\.?|featuring)\s.*$/i, "")
  );
const artistKey = (t) => foldTag(String(t.artist ?? "").split(/\s*(?:,|;|\s\/\s| feat\.? | ft\.? | featuring )\s*/i)[0] || t.albumArtist);
const albumKey = (t) => {
  const album = foldTag(t.album);
  return album === "unknown album" ? "" : album;
};
export const songIdentity = (t) => `${titleKey(t.title)}|${artistKey(t)}`;
export function sameRecording(a, b) {
  const albumA = albumKey(a);
  const albumB = albumKey(b);
  if (albumA && albumB && albumA !== albumB) return false;
  const lengthsKnown = a.duration > 0 && b.duration > 0;
  if (lengthsKnown && Math.abs(a.duration - b.duration) > DURATION_TOLERANCE_SEC) return false;
  // Without an album on one side, only a matching length ties them together.
  if ((!albumA || !albumB) && !lengthsKnown) return false;
  if (albumA && albumA === albumB && a.trackNo && b.trackNo) {
    if (a.trackNo !== b.trackNo || (a.discNo ?? 1) !== (b.discNo ?? 1)) return false;
  }
  return true;
}

/** An address on the home network (or this machine): never one from outside. */
export function privateAddress(raw) {
  let ip = String(raw ?? "").trim().toLowerCase();
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (!isIP(ip)) return false;
  if (ip === "::1") return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
  }
  return /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip);
}

/**
 * Whether a request comes from the home network: not through Cloudflare's tunnel (its headers), and every
 * address it passed is a private one (a proxy in between says who asked).
 */
export function fromHomeNetwork(req) {
  const h = req.headers ?? {};
  if (h["cf-ray"] || h["cf-connecting-ip"] || h["cf-ipcountry"] || /cloudflare/i.test(String(h["cdn-loop"] ?? ""))) return false;
  const forwarded = String(h["x-forwarded-for"] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const real = typeof h["x-real-ip"] === "string" ? [h["x-real-ip"]] : [];
  const standard=[];
  if(h.forwarded!==undefined){
    for(const entry of String(h.forwarded).split(',')){
      const match=/(?:^|;)\s*for=("[^"]*"|[^;\s]+)/i.exec(entry);
      if(!match)return false;
      let address=match[1].replace(/^"|"$/g,'');
      const ipv6=/^\[([^\]]+)\](?::\d+)?$/.exec(address);
      if(ipv6)address=ipv6[1];else if(/^\d+\.\d+\.\d+\.\d+:\d+$/.test(address))address=address.slice(0,address.lastIndexOf(':'));
      standard.push(address);
    }
  }
  return [...forwarded, ...real, ...standard, req.socket?.remoteAddress].every(privateAddress);
}

/** An address speakers can reach this service at: on the home network, never this machine's own. */
function homeBase(raw) {
  try {
    const url = new URL(String(raw));
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") return null;
    const named = !/^[\d.]+$/.test(host) && !host.includes(":");
    if (named ? host.includes(".") && !/\.(?:local|lan|home|internal|fritz\.box|home\.arpa)$/.test(host) : !privateAddress(host)) return null;
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** A song as it's kept and sent: only what the apps' WireTrack has (src/lib/playlistSync.ts). */
function cleanTrack(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string") return null;
  if (!JELLYFIN_SONG.test(raw.id) || raw.src) return null;
  const track = { id: raw.id, title: text(raw.title, 300) || "?", artist: text(raw.artist, 300), duration: finite(raw.duration) ? Math.max(0, raw.duration) : 0 };
  for (const field of ["album", "albumId", "albumArtist", "genre"]) if (typeof raw[field] === "string" && raw[field]) track[field] = raw[field].slice(0, 300);
  for (const field of ["year", "trackNo", "discNo"]) if (finite(raw[field])) track[field] = raw[field];
  if (raw.source === "jellyfin") track.source = "jellyfin";
  return track;
}

const itemOf = (track) => JELLYFIN_SONG.exec(track?.id ?? "")?.[1] ?? null;

/** Where a playback note's song stands in a list (the apps' PlaybackNote, QueueDoc). */
function placeIn(tracks, note, from) {
  const at = finite(note.place) ? note.place - (finite(from) ? from : 0) : -1;
  if (tracks[at]?.id === note.track.id) return at;
  const found = tracks.findIndex((t) => t?.id === note.track.id);
  return found >= 0 ? found : 0;
}

const readNote = (doc) => (doc && typeof doc === "object" && typeof doc.device?.id === "string" && finite(doc.at) && typeof doc.track?.id === "string" ? doc : null);

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A song from Jellyfin's answer, as the apps know it. */
function trackOfItem(item) {
  if (!item?.Id || item.Type !== "Audio") return null;
  const artists = Array.isArray(item.Artists) ? item.Artists.filter((a) => typeof a === "string") : [];
  return cleanTrack({
    id: `jf:${item.Id}`,
    title: item.Name,
    artist: artists.join(", ") || item.AlbumArtist || "",
    duration: Math.round((Number(item.RunTimeTicks) || 0) / 10_000_000),
    album: item.Album,
    albumId: item.AlbumId ? String(item.AlbumId) : undefined,
    albumArtist: item.AlbumArtist,
    year: item.ProductionYear,
    trackNo: item.IndexNumber,
    discNo: item.ParentIndexNumber,
    source: "jellyfin",
  });
}

/** What's kept, read safely: anything unexpected is left out. */
function readState(raw, ENTITY, adapterName) {
  const r = raw && typeof raw === "object" ? raw : {};
  const l = r.link && typeof r.link === "object" ? r.link : null;
  const link =
    l && /^[a-f0-9]{64}$/.test(String(l.keyHash)) && /^[a-f0-9]{32}$/.test(String(l.owner))
      ? {
          keyHash: l.keyHash,
          owner: l.owner,
          pairedAt: finite(l.pairedAt) ? l.pairedAt : 0,
          name: text(l.name, 80) || adapterName,
          ...(typeof l.jellyfinKey === "string" && /^[A-Za-z0-9]{16,128}$/.test(l.jellyfinKey) ? { jellyfinKey: l.jellyfinKey } : {}),
          ...(homeBase(l.base) ? { base: homeBase(l.base) } : {}),
          ...(text(l.version, 40) ? { version: text(l.version, 40) } : {}),
          ...(text(l.haVersion, 40) ? { haVersion: text(l.haVersion, 40) } : {}),
          ...(readAreas(l.areas).length ? { areas: readAreas(l.areas) } : {}),
        }
      : null;
  const players = Object.create(null);
  for (const [entity, p] of Object.entries(r.players && typeof r.players === "object" ? r.players : {})) {
    if (!ENTITY.test(entity) || !p || typeof p !== "object") continue;
    players[entity] = readPlayer(p);
  }
  const rooms = Object.create(null);
  for (const [entity, room] of Object.entries(r.rooms && typeof r.rooms === "object" ? r.rooms : {})) {
    if (!ENTITY.test(entity) || !room || typeof room !== "object" || !/^[a-f0-9]{32}$/.test(String(room.owner))) continue;
    const tracks = (Array.isArray(room.tracks) ? room.tracks : []).map(cleanTrack).filter(Boolean).slice(0, MAX_TRACKS);
    if (!tracks.length) continue;
    const ticket = room.ticket && typeof room.ticket === "object" && /^[A-Za-z0-9_-]{16,64}$/.test(String(room.ticket.id)) && finite(room.ticket.until) ? room.ticket : null;
    rooms[entity] = {
      owner: room.owner,
      queueId: text(room.queueId, 80) || newQueueId(),
      ...(text(room.context, 200) ? { context: text(room.context, 200) } : {}),
      tracks,
      index: clamp(Math.floor(Number(room.index) || 0), 0, tracks.length - 1),
      shuffle: room.shuffle === true,
      repeat: ["off", "all", "one"].includes(room.repeat) ? room.repeat : "off",
      unshuffled: Array.isArray(room.unshuffled) ? room.unshuffled.map(cleanTrack).filter(Boolean).slice(0, MAX_TRACKS) : null,
      active: room.active === true,
      playing: room.active === true && room.playing === true,
      positionMs: finite(room.positionMs) ? Math.max(0, room.positionMs) : 0,
      positionAt: finite(room.positionAt) ? room.positionAt : Date.now(),
      songAt: finite(room.songAt) ? room.songAt : Date.now(),
      counted: room.counted === true,
      heardMs:finite(room.heardMs)?room.heardMs:0,heardAt:Date.now(),audible:false,
      ...(ticket ? { ticket: { id: ticket.id, owner: room.owner, item: String(ticket.item ?? ""), until: ticket.until, startMs: finite(ticket.startMs) ? ticket.startMs : 0, format: ticket.format === "mp3" ? "mp3" : "original", ...(ticket.album ? { album: String(ticket.album) } : {}) } } : {}),
      ...(text(room.by, 20) ? { by: text(room.by, 20) } : {}),
      ...(finite(room.startedAt) ? { startedAt: room.startedAt } : {}),
      ...(readVia(room.via) ? { via: readVia(room.via) } : {}),
    };
  }
  const clients = Object.create(null);
  if (link) for (const [id, c] of Object.entries(r.clients ?? {})) {
    if (!/^[a-f0-9]{16}$/.test(id) || !/^[a-f0-9]{64}$/.test(c?.keyHash)) continue;
    clients[id] = { keyHash: c.keyHash, name: text(c.name, 80), scopes: [...new Set((Array.isArray(c.scopes) ? c.scopes : []).filter(v => ["read", "control"].includes(v)))] };
  }
  const log = link
    ? (Array.isArray(r.log) ? r.log : [])
        .filter((e) => e && typeof e === "object" && finite(e.at) && ENTITY.test(String(e.entity)) && readVia(e.via))
        .map((e) => ({ at: e.at, entity: e.entity, room: text(e.room, 170), what: text(e.what, 200), via: readVia(e.via) }))
        .slice(-MAX_LOG)
    : [];
  return { link, players, rooms, clients, log };
}

function readPlayer(p) {
  // Kept to a tenth of a percent: a slider's steps add up to 0.6799999999999999 otherwise.
  const level = (v, fallback) => (finite(v) ? Math.round(clamp(v, 0, 1) * 1000) / 1000 : fallback);
  const maxVolume = level(p.maxVolume, DEFAULT_MAX_VOLUME);
  return {
    name: text(p.name, 80),
    ...(text(p.label, 80) ? { label: text(p.label, 80) } : {}),
    area: text(p.area, 80),
    features: Array.isArray(p.features) ? p.features.filter((f) => typeof f === "string").slice(0, 20).map((f) => f.slice(0, 40)) : [],
    on: p.on === true,
    startVolume: Math.min(level(p.startVolume, DEFAULT_START_VOLUME), maxVolume),
    maxVolume,
    format: p.format === "mp3" ? "mp3" : "original",
    gone: p.gone === true,
  };
}

/**
 * The bridge. `core` is what it needs of the service around it (server.mjs createSyncHandler): who asks, each
 * person's documents, devices, commands and plays, and the ways it answers.
 */
export function createPlaybackCore({ dataDir, jellyfinUrl, core, adapter }) {
  const { id, name: adapterName, route: apiRoot, roomPrefix: ROOM, playerPattern: ENTITY, stateFile } = adapter;
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(id) || !/^\/v1\/[a-z0-9/-]+$/.test(apiRoot) ||
      !/^[a-z][a-z0-9.-]{0,47}\.$/.test(ROOM) || !/^[a-z0-9.-]+\.json$/.test(stateFile) || !(ENTITY instanceof RegExp)) {
    throw new TypeError("Invalid playback adapter configuration");
  }
  const LISTEN_DEVICE = { id: id === "ha" ? "ha" : `smart.${id}`, name: adapterName };
  const { HttpError, send, readBody } = core;
  const jellyfin = String(jellyfinUrl ?? "").replace(/\/+$/, "");
  const file = path.join(dataDir, stateFile);
  /** { link, players, rooms }, read once */
  let state = null;
  let loading = null;
  let saving = Promise.resolve();
  /** The code the integration links with: one at a time, in memory only. */
  let pending = null;
  const fails = { count: 0, until: 0 };
  /** entity → what the integration said last of that speaker */
  const live = new Map();
  /** words for the integration, numbered on from the moment this service started (so a restart never repeats a number) */
  let outbox = [];
  const receipts = new Map();
  const requests = new Map();
  const actions = ["playList", "takeOver", "play", "pause", "stop", "next", "previous", "seek", "jump", "enqueue", "branchOff", "setUpcoming", "shuffle", "repeat", "volume"];
  function pruneReceipts() {
    const now = Date.now();
    for (const receipt of receipts.values()) if (receipt.state === "pending" && receipt.at + COMMAND_KEPT_MS <= now) receipt.state = "expired";
    while (receipts.size > MAX_OUTBOX * 2) receipts.delete(receipts.keys().next().value);
    for (const [key, request] of requests) if (request.at + COMMAND_KEPT_MS <= now) requests.delete(key);
  }
  let seq = Date.now();
  const waiters = new Set();
  const eventWaiters = new Set();
  const eventEpoch = randomBytes(8).toString("hex");
  let eventRevision = 0;
  const revision = () => `${eventEpoch}:${eventRevision}`;
  function notifyChange() {
    eventRevision++;
    for (const wake of [...eventWaiters]) wake();
  }
  /** ticket id → { owner, item, until, startMs, format, album } */
  const tickets = new Map();
  /** when the integration last asked */
  let seenAt = 0;
  /** when this service read its rooms */
  let loadedAt = 0;
  /** one change of a room at a time */
  const chains = new Map();
  /** a song that should be over by now, looked at again */
  const stuckTimers = new Map();
  let ticker = null;
  /** the server's songs by identity: { owner, at, byIdentity }, and the read under way */
  let library = null;
  let libraryLoading = null;

  async function load() {
    if (state) return state;
    if (!loading) {
      loading = (async () => {
        let next;
        try {
          next = readState(JSON.parse(await readFile(file, "utf8")), ENTITY, adapterName);
        } catch (err) {
          if (err.code !== "ENOENT") console.error("[ha] unreadable state, starting without a link:", err.message);
          next = readState(null, ENTITY, adapterName);
        }
        for (const [entity, room] of Object.entries(next.rooms)) {
          if (room.ticket) tickets.set(room.ticket.id, room.ticket);
          // Playing when this service stopped: the speaker lost its stream with it, and it goes on from there, up to a
          // moment after its song would have ended. After a long outage nothing starts by itself in the middle of the night.
          if (room.playing) room.resume = room.positionAt + Math.max(0, (room.tracks[room.index]?.duration ?? 0) * 1000 - room.positionMs) + MISSED_END_MS;
          next.rooms[entity] = room;
        }
        state = next;
        loadedAt = Date.now();
        return state;
      })();
    }
    return loading;
  }

  function save() {
    const snapshot = JSON.parse(JSON.stringify(state, (key, value) => (key === "resume" || key === "started" || key === "sentAt" || key === "word" ? undefined : value)));
    // Where a playing song stands now, not where its speaker last said: after a restart it goes on from there.
    for (const [entity, room] of Object.entries(state.rooms)) if (room.active && room.playing) Object.assign(snapshot.rooms[entity], { positionMs: Math.round(positionOf(room)), positionAt: Date.now() });
    const run = saving.then(() => core.writeAtomic(file, snapshot)).then(notifyChange);
    saving = run.catch((err) => console.error("[ha] state not written:", err.message));
    return run;
  }

  /** One change of a room at a time: a word, a speaker's news and the clock never cross. */
  function inRoom(entity, run) {
    const before = chains.get(entity) ?? Promise.resolve();
    const next = before.then(run, run);
    const kept = next.catch((err) => {
      if (!(err instanceof HttpError)) console.error(`[playback:${id}] ${entity}:`, err?.message ?? err);
    });
    chains.set(entity, kept);
    kept.then(() => {
      if (chains.get(entity) === kept) chains.delete(entity);
    });
    return next;
  }

  const roomIdOf = (entity) => {
    const id = ROOM + entity;
    return id.length <= 80 ? id : ROOM + sha256(entity).slice(0, 40);
  };
  const entityOf = (roomId) => {
    if (typeof roomId !== "string" || !roomId.startsWith(ROOM)) return null;
    const rest = roomId.slice(ROOM.length);
    if (ENTITY.test(rest)) return rest;
    return Object.keys(state?.players ?? {}).find((entity) => roomIdOf(entity) === roomId) ?? null;
  };
  const there = () => Date.now() - seenAt < SEEN_MS;
  const playerName = (p, entity) => p?.label || p?.name || (id === "ha" ? entity.slice("media_player.".length) : entity).replace(/_/g, " ");
  const roomName = (entity) => {
    const p = state.players[entity];
    const name = playerName(p, entity);
    return p?.area ? `${p.area} · ${name}` : name;
  };

  /** Where a room's song stands now (ms). */
  function positionOf(room) {
    const track = room.tracks[room.index];
    const at = room.positionMs + (room.playing && room.audible && there() ? Math.max(0, Date.now() - room.positionAt) : 0);
    const end = (track?.duration ?? 0) * 1000;
    return end > 0 ? Math.min(at, end) : at;
  }

  /* ------------------------------------------------------------------ the integration's words */

  /** A word for the integration; a newer play or stop of the same speaker makes its older ones moot. */
  function tell(command) {
    const now = Date.now();
    if (command.type === "play" || command.type === "stop") {
      for (const c of outbox) if (c.entity === command.entity && c.type !== "volume") {
        const receipt = receipts.get(c.n);
        if (receipt?.state === "pending") receipt.state = "superseded";
      }
      outbox = outbox.filter((c) => c.entity !== command.entity || c.type === "volume");
    }
    seq = Math.max(seq + 1, now);
    outbox.push({ n: seq, at: now, ...command });
    receipts.set(seq, { n: seq, entity: command.entity, type: command.type, at: now, state: "pending" });
    pruneReceipts();
    outbox = outbox.filter((c) => now - c.at <= COMMAND_KEPT_MS).slice(-MAX_OUTBOX);
    const n = seq;
    for (const wake of [...waiters]) wake();
    notifyChange();
    return n;
  }

  /** Its song is on the way to the speaker: the integration hasn't said yet that it handed it over. */
  function awaitsPlay(entity) {
    pruneReceipts();
    return [...receipts.values()].some((r) => r.entity === entity && r.type === "play" && r.state === "pending");
  }

  function commandsSince(res, since, waitSec) {
    const link=state.link;
    const now = Date.now();
    // A number from before this service started anew (or another clock): everything still waiting.
    const from = since > seq ? 0 : since;
    outbox = outbox.filter((c) => c.n > from && now - c.at <= COMMAND_KEPT_MS);
    if (outbox.length || waitSec <= 0) return send(res, 200, { seq, commands: outbox });
    let timer = null;
    const finish = () => {
      clearTimeout(timer);
      waiters.delete(wake);
    };
    const wake = () => {
      finish();
      if (!res.writableEnded && !res.destroyed) {
        if(state.link!==link)return send(res,401,{error:'This integration was unlinked'});
        send(res, 200, { seq, commands: outbox.filter((c) => c.n > from) });
      }
    };
    timer = setTimeout(wake, waitSec * 1000);
    waiters.add(wake);
    res.on("close", finish);
  }

  /* ------------------------------------------------------------------ tickets */

  function makeTicket(owner, track, format, startMs = 0) {
    const now = Date.now();
    for (const [id, t] of tickets) if (t.until < now) tickets.delete(id);
    const ticket = {
      id: randomBytes(18).toString("base64url"),
      owner,
      item: itemOf(track),
      until: now + Math.max(0, (track.duration || 0) * 1000 - startMs) + TICKET_EXTRA_MS,
      startMs: Math.max(0, Math.round(startMs)),
      format: format === "mp3" ? "mp3" : "original",
      ...(track.albumId ? { album: track.albumId } : {}),
    };
    tickets.set(ticket.id, ticket);
    return ticket;
  }

  /** The ticket of a song that's over: a minute more, for the last bytes a speaker may still read. */
  function retire(ticket) {
    if (!ticket) return;
    const kept = tickets.get(ticket.id);
    if (kept) kept.until = Math.min(kept.until, Date.now() + TICKET_AFTER_MS);
  }

  const base = () => state.link?.base ?? null;
  const streamUrl = (ticket) => `${base()}${apiRoot}/stream/${ticket.id}${ticket.startMs > 0 || ticket.format === "mp3" ? ".mp3" : ""}`;
  const coverUrl = (ticket) => `${base()}${apiRoot}/cover/${ticket.id}`;

  async function askJellyfin(pathname, init = {}) {
    const headers = { Accept: "application/json", ...(init.headers ?? {}) };
    if (state.link?.jellyfinKey) headers.Authorization = `MediaBrowser Token="${state.link.jellyfinKey}"`;
    try {
      return await fetch(`${jellyfin}${pathname}`, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(JELLYFIN_TIMEOUT_MS) });
    } catch {
      throw new HttpError(503, "Jellyfin does not answer");
    }
  }

  /** One song (or its picture) for a speaker, straight from Jellyfin. */
  async function stream(req, res, ticketId, cover) {
    await load();
    const t = tickets.get(ticketId);
    if (!t || t.until < Date.now() || !t.item) throw new HttpError(404, "No such song now");
    if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Method not allowed");
    const transcoded = !cover && (t.startMs > 0 || t.format === "mp3");
    const target = cover
      ? `/Items/${t.item}/Images/Primary?fillHeight=600&fillWidth=600&quality=90`
      : transcoded
        ? `/Audio/${t.item}/stream.mp3?static=false&audioCodec=mp3&audioBitRate=320000${t.startMs > 0 ? `&startTimeTicks=${t.startMs * 10_000}` : ""}`
        : `/Audio/${t.item}/stream?static=true`;
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    const headers = { Accept: "*/*" };
    // A song from its middle is made as it goes: it has no bytes to jump to.
    if (!cover && !transcoded && typeof req.headers.range === "string") headers.Range = req.headers.range;
    let up = await askJellyfin(target, { method: req.method === "HEAD" ? "HEAD" : "GET", headers, signal: controller.signal });
    if (cover && up.status === 404 && t.album) up = await askJellyfin(`/Items/${t.album}/Images/Primary?fillHeight=600&fillWidth=600&quality=90`, { method: req.method === "HEAD" ? "HEAD" : "GET", signal: controller.signal });
    const out = {};
    for (const name of ["content-type", "content-length", "accept-ranges", "content-range", "last-modified", "etag", "cache-control"]) {
      const value = up.headers.get(name);
      if (value) out[name] = value;
    }
    res.writeHead(up.status, out);
    if (req.method === "HEAD" || !up.body) return res.end();
    Readable.fromWeb(up.body)
      .on("error", () => res.destroy())
      .pipe(res);
  }

  /* ------------------------------------------------------------------ what the rooms say */

  function presenceDoc(entity) {
    const p = state.players[entity];
    const room = state.rooms[entity];
    const heard = live.get(entity);
    const active = !!room?.active;
    const track = active ? (room.tracks[room.index] ?? null) : null;
    const max = p.maxVolume || 1;
    return {
      name: roomName(entity),
      kind: "room",
      playing: active && room.playing,
      positionMs: active ? Math.round(positionOf(room)) : 0,
      durationMs: track ? Math.round((track.duration || 0) * 1000) : 0,
      track,
      ...(active ? { queueId: room.queueId, shuffle: room.shuffle, repeat: room.repeat, ...(room.context ? { context: room.context } : {}) } : {}),
      // The slider's whole way is what this speaker may get: its highest volume is the top.
      ...(finite(heard?.volume) ? { volume: Math.round(clamp(heard.volume / max, 0, 1) * 1000) / 1000 } : {}),
      abilities: ["lists", "kept", "handover"],
      room: { area: p.area, player: playerName(p, entity), entity, state: heard?.state ?? "unknown", ...(room?.by && active ? { by: room.by } : {}) },
    };
  }

  /** The rooms' presence, as the owner's devices; while the integration is away they fade from the apps' lists by themselves. */
  async function sayRooms() {
    notifyChange();
    if (!state.link || !there()) return;
    const link=state.link;
    const docs = {};
    for (const [entity, p] of Object.entries(state.players)) if (p.on && !p.gone) docs[roomIdOf(entity)] = presenceDoc(entity);
    if (!Object.keys(docs).length) return;
    const user=await core.userState(link.owner);
    if(state.link!==link)return;
    await core.writeDevices(user, docs);
  }

  async function forgetRooms(owner, entities) {
    if (!owner || !entities.length) return;
    await core.writeDevices(await core.userState(owner), Object.fromEntries(entities.map((entity) => [roomIdOf(entity), null])));
  }

  /** Where the room stands, in the documents every device goes by; the list too when it's a new one. */
  async function sayPlayback(entity, room, withQueue) {
    const link=state.link;
    if(!link||room.owner!==link.owner||state.rooms[entity]!==room)return;
    const track = room.tracks[room.index];
    if (!track) return;
    const user = await core.userState(room.owner);
    if(state.link!==link||state.rooms[entity]!==room)return;
    const context = room.context ? { context: room.context } : {};
    if (withQueue) {
      const from = room.tracks.length > QUEUE_DOC_TRACKS ? clamp(room.index - 50, 0, room.tracks.length - QUEUE_DOC_TRACKS) : 0;
      await core.write(user, "queue", undefined, { id: room.queueId, tracks: room.tracks.slice(from, from + QUEUE_DOC_TRACKS), from, total: room.tracks.length, ...context });
    }
    await core.write(user, "position", undefined, {
      device: { id: roomIdOf(entity), name: roomName(entity) },
      at: Date.now(),
      playing: room.playing,
      positionMs: Math.round(positionOf(room)),
      track,
      queueId: room.queueId,
      place: room.index,
      shuffle: room.shuffle,
      repeat: room.repeat,
      ...context,
    });
  }

  /** Said everywhere: the presence at once, the shared documents too when the room is the one playing. */
  async function say(entity, room, withQueue = false) {
    await save();
    await sayRooms().catch((err) => console.error("[ha] presence not written:", err.message));
    if (room?.active) await sayPlayback(entity, room, withQueue).catch((err) => console.error("[ha] playback not written:", err.message));
  }

  /* ------------------------------------------------------------------ playing */

  const dueMs = (track) => Math.min(240_000, Math.max(30_000, ((track?.duration || 0) * 1000) / 2));
  const endingRooms = new WeakMap();
  const countingRooms = new WeakMap();
  function freezeRooms() {
    const rooms = Object.entries(state.rooms), at = Date.now(), connected = there();
    for (const [, room] of rooms) endingRooms.set(room, { at, audible: !!(room.audible && room.playing && connected) });
    return rooms;
  }
  async function flushRooms(rooms) {
    // Serialize counting independently of commands that may await a slow
    // catalog. Revocation must not wait for those commands to finish.
    await Promise.all(rooms.map(([, room]) => countIfDue(room)));
  }

  /** A play for the shared history, once the song played long enough (the apps' rule: half, 30 s at least, 4 minutes at most). */
  function countIfDue(room) {
    const task = (countingRooms.get(room) ?? Promise.resolve()).catch(() => undefined).then(() => countInterval(room));
    countingRooms.set(room, task);
    return task.finally(() => { if (countingRooms.get(room) === task) countingRooms.delete(room); });
  }
  async function countInterval(room) {
    const track = room.tracks[room.index];
    if(!track)return;
    const ending=endingRooms.get(room),now=ending?.at??Date.now(),since=room.heardAt??now;
    const remaining=track.duration>0?Math.max(0,track.duration*1000-room.positionMs-Math.max(0,since-room.positionAt)):Infinity;
    const elapsed=(ending?.audible??(room.audible&&room.playing&&there()))?Math.min(remaining,Math.max(0,now-since)):0;
    if(elapsed){await recordHaReplay(core,room.owner,track,elapsed,now,{device:LISTEN_DEVICE});room.heardMs=(room.heardMs??0)+elapsed;room.heardAt=now;await save();}
    else room.heardAt=now;
    if(room.counted||(room.heardMs??0)<dueMs(track))return;
    const listen = { at: room.songAt, id: track.id, title: track.title, artist: track.artist, ms: Math.round((track.duration||0)*1000), ...(track.album ? { album: track.album } : {}) };
    try {
      await core.appendListens(await core.userState(room.owner), LISTEN_DEVICE, [listen]);
      await recordHaReplay(core,room.owner,track,0,now,{play:true,device:LISTEN_DEVICE});room.counted=true;await save();
    } catch (err) {
      room.counted = false;
      console.error("[ha] a play wasn't counted:", err.message);
    }
  }

  function watchEnd(entity, room) {
    clearTimeout(stuckTimers.get(entity));
    stuckTimers.delete(entity);
    const track = room.tracks[room.index];
    if (room.playing && !room.started && room.word) return watchStart(entity, room);
    if (!room.playing || !room.audible || !there() || !track?.duration) return;
    const left = track.duration * 1000 - positionOf(room) + STUCK_MS;
    const timer = setTimeout(() => {
      stuckTimers.delete(entity);
      void inRoom(entity, async () => {
        const now = state.rooms[entity];
        if (now !== room || !room.playing || !room.audible || !there() || room.tracks[room.index] !== track) return;
        if (positionOf(room) < track.duration * 1000) return watchEnd(entity, room);
        await advance(entity, room, "finished");
      });
    }, Math.max(1000, left));
    timer.unref?.();
    stuckTimers.set(entity, timer);
  }

  /** The speaker took its song and stays silent, and says nothing more about it: the room doesn't count as playing for ever. */
  function watchStart(entity, room) {
    const word = room.word;
    const timer = setTimeout(() => {
      stuckTimers.delete(entity);
      void inRoom(entity, async () => {
        if (state.rooms[entity] !== room || !room.playing || room.started || room.word !== word || !there()) return;
        // Still being switched on, or still taking the song: looked at again.
        if (awaitsPlay(entity)) return watchStart(entity, room);
        const last = live.get(entity);
        if (last && last.state !== "playing" && last.state !== "buffering") await heard({ entity, state: last.state, at: Date.now() });
      });
    }, START_GRACE_MS + 1000);
    timer.unref?.();
    stuckTimers.set(entity, timer);
  }

  /** A song the speaker didn't take (it's unplugged, it can't play the file): the room stops there, with the reason. */
  async function refused(receipt) {
    const { entity } = receipt;
    const room = state.rooms[entity];
    if (!state.players[entity]?.on || !room?.active || !room.playing || room.started || room.word !== receipt.n) return;
    live.set(entity, { ...(live.get(entity) ?? { entity, state: "unknown", at: Date.now() }), error: receipt.error });
    room.positionMs = positionOf(room);
    room.positionAt = Date.now();
    room.playing = false;
    room.audible = false;
    watchEnd(entity, room);
    await say(entity, room);
  }

  /** The room's song, sent to its speaker from `positionMs` on. */
  function playCurrent(entity, room, positionMs = 0) {
    const track = room.tracks[room.index];
    const p = state.players[entity];
    const end = (track.duration || 0) * 1000;
    const from = end > 0 ? clamp(positionMs, 0, Math.max(0, end - 1000)) : Math.max(0, positionMs);
    // From less than a few seconds in, from the start: the whole file, with nothing made on the way.
    const start = from >= 3000 ? from : 0;
    retire(room.ticket);
    const ticket = makeTicket(room.owner, track, p?.format, start);
    room.ticket = ticket;
    room.active = true;
    room.playing = true;
    room.started = false;
    delete room.resume;
    room.audible=false;room.heardAt=Date.now();
    room.sentAt = Date.now();
    room.positionMs = start;
    room.positionAt = Date.now();
    if (start === 0) {
      room.songAt = Date.now();
      room.counted = false;
      room.heardMs=0;
    }
    room.word = tell({
      type: "play",
      entity,
      url: streamUrl(ticket),
      cover: coverUrl(ticket),
      title: track.title,
      artist: track.artist,
      ...(track.album ? { album: track.album } : {}),
      durationMs: Math.round(end),
      positionMs: start,
      contentType: start > 0 || ticket.format === "mp3" ? "audio/mpeg" : "music",
    });
    watchEnd(entity, room);
  }

  /** On to the next song: finished by itself (repeat one plays it again), or asked for. */
  async function advance(entity, room, how, authorized = () => {}) {
    await countIfDue(room);
    authorized();
    if(state.rooms[entity]!==room||state.link?.owner!==room.owner)return;
    let next = how === "finished" && room.repeat === "one" ? room.index : room.index + 1;
    if (next >= room.tracks.length) {
      if (room.repeat !== "all") {
        // The list is over: the room stops at its last song.
        room.playing = false;
        room.positionMs = 0;
        room.positionAt = Date.now();
        retire(room.ticket);
        if (how !== "finished") tell({ type: "stop", entity });
        watchEnd(entity, room);
        return say(entity, room);
      }
      next = 0;
    }
    room.index = next;
    playCurrent(entity, room, 0);
    await say(entity, room);
  }

  function pause(entity, room) {
    if (!room?.active || !room.playing) return false;
    room.positionMs = positionOf(room);
    room.positionAt = Date.now();
    room.playing = false;
    room.audible=false;
    tell({ type: "pause", entity });
    watchEnd(entity, room);
    return true;
  }

  function resume(entity, room) {
    if (!room) return false;
    if (room.active && room.playing) return false;
    const heard = live.get(entity);
    const holding = room.active && heard?.state === "paused" && !heard.foreign && !!room.ticket;
    if (holding) {
      room.playing = true;
      room.audible=false;room.heardAt=Date.now();
      room.positionAt = Date.now();
      tell({ type: "resume", entity });
      watchEnd(entity, room);
    } else playCurrent(entity, room, room.positionMs);
    return true;
  }

  /**
   * The music went elsewhere (one stream): this speaker stops, the list stays for a later "play".
   * `silent`: something else plays there already, and a word to stop would end that.
   */
  function stop(entity, room, silent = false) {
    if (!room?.active) return false;
    room.positionMs = positionOf(room);
    room.positionAt = Date.now();
    room.playing = false;
    room.active = false;
    room.audible=false;
    retire(room.ticket);
    if (silent) outbox = outbox.filter((c) => !(c.entity === entity && c.type === "stop"));
    else tell({ type: "stop", entity });
    watchEnd(entity, room);
    return true;
  }

  /** One stream: whatever else of this person plays stops, as when an app starts something (src/lib/homeSync.ts claimStream). */
  async function claim(owner, entity, authorized = () => {}) {
    const user = await core.userState(owner);
    authorized();
    if(state.link?.owner!==owner)return;
    const me = roomIdOf(entity);
    const now = Date.now();
    for (const [id, entry] of Object.entries(user.devices)) {
      if (id === me || now - entry.updatedAt > 100_000) continue;
      const doc = entry.doc && typeof entry.doc === "object" ? entry.doc : {};
      if (!doc.playing || doc.separate || !doc.track) continue;
      const other = entityOf(id);
      if (other) {
        void inRoom(other, async () => {
          const room = state.rooms[other];
          if (stop(other, room)) await say(other, room);
        });
      } else await core.postCommand(user, id, { action: "yield", to: me }).catch(() => undefined);
    }
  }

  /**
   * A list to play in a room: only songs on this Jellyfin server can, the chosen one or the next one that can.
   * "declined" when nothing of it can, or the speaker can't be reached now: the music stays where it is.
   */
  async function startList(owner, entity, { tracks, start = 0, positionMs = 0, shuffle = false, repeat, context, keepOrder = false, by, via: rawVia, authorized = () => {} }) {
    const via = readVia(rawVia);
    const link=state.link;
    // Read anew after every wait: a hello meanwhile says the speakers again, and one may have been taken back.
    const mayPlay = () => state.link === link && !!state.players[entity]?.on && !state.players[entity].gone;
    if (!link || owner !== link.owner || !mayPlay() || !there() || !base()) return "declined";
    const wires = await onServer(owner, tracks);
    if (!mayPlay()) return "declined";
    authorized();
    const songs = [];
    let at = -1;
    for (let i = 0; i < wires.length && songs.length < MAX_TRACKS * 2; i++) {
      const track = cleanTrack(wires[i]);
      if (!track) continue;
      if (at < 0 && i >= start) at = songs.length;
      songs.push(track);
    }
    if (!songs.length || at < 0) return "declined";
    // A very long list: a stretch of it around the song asked for.
    const from = songs.length > MAX_TRACKS ? clamp(at - 100, 0, songs.length - MAX_TRACKS) : 0;
    const list = songs.slice(from, from + MAX_TRACKS);
    at -= from;
    const before = state.rooms[entity];
    if(before)await countIfDue(before);
    if (!mayPlay()) return "declined";
    authorized();
    const wasPlaying = !!(before?.active && before.playing);
    const room = {
      owner,
      queueId: newQueueId(),
      ...(text(context, 200) ? { context: text(context, 200) } : {}),
      tracks: list,
      index: at,
      shuffle: false,
      repeat: ["off", "all", "one"].includes(repeat) ? repeat : "off",
      unshuffled: null,
      active: true,
      playing: true,
      positionMs: 0,
      positionAt: Date.now(),
      songAt: Date.now(),
      counted: false,
      ...(by ? { by } : {}),
      startedAt: Date.now(),
      ...(via ? { via } : {}),
    };
    if (before?.ticket) room.ticket = before.ticket;
    // Started from Home Assistant's side (a voice, an automation): the apps list it under "Recently from Home Assistant".
    if (via) {
      state.log = [...(state.log ?? []), { at: room.startedAt, entity, room: roomName(entity), what: room.context || list[at].title, via }].slice(-MAX_LOG);
    }
    if (shuffle) {
      room.unshuffled = list;
      room.shuffle = true;
      if (!keepOrder) {
        room.tracks = [list[at], ...shuffled(list.filter((_, i) => i !== at))];
        room.index = 0;
      }
    }
    state.rooms[entity] = room;
    if (!wasPlaying) tell({ type: "volume", entity, level: state.players[entity].startVolume });
    playCurrent(entity, room, positionMs);
    await say(entity, room, true);
    await claim(owner, entity, authorized);
    return "done";
  }

  /** Where a device that handed over stood: its snapshot in the list store, or the shared documents (src/lib/syncEngine.ts takeOver). */
  async function takeOver(owner, entity, command, authorized = () => {}) {
    const user = await core.userState(owner);
    let note = null;
    let queue = null;
    if (typeof command.snapshot === "string") {
      const kept = await core.getList(user, command.snapshot);
      const said = readNote(kept?.note);
      if (kept && said && Array.isArray(kept.tracks)) {
        const { note: _note, ...rest } = kept;
        note = said;
        queue = rest;
      }
    }
    const current = readNote(user.docs.position?.doc);
    const from = typeof command.from === "string" ? command.from : null;
    if (current && current.device.id !== roomIdOf(entity) && (!from || current.device.id === from) && (!note || current.at > note.at)) {
      note = current;
      queue = null;
    }
    if (!note) return "declined";
    if (!queue || queue.id !== note.queueId) {
      const doc = user.docs.queue?.doc;
      queue = doc && doc.id === note.queueId && Array.isArray(doc.tracks) ? doc : null;
    }
    const said = queue ? queue.tracks : [note.track];
    const start = queue ? placeIn(said, note, queue.from) : 0;
    // A computer's own copies play from the server where it has the same songs.
    const tracks = await onServer(owner, said);
    authorized();
    const positionMs = (finite(note.positionMs) ? note.positionMs : 0) + (note.playing ? Math.max(0, Date.now() - note.at) : 0);
    // The song handed over is the one to go on from; another one only when that one can't play here.
    const startsThere = cleanTrack(tracks[start]);
    return startList(owner, entity, { tracks, start, positionMs: startsThere ? positionMs : 0, shuffle: note.shuffle === true, repeat: note.repeat, context: note.context ?? queue?.context, keepOrder: true, by: "app", authorized });
  }

  /** Songs of a command: in it, in the list store, or in the queue document it points to (src/lib/syncEngine.ts WithSongs). */
  async function songsOf(owner, command) {
    if (Array.isArray(command.tracks)) return command.tracks;
    if (typeof command.listId !== "string") return [];
    const user = await core.userState(owner);
    if (command.listStore) return (await core.getList(user, command.listId))?.tracks ?? [];
    const doc = user.docs.queue?.doc;
    return doc && doc.id === command.listId && Array.isArray(doc.tracks) ? doc.tracks : [];
  }

  /** A list changed in the room: a new id, so the devices showing it read it again. */
  function changed(room) {
    room.queueId = newQueueId();
  }

  /** A word from an app for a room: the same words any device takes (src/lib/syncEngine.ts DeviceCommand). */
  async function runCommand(owner, entity, command, authorized = () => {}, via = null) {
    if (!command || typeof command !== "object") return "done";
    if (!state.link || owner !== state.link.owner) return "declined";
    const link=state.link;
    const room = state.rooms[entity];
    if(room)await countIfDue(room);
    if(state.link!==link)return 'declined';
    authorized();
    switch (command.action) {
      case "takeOver":
        return takeOver(owner, entity, command, authorized);
      case "playList": {
        const tracks = await songsOf(owner, command);
        if(state.link!==link)return 'declined';
        authorized();
        return startList(owner, entity, { tracks, start: Math.max(0, Math.floor(Number(command.start) || 0)), shuffle: command.shuffle ?? room?.shuffle ?? false, repeat: room?.repeat, context: command.context, keepOrder: command.keepOrder === true, by: readVia(via)?.kind ?? "app", via, authorized });
      }
      case "play":
        if (resume(entity, room)) {
          await say(entity, room);
          await claim(owner, entity, authorized);
        }
        return "done";
      case "pause":
        if (pause(entity, room)) await say(entity, room);
        return "done";
      case "yield":
        if (stop(entity, room)) await say(entity, room);
        return "done";
      case "next":
        if (room?.active) await advance(entity, room, "next", authorized);
        return "done";
      case "previous":
        if (!room?.active) return "done";
        if (positionOf(room) < RESTART_FROM_MS && room.index > 0) room.index -= 1;
        playCurrent(entity, room, 0);
        await say(entity, room);
        return "done";
      case "seek":
        if (!room?.active || !finite(command.positionMs)) return "done";
        if (room.playing) playCurrent(entity, room, command.positionMs);
        else {
          room.positionMs = Math.max(0, command.positionMs);
          room.positionAt = Date.now();
        }
        await say(entity, room);
        return "done";
      case "jump": {
        if (!room) return "done";
        const id = typeof command.track?.id === "string" ? command.track.id : command.trackId;
        const after = room.tracks.findIndex((t, i) => i > room.index && t.id === id);
        const at = after >= 0 ? after : room.tracks.findIndex((t) => t.id === id);
        if (at < 0) return "done";
        room.index = at;
        playCurrent(entity, room, 0);
        await say(entity, room);
        return "done";
      }
      case "enqueue": {
        if (!room) return "done";
        const songs = (await onServer(owner, await songsOf(owner, command))).map(cleanTrack).filter(Boolean);
        if(state.link!==link||state.rooms[entity]!==room)return 'declined';
        authorized();
        if (!songs.length) return "done";
        const at = command.next ? room.index + 1 : room.tracks.length;
        room.tracks = [...room.tracks.slice(0, at), ...songs, ...room.tracks.slice(at)].slice(0, MAX_TRACKS);
        if (room.unshuffled) room.unshuffled = [...room.unshuffled, ...songs].slice(0, MAX_TRACKS);
        changed(room);
        await say(entity, room, true);
        return "done";
      }
      case "branchOff": {
        // A side list, right after this song; the rest goes on after it.
        if (!room) return "done";
        const songs = (await onServer(owner, await songsOf(owner, command))).map(cleanTrack).filter(Boolean);
        if(state.link!==link||state.rooms[entity]!==room)return 'declined';
        authorized();
        if (!songs.length) return "done";
        room.tracks = [...room.tracks.slice(0, room.index + 1), ...songs, ...room.tracks.slice(room.index + 1)].slice(0, MAX_TRACKS);
        changed(room);
        await say(entity, room, true);
        return "done";
      }
      case "setUpcoming": {
        if (!room) return "done";
        const songs = (await onServer(owner, await songsOf(owner, command))).map(cleanTrack).filter(Boolean);
        if(state.link!==link||state.rooms[entity]!==room)return 'declined';
        authorized();
        room.tracks = [...room.tracks.slice(0, room.index + 1), ...songs].slice(0, MAX_TRACKS);
        room.unshuffled = null;
        changed(room);
        await say(entity, room, true);
        return "done";
      }
      case "shuffle": {
        if (!room || room.shuffle === (command.on === true)) return "done";
        const current = room.tracks[room.index];
        if (command.on === true) {
          room.unshuffled = room.tracks;
          room.tracks = [...room.tracks.slice(0, room.index + 1), ...shuffled(room.tracks.slice(room.index + 1))];
          room.shuffle = true;
        } else {
          const back = room.unshuffled ?? room.tracks;
          const at = back.indexOf(current) >= 0 ? back.indexOf(current) : back.findIndex((t) => t.id === current?.id);
          room.tracks = back;
          room.index = at >= 0 ? at : 0;
          room.unshuffled = null;
          room.shuffle = false;
        }
        changed(room);
        await say(entity, room, true);
        return "done";
      }
      case "repeat":
        if (!room || !["off", "all", "one"].includes(command.mode)) return "done";
        room.repeat = command.mode;
        await say(entity, room);
        return "done";
      case "volume": {
        const p = state.players[entity];
        if (!p || !finite(command.level)) return "done";
        setVolume(entity, clamp(command.level, 0, 1) * p.maxVolume);
        await sayRooms().catch(() => undefined);
        return "done";
      }
      case "editQueue":
        // A room takes its list whole (it doesn't say "edits"): the device sends setUpcoming instead.
        return "stale";
      default:
        return "done";
    }
  }

  function setVolume(entity, level) {
    const p = state.players[entity];
    const value = Math.round(clamp(level, 0, p?.maxVolume ?? 1) * 1000) / 1000;
    tell({ type: "volume", entity, level: value });
    const heard = live.get(entity);
    live.set(entity, { ...(heard ?? { state: "unknown", at: Date.now() }), volume: value });
  }

  /** Words posted for a room (server.mjs, POST /v1/devices/:id/commands): done here, with what came of each for the sender. */
  async function commandsArrived(owner, roomId) {
    await load();
    const entity = entityOf(roomId);
    if (!entity) return;
    await inRoom(entity, async () => {
      const user = await core.userState(owner);
      const list = core.waitingCommands(user, roomId);
      if (!list.length) return;
      await core.startCommands(user, roomId, list.filter((c) => !c.started).map((c) => c.id));
      const results = {};
      for (const c of list) {
        // Started before this service started anew: said done, not done twice.
        if (c.started) {
          results[c.id] = "done";
          continue;
        }
        try {
          results[c.id] = (await runCommand(owner, entity, c.command)) || "done";
        } catch (err) {
          console.error(`[ha] ${c.command?.action} for ${entity} failed:`, err?.message ?? err);
          results[c.id] = "failed";
        }
      }
      await core.doneCommands(user, roomId, Object.keys(results), results);
    });
  }

  /* ------------------------------------------------------------------ what the speakers say */

  function readReport(raw) {
    if (!raw || typeof raw !== "object" || !ENTITY.test(String(raw.entity))) return null;
    const report = { entity: raw.entity, state: text(raw.state, 20).toLowerCase() || "unknown", at: Date.now() };
    if (finite(raw.volume)) report.volume = clamp(raw.volume, 0, 1);
    if (finite(raw.position)) report.positionMs = Math.max(0, raw.position * 1000);
    if (finite(raw.positionMs)) report.positionMs = Math.max(0, raw.positionMs);
    if (typeof raw.mediaId === "string") report.mediaId = raw.mediaId.slice(0, 2000);
    if (typeof raw.error === "string") report.error = raw.error.slice(0, 200);
    // The integration knows what it sent a speaker (Home Assistant may show another address for it, its own proxy's):
    // it says so when something else plays there now.
    if (typeof raw.foreign === "boolean") report.foreign = raw.foreign;
    return report;
  }

  /** What a speaker does now, from the integration: a song over goes on to the next one; paused, stopped or taken by something else, the room follows. */
  async function heard(report) {
    const before = live.get(report.entity);
    const said = { ...(before ?? {}), ...report };
    // It plays: whatever went wrong before is over.
    if (report.state === "playing" && !report.error) delete said.error;
    live.set(report.entity, said);
    const entity = report.entity;
    const p = state.players[entity];
    const room = state.rooms[entity];
    if (!p?.on || !room?.active) {
      if (p?.on && (before?.volume !== report.volume || before?.state !== report.state)) await sayRooms().catch(() => undefined);
      return;
    }
    await countIfDue(room);
    const now = Date.now();
    if (report.state === "playing" && report.foreign) {
      // What it said before it got the song on its way to it: that one still comes.
      if (!room.started && now - (room.sentAt ?? 0) < START_GRACE_MS && awaitsPlay(entity)) return;
      // Something else plays there now (a radio station from Home Assistant): the speaker is that one's.
      stop(entity, room, true);
      return say(entity, room);
    }
    if (report.state === "playing" || report.state === "buffering") {
      const position=positionOf(room);
      if (report.state === "playing") room.started = true;
      room.audible=report.state==='playing';room.heardAt=now;
      room.positionMs=position;room.positionAt=now;
      if (room.resume && now - loadedAt > RESUME_KEPT_MS) delete room.resume;
      let moved = false;
      if (!room.playing && report.state === "playing") {
        // Started again from Home Assistant, a voice or the speaker's own button.
        room.playing = true;
        room.positionAt = now;
        moved = true;
      }
      if (finite(report.positionMs) && report.state === "playing") {
        const at = (room.ticket?.startMs ?? 0) + report.positionMs;
        if (Math.abs(at - positionOf(room)) > 3000) moved = true;
        room.positionMs = at;
        room.positionAt = now;
      }
      watchEnd(entity, room);
      if (moved) {
        await say(entity, room);
      } else if (before?.volume !== report.volume || before?.state !== report.state) await sayRooms().catch(() => undefined);
      return;
    }
    if (report.state === "paused") {
      const position=positionOf(room);
      room.audible=false;
      if (!room.playing) return;
      room.positionMs = finite(report.positionMs) ? (room.ticket?.startMs ?? 0) + report.positionMs : position;
      room.positionAt = now;
      room.playing = false;
      watchEnd(entity, room);
      return say(entity, room);
    }
    // Idle, off, standby or not there.
    room.positionMs=positionOf(room);room.positionAt=now;
    room.audible=false;
    if (!room.playing) return;
    const track = room.tracks[room.index];
    const end = (track?.duration ?? 0) * 1000;
    const over = room.started && end > 0 && positionOf(room) >= end - Math.min(END_SLACK_MS,end/10) && report.state !== "unavailable";
    if (room.resume && !over) {
      if (now < room.resume && report.state !== "unavailable") {
        // This service started anew while the song played: it goes on from where it was.
        playCurrent(entity, room, positionOf(room));
        return say(entity, room);
      }
      delete room.resume;
    }
    if (report.state !== "unavailable" && !room.started && now - (room.sentAt ?? 0) < START_GRACE_MS) return;
    if (over) return advance(entity, room, "finished");
    // Stopped by hand, switched off, or never started: the room stops where it was.
    room.positionMs = positionOf(room);
    room.positionAt = now;
    room.playing = false;
    watchEnd(entity, room);
    await say(entity, room);
  }

  /* ------------------------------------------------------------------ by name: automations, voices, other systems */

  async function owned() {
    if (!state.link) throw new HttpError(409, "Adapter isn't linked");
    return core.userState(state.link.owner);
  }

  /** The speaker asked for: by its room or its name; without one, the only one there is. */
  function findRoom(raw) {
    const q = asked(raw);
    const given = Object.entries(state.players).filter(([, p]) => p.on && !p.gone);
    const exact = given.find(([entity]) => raw === entity || raw === roomIdOf(entity));
    if (exact) return exact[0];
    if (!q) {
      if (given.length === 1) return given[0][0];
      throw new HttpError(400, given.length ? "Which room?" : "No speaker is given to Songsta yet");
    }
    let best = null;
    let bestFit = 0;
    for (const [entity, p] of given) {
      const score = Math.max(fit(p.area, q) + (p.area && fit(p.area, q) === 3 ? 0.5 : 0), fit(playerName(p, entity), q), fit(`${p.area} ${playerName(p, entity)}`, q), plain(entity) === q ? 3 : 0);
      if (score > bestFit) {
        best = entity;
        bestFit = score;
      }
    }
    if (!best) throw new HttpError(404, "No such room");
    return best;
  }

  async function itemsOf(query, timeoutMs = JELLYFIN_TIMEOUT_MS) {
    const res = await askJellyfin(`/Items?${query}`, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 401 || res.status === 403) throw new HttpError(409, "Jellyfin wants a key for that: link the adapter again from Songsta");
    if (!res.ok) throw new HttpError(502, "Jellyfin didn't answer the search");
    const body = await res.json().catch(() => null);
    return Array.isArray(body?.Items) ? body.Items : [];
  }

  /**
   * The server's songs by identity. Read once, then served as it is while a newer one is read in the
   * background after LIBRARY_MS: a hand-over never waits for the whole list twice.
   */
  async function serverLibrary(owner) {
    const fresh = library?.owner === owner;
    if (fresh && Date.now() - library.at < LIBRARY_MS) return library.byIdentity;
    if (!libraryLoading || libraryLoading.owner !== owner) {
      const run = (async () => {
        const byIdentity = new Map();
        // In pages, as the desktop app reads it (electron/jellyfin.ts): no answer of Jellyfin's gets too big for the Pi.
        for (let start = 0; start < LIBRARY_MAX; start += LIBRARY_PAGE) {
          const params = new URLSearchParams({ IncludeItemTypes: "Audio", Recursive: "true", userId: owner, SortBy: "SortName", Fields: "AlbumId,Album,Artists,AlbumArtist", EnableImages: "false", EnableUserData: "false", EnableTotalRecordCount: "false", StartIndex: String(start), Limit: String(LIBRARY_PAGE) });
          const items = await itemsOf(params.toString(), LIBRARY_TIMEOUT_MS);
          for (const item of items) {
            // Asked for songs only: one that doesn't say its type is one.
            const track = trackOfItem({ Type: "Audio", ...item });
            if (!track || !titleKey(track.title)) continue;
            const key = songIdentity(track);
            const same = byIdentity.get(key);
            if (same) same.push(track);
            else byIdentity.set(key, [track]);
          }
          if (items.length < LIBRARY_PAGE) break;
        }
        library = { owner, at: Date.now(), byIdentity };
        return byIdentity;
      })();
      libraryLoading = { owner, run };
      run.catch(() => undefined).finally(() => {
        if (libraryLoading?.run === run) libraryLoading = null;
      });
    }
    // An older list is good enough meanwhile.
    return fresh ? library.byIdentity : libraryLoading.run;
  }

  /** Songs as this server can play them: one a device names by its own id becomes the server's same recording, where it has one. */
  async function onServer(owner, wires) {
    const list = Array.isArray(wires) ? wires : [];
    const foreign = (w) => !!w && typeof w.id === "string" && !JELLYFIN_SONG.test(w.id) && typeof w.title === "string" && !!w.title.trim();
    if (!list.some(foreign)) return list;
    let byIdentity;
    try {
      byIdentity = await serverLibrary(owner);
    } catch {
      // Jellyfin away, or no key to read it with: only the server's own songs play.
      return list;
    }
    return list.map((w) => {
      if (!foreign(w)) return w;
      const wanted = {
        title: w.title,
        artist: typeof w.artist === "string" ? w.artist : "",
        albumArtist: typeof w.albumArtist === "string" ? w.albumArtist : "",
        album: typeof w.album === "string" ? w.album : "",
        duration: finite(w.duration) ? w.duration : 0,
        ...(finite(w.trackNo) ? { trackNo: w.trackNo } : {}),
        ...(finite(w.discNo) ? { discNo: w.discNo } : {}),
      };
      return byIdentity.get(songIdentity(wanted))?.find((t) => sameRecording(t, wanted)) ?? w;
    });
  }

  async function searchJellyfin(owner, q, limit = MAX_SEARCH) {
    const params = new URLSearchParams({ searchTerm: q, IncludeItemTypes: "Audio,MusicAlbum,MusicArtist", Recursive: "true", Limit: String(limit), userId: owner, Fields: "AlbumId,Album,Artists,AlbumArtist" });
    return itemsOf(params.toString());
  }

  async function albumSongs(owner, albumId) {
    const params = new URLSearchParams({ ParentId: albumId, IncludeItemTypes: "Audio", Recursive: "true", SortBy: "ParentIndexNumber,IndexNumber,SortName", userId: owner, Fields: "AlbumId,Album,Artists,AlbumArtist" });
    return (await itemsOf(params.toString())).map((item) => trackOfItem({ Type: "Audio", ...item })).filter(Boolean);
  }

  async function artistSongs(owner, artistId) {
    const params = new URLSearchParams({ ArtistIds: artistId, IncludeItemTypes: "Audio", Recursive: "true", SortBy: "Random", Limit: "200", userId: owner, Fields: "AlbumId,Album,Artists,AlbumArtist" });
    return (await itemsOf(params.toString())).map((item) => trackOfItem({ Type: "Audio", ...item })).filter(Boolean);
  }

  /** What a name means: liked songs, a mix or playlist of the person's, or else something on the Jellyfin server. */
  async function findList(owner, what) {
    const user = await core.userState(owner);
    if (what && typeof what === "object" && !Array.isArray(what)) {
      const { type, id: contentId } = what;
      if (type === "liked") return { name: "Liked Songs", kind: "liked", tracks: user.docs.likes?.doc?.tracks ?? [] };
      if (type === "playlist" || type === "mix") {
        if (typeof contentId !== "string") throw new HttpError(400, "A content id is required");
        const all = type === "playlist" ? user.docs.playlists?.doc?.playlists : user.docs.mixes?.doc?.mixes;
        const item = (Array.isArray(all) ? all : []).find(v => v?.id === contentId);
        return item ? { name: item.name ?? item.title, kind: type, tracks: item.tracks ?? [] } : null;
      }
      const itemId = String(contentId ?? "").replace(/^jf:/, "");
      if (!["song", "album", "artist"].includes(type) || !/^[A-Za-z0-9-]{32,36}$/.test(itemId)) throw new HttpError(400, "Invalid content reference");
      if (type === "album" || type === "artist") return { name: itemId, kind: type, tracks: await (type === "album" ? albumSongs(owner, itemId) : artistSongs(owner, itemId)) };
      const items = await itemsOf(new URLSearchParams({ Ids: itemId, userId: owner, Fields: "AlbumId,Album,Artists,AlbumArtist" }).toString());
      const track = trackOfItem(items.find(v => String(v.Id) === itemId));
      return track ? { name: track.title, kind: type, tracks: [track] } : null;
    }
    const q = asked(what);
    if (!q) throw new HttpError(400, "Play what?");
    if (LIKED.test(q) || LIKED.test(plain(what))) {
      const tracks = Array.isArray(user.docs.likes?.doc?.tracks) ? user.docs.likes.doc.tracks : [];
      return { name: "Liked Songs", kind: "liked", tracks };
    }
    let best = null;
    const consider = (name, kind, tracks) => {
      const score = fit(name, q);
      if (score > 0 && Array.isArray(tracks) && tracks.length && (!best || score > best.score)) best = { score, name, kind, tracks };
    };
    for (const mix of Array.isArray(user.docs.mixes?.doc?.mixes) ? user.docs.mixes.doc.mixes : []) consider(text(mix?.title, 200), "mix", mix?.tracks);
    for (const list of Array.isArray(user.docs.playlists?.doc?.playlists) ? user.docs.playlists.doc.playlists : []) consider(text(list?.name, 200), "playlist", list?.tracks);
    if (best) return best;
    // "Den Morgen-Mix", "the evening mix": the computer's mix of the moment (src/lib/mixes.ts momentMix), whatever
    // part of the day it was named after when the computer last offered it.
    if (MOMENT.test(q)) {
      const moment = (Array.isArray(user.docs.mixes?.doc?.mixes) ? user.docs.mixes.doc.mixes : []).find((m) => m?.id === "moment" && Array.isArray(m.tracks) && m.tracks.length);
      if (moment) return { score: 1, name: text(moment.title, 200), kind: "mix", tracks: moment.tracks };
    }
    const items = await searchJellyfin(owner, String(what).slice(0, 200));
    const named = (item) => fit(item.Name, q);
    const pick = (type) => items.filter((i) => i.Type === type).sort((a, b) => named(b) - named(a))[0];
    const song = pick("Audio");
    const album = pick("MusicAlbum");
    const artist = pick("MusicArtist");
    const order = [song, album, artist].filter(Boolean).sort((a, b) => named(b) - named(a));
    const top = order[0];
    if (!top) return null;
    if (top.Type === "MusicAlbum") return { name: top.Name, kind: "album", tracks: await albumSongs(owner, top.Id) };
    if (top.Type === "MusicArtist") return { name: top.Name, kind: "artist", tracks: await artistSongs(owner, top.Id) };
    // A song: that one, then the rest of its album.
    const track = trackOfItem(top);
    const rest = top.AlbumId ? (await albumSongs(owner, top.AlbumId)).filter((t) => t.id !== track?.id) : [];
    const at = rest.findIndex((t) => (t.discNo ?? 0) > (track?.discNo ?? 0) || ((t.discNo ?? 0) === (track?.discNo ?? 0) && (t.trackNo ?? 0) > (track?.trackNo ?? 0)));
    return { name: top.Name, kind: "song", tracks: [track, ...(at >= 0 ? rest.slice(at) : []), ...(at >= 0 ? rest.slice(0, at) : rest)].filter(Boolean) };
  }

  function nowView() {
    return Object.entries(state.players)
      .filter(([, p]) => p.on && !p.gone)
      .map(([entity, p]) => {
        const room = state.rooms[entity];
        const track = room?.active ? room.tracks[room.index] : null;
        const heard = live.get(entity);
        return {
          room: roomName(entity),
          adapter: id,
          connected: there(),
          area: p.area,
          player: playerName(p, entity),
          entity,
          device: roomIdOf(entity),
          state: heard?.state ?? "unknown",
          playing: !!(room?.active && room.playing),
          shuffle: room?.shuffle === true,
          repeat: room?.repeat ?? "off",
          queueId: room?.queueId ?? null,
          queueIndex: room?.index ?? 0,
          queueLength: room?.tracks.length ?? 0,
          track: track ? structuredClone(track) : null,
          maxVolume: p.maxVolume,
          volumeLevel: finite(heard?.volume) ? (p.maxVolume > 0 ? clamp(heard.volume / p.maxVolume, 0, 1) : 0) : null,
          features: [...p.features],
          foreign: heard?.foreign === true,
          ...(heard?.error ? { error: heard.error } : {}),
          ...(track ? { title: track.title, artist: track.artist, ...(track.album ? { album: track.album } : {}), positionMs: Math.round(positionOf(room)), durationMs: Math.round(track.duration * 1000) } : {}),
          ...(room?.active && room.context ? { list: room.context } : {}),
          ...(finite(heard?.volume) ? { volume: heard.volume } : {}),
        };
      });
  }

  function playersView() {
    return Object.entries(state.players)
      .filter(([, p]) => !p.gone)
      .map(([entity, p]) => {
        const room = state.rooms[entity];
        const track = room?.active ? room.tracks[room.index] : null;
        const heard = live.get(entity);
        return {
          entity,
          device: roomIdOf(entity),
          name: playerName(p, entity),
          ...(id === "ha" ? { haName: p.name } : { adapterName: p.name }),
          area: p.area,
          on: p.on,
          startVolume: p.startVolume,
          maxVolume: p.maxVolume,
          format: p.format,
          state: heard?.state ?? "unknown",
          playing: !!(room?.active && room.playing),
          shuffle: room?.shuffle === true,
          repeat: room?.repeat ?? "off",
          queueId: room?.queueId ?? null,
          queueIndex: room?.index ?? 0,
          queueLength: room?.tracks.length ?? 0,
          track: track ? structuredClone(track) : null,
          volumeLevel: finite(heard?.volume) ? (p.maxVolume > 0 ? clamp(heard.volume / p.maxVolume, 0, 1) : 0) : null,
          features: [...p.features],
          foreign: heard?.foreign === true,
          ...(heard?.error ? { error: heard.error } : {}),
          ...(finite(heard?.volume) ? { volume: heard.volume } : {}),
          // What the room played last, still or now: "Last: Calm mix, yesterday 22:30".
          ...(room?.startedAt ? { last: { what: room.context || room.tracks[room.index]?.title || "", at: room.startedAt, ...(room.by ? { by: room.by } : {}), ...(room.via ? { via: room.via } : {}) } } : {}),
        };
      });
  }

  /* ------------------------------------------------------------------ requests */

  function integrationKey(req) {
    const header = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const key = /^Bearer\s+([a-f0-9]{64})$/i.exec(header)?.[1];
    if (!key || !state.link) return false;
    const hash = Buffer.from(sha256(key.toLowerCase()), "hex");
    if (timingSafeEqual(hash, Buffer.from(state.link.keyHash, "hex"))) return { master: true };
    for (const [id, client] of Object.entries(state.clients)) if (timingSafeEqual(hash, Buffer.from(client.keyHash, "hex"))) return { id, client };
    return false;
  }

  async function body(req) {
    // An empty body is an empty object here: a speaker's "pause" needs no more.
    const length = Number(req.headers["content-length"]);
    if (length === 0) return {};
    const read = await readBody(req).catch((err) => {
      if (err?.status === 400 && !(length > 0)) return {};
      throw err;
    });
    return read && typeof read === "object" && !Array.isArray(read) ? read : {};
  }

  async function handle(req, res, url, pathname) {
    await load();
    const route = pathname.slice(apiRoot.length) || "/";
    const method = req.method;

    // How it stands, for the apps: from anywhere they're signed in, it says names only.
    if (route === "/") {
      if (method !== "GET") throw new HttpError(405, "Method not allowed");
      const who = await core.whoIs(req);
      const mine = !!state.link && state.link.owner === who.userId;
      return send(res, 200, {
        available: true,
        linked: !!state.link,
        mine,
        admin: who.admin,
        ...(state.link
          ? { name: state.link.name, pairedAt: state.link.pairedAt, connected: there(), seenAt, jellyfinKey: !!state.link.jellyfinKey, ...(state.link.version ? { version: state.link.version } : {}), ...(state.link.haVersion ? { haVersion: state.link.haVersion } : {}), reachable: !!base(),
              ...(mine || who.admin ? { areas: state.link.areas ?? [], recent: [...(state.log ?? [])].reverse().slice(0, 10) } : {}) }
          : {}),
        ...(pending && pending.owner === who.userId && pending.until > Date.now() ? { pairing: { until: pending.until } } : {}),
        players: mine || who.admin ? playersView() : [],
      });
    }

    if (!fromHomeNetwork(req)) throw new HttpError(403, "Adapter access is restricted to the home network");

    const streamMatch = /^\/(stream|cover)\/([A-Za-z0-9_-]{16,64})(?:\.[a-z0-9]{2,5})?$/.exec(route);
    if (streamMatch) return stream(req, res, streamMatch[2], streamMatch[1] === "cover");

    if (route === "/pair") {
      if (method !== "POST") throw new HttpError(405, "Method not allowed");
      const who = await core.whoIs(req);
      if (!who.admin) throw new HttpError(403, "Only a Jellyfin administrator links an adapter");
      const given = await body(req);
      const key = typeof given.jellyfinKey === "string" ? given.jellyfinKey.trim() : "";
      if (key) {
        if (!/^[A-Za-z0-9]{16,128}$/.test(key)) throw new HttpError(400, "That isn't a Jellyfin key");
        let check;
        try {
          check = await fetch(`${jellyfin}/System/Info`, { headers: { Authorization: `MediaBrowser Token="${key}"`, Accept: "application/json" }, signal: AbortSignal.timeout(JELLYFIN_TIMEOUT_MS) });
        } catch {
          throw new HttpError(503, "Jellyfin does not answer");
        }
        if (!check.ok) throw new HttpError(400, "Jellyfin doesn't take that key");
      }
      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      pending = { code, until: Date.now() + PAIR_MS, owner: who.userId, ...(key ? { jellyfinKey: key } : {}) };
      return send(res, 200, { code, until: pending.until });
    }

    if (route === "/link" && method === "DELETE") {
      const who = await core.whoIs(req);
      if (!who.admin) throw new HttpError(403, "Only a Jellyfin administrator unlinks an adapter");
      if (state.link) {
        const owner = state.link.owner;
        const ending=freezeRooms();
        state.link=null;
        state.log = [];
        state.clients = Object.create(null); receipts.clear(); requests.clear();
        for (const [entity, room] of Object.entries(state.rooms)) {
          clearTimeout(stuckTimers.get(entity));
          stuckTimers.delete(entity);
          retire(room.ticket);
        }
        state.rooms = Object.create(null);
        outbox = [];
        tickets.clear();
        live.clear();
        seenAt = 0;
        for(const wake of [...waiters])wake();
        await flushRooms(ending);
        await forgetRooms(owner, Object.keys(state.players)).catch((err) => console.error("[ha] rooms not taken out:", err.message));
        await save();
      }
      pending = null;
      return send(res, 200, { ok: true, linked: false });
    }

    const playerMatch = /^\/players\/([^/]+)$/.exec(route);
    if (playerMatch && !ENTITY.test(playerMatch[1])) throw new HttpError(400, "Invalid player id");
    if (playerMatch) {
      if (method !== "PUT") throw new HttpError(405, "Method not allowed");
      const who = await core.whoIs(req);
      if (!who.admin) throw new HttpError(403, "Only a Jellyfin administrator gives speakers to Songsta");
      const entity = playerMatch[1];
      const p = state.players[entity];
      if (!p || p.gone) throw new HttpError(404, "Adapter has no such speaker");
      const change = await body(req);
      await inRoom(entity, async () => {
        const next = readPlayer({ ...p, ...("on" in change ? { on: change.on === true } : {}), ...(typeof change.name === "string" ? { label: change.name } : {}), ...(finite(change.startVolume) ? { startVolume: change.startVolume } : {}), ...(finite(change.maxVolume) ? { maxVolume: change.maxVolume } : {}), ...(typeof change.format === "string" ? { format: change.format } : {}) });
        state.players[entity] = next;
        if (!next.on) {
          const room = state.rooms[entity];
          if(room)await countIfDue(room);
          stop(entity, room);
          delete state.rooms[entity];
          if (state.link) await forgetRooms(state.link.owner, [entity]).catch(() => undefined);
        } else if (live.get(entity)?.volume > next.maxVolume) setVolume(entity, next.maxVolume);
        await save();
        await sayRooms().catch(() => undefined);
      });
      return send(res, 200, { players: playersView() });
    }

    if (route === "/link" && method === "POST") {
      const given = await body(req);
      const now = Date.now();
      if (fails.until > now && fails.count >= PAIR_TRIES) return send(res, 429, { error: "Too many wrong codes: try again in a few minutes", retryInMs: fails.until - now });
      const code = typeof given.code === "string" ? given.code.replace(/\s+/g, "") : "";
      const fits = !!pending && pending.until > now && /^\d{6}$/.test(code) && timingSafeEqual(Buffer.from(code), Buffer.from(pending.code));
      if (!fits) {
        fails.count = (fails.until > now ? fails.count : 0) + 1;
        fails.until = now + PAIR_PAUSE_MS;
        return send(res, 403, { error: "That code doesn't fit", tries: Math.max(0, PAIR_TRIES - fails.count) });
      }
      fails.count = 0;
      const key = randomBytes(32).toString("hex");
      const before = state.link;
      const ending=freezeRooms();
      // Linked by somebody else: their rooms go from the one who linked before.
      if (before && before.owner !== pending.owner) {
        state.rooms = Object.create(null);
        state.log = [];
        tickets.clear();live.clear();
        for(const timer of stuckTimers.values())clearTimeout(timer);stuckTimers.clear();
        for(const p of Object.values(state.players))p.on=false;
      }
      state.clients = Object.create(null); receipts.clear(); requests.clear();
      state.link = { keyHash: sha256(key), owner: pending.owner, pairedAt: now, name: text(given.name, 80) || adapterName, ...(pending.jellyfinKey ? { jellyfinKey: pending.jellyfinKey } : {}), ...(before?.base && before.owner === pending.owner ? { base: before.base } : {}) };
      pending = null;
      outbox = [];
      seenAt=0;
      for(const wake of [...waiters])wake();
      await flushRooms(ending);
      // Re-pairing the same owner retains queues, but needs a fresh playing report.
      for(const [entity,room]of ending)if(state.rooms[entity]===room){endingRooms.delete(room);room.audible=false;room.heardAt=now;}
      if(before&&before.owner!==state.link.owner)await forgetRooms(before.owner,Object.keys(state.players)).catch(()=>undefined);
      await save();
      const profile = (await core.userState(state.link.owner)).docs.profile?.doc;
      return send(res, 200, { key, owner: text(profile?.name, 80) || null });
    }

    const clientMatch = /^\/clients(?:\/([a-f0-9]{16}))?$/.exec(route);
    if (clientMatch) {
      const who = await core.whoIs(req);
      if (!who.admin || state.link?.owner !== who.userId) throw new HttpError(403, "Only the linked administrator manages clients");
      const listed = () => Object.entries(state.clients).map(([id, c]) => ({ id, name: c.name, scopes: c.scopes }));
      if (method === "GET" && !clientMatch[1]) return send(res, 200, { clients: listed() });
      if (method === "DELETE" && clientMatch[1]) {
        delete state.clients[clientMatch[1]];
        await save();
        return send(res, 200, { clients: listed() });
      }
      if (method !== "POST" || clientMatch[1]) throw new HttpError(405, "Method not allowed");
      const link = state.link;
      const given = await body(req);
      if (link !== state.link) throw new HttpError(409, "Link changed");
      if (!Array.isArray(given.scopes) || !given.scopes.length || given.scopes.some(v => !["read", "control"].includes(v))) throw new HttpError(400, "Scopes must contain read and/or control");
      if (Object.keys(state.clients).length >= 32) throw new HttpError(409, "Too many clients");
      const clientId = randomBytes(8).toString("hex"), key = randomBytes(32).toString("hex");
      const client = { name: text(given.name, 80), scopes: [...new Set(given.scopes)], keyHash: sha256(key) };
      state.clients[clientId] = client;
      await save();
      return send(res, 201, { id: clientId, name: client.name, scopes: client.scopes, key });
    }

    const principal = integrationKey(req);
    if (!principal) throw new HttpError(401, state.link ? "Not this integration's key" : "Adapter isn't linked");
    const scope = route.startsWith("/link/") ? "transport" : method === "GET" ? "read" : "control";
    if (!principal.master && !principal.client.scopes.includes(scope)) throw new HttpError(403, "Client lacks the required scope");
    const link=state.link;
    const stillLinked=()=>{if(state.link!==link || (!principal.master && state.clients[principal.id] !== principal.client))throw new HttpError(401,"Adapter access changed");};
    const wasAway=!there();
    // Controllers and dashboards must not keep an absent output adapter alive.
    if (scope === "transport" || (id === "ha" && principal.master)) {
      seenAt = Date.now();
      if(wasAway)for(const room of Object.values(state.rooms)){
        // The speaker played on by itself meanwhile: where its song must stand now, until it says so. One that ended
        // just then goes on with the next song, one that ended long ago doesn't start music out of the blue.
        const end=(room.tracks[room.index]?.duration??0)*1000;
        if(room.playing&&room.audible&&end>0&&room.positionMs+(seenAt-room.positionAt)-end<MISSED_END_MS){room.positionMs=positionOf(room);room.positionAt=seenAt;}
        room.audible=false;room.heardAt=seenAt;
      }
    }

    if (route === "/events") {
      if (method !== "GET") throw new HttpError(405, "Method not allowed");
      const wait = Math.min(MAX_WAIT_SEC, Math.max(0, Number(url.searchParams.get("wait")) || 0));
      const snapshot = () => { pruneReceipts(); return { revision: revision(), connected: there(), rooms: nowView(), results: [...receipts.values()] }; };
      if (!wait || url.searchParams.get("since") !== revision()) return send(res, 200, snapshot());
      let timer;
      const finish = () => { clearTimeout(timer); eventWaiters.delete(wake); };
      const wake = () => {
        finish();
        if (res.writableEnded || res.destroyed) return;
        try { stillLinked(); send(res, 200, snapshot()); }
        catch (err) { send(res, err.status ?? 500, { error: err.message }); }
      };
      timer = setTimeout(wake, wait * 1000);
      eventWaiters.add(wake);
      res.on("close", finish);
      return;
    }
    if (route === "/capabilities") {
      if (method !== "GET") throw new HttpError(405, "Method not allowed");
      return send(res, 200, { api: 1, adapter: id, actions, scopes: ["read", "control"], commandRetentionMs: COMMAND_KEPT_MS,
        maxTracks: MAX_TRACKS, maxPlayers: 100, maxWaitSeconds: MAX_WAIT_SEC, queueOwner: "songsta", volumeUnit: "relative_to_max", contentTypes: ["song", "album", "artist", "playlist", "mix", "liked"] });
    }
    if (route === "/queue") {
      if (method !== "GET") throw new HttpError(405, "Method not allowed");
      const entity = findRoom(url.searchParams.get("room"));
      const room = state.rooms[entity];
      return send(res, 200, { entity, queue: room ? { id: room.queueId, index: room.index, tracks: structuredClone(room.tracks), shuffle: room.shuffle, repeat: room.repeat } : null });
    }
    if (route === "/results") {
      if (method !== "GET") throw new HttpError(405, "Method not allowed");
      pruneReceipts();
      const entity = url.searchParams.has("room") ? findRoom(url.searchParams.get("room")) : null;
      return send(res, 200, { results: [...receipts.values()].filter(r => !entity || r.entity === entity) });
    }
    if (route === "/link/results") {
      if (method !== "POST") throw new HttpError(405, "Method not allowed");
      const given = await body(req);
      stillLinked(); pruneReceipts();
      if (!Array.isArray(given.results) || given.results.length > MAX_OUTBOX) throw new HttpError(400, "A results array is required");
      for (const r of given.results) if (!Number.isSafeInteger(r?.n) || !["succeeded", "failed"].includes(r.state) || (r.error !== undefined && typeof r.error !== "string")) throw new HttpError(400, "Invalid command result");
      for (const r of given.results) {
        const receipt = receipts.get(r.n);
        if (!receipt || receipt.state !== "pending") continue;
        receipt.state = r.state;
        if (r.state !== "failed") continue;
        receipt.error = text(r.error, 200) || "Playback command failed";
        // Not waited for: a room busy with a slow library would hold up the words for every other speaker.
        if (receipt.type === "play") void inRoom(receipt.entity, () => {stillLinked();return refused(receipt);}).catch(() => undefined);
      }
      notifyChange();
      return send(res, 200, { ok: true });
    }
    if (route === "/commands") {
      if (method !== "POST") throw new HttpError(405, "Method not allowed");
      const given = await body(req);
      stillLinked();
      const entity = findRoom(given.room);
      const command = given.command;
      if (!command || typeof command !== "object" || Array.isArray(command) || !actions.includes(command.action)) throw new HttpError(400, "Unknown command action");
      if (command.action === "seek" && (!finite(command.positionMs) || command.positionMs < 0)) throw new HttpError(400, "positionMs must be nonnegative milliseconds");
      if (command.action === "volume" && (!finite(command.level) || command.level < 0 || command.level > 1)) throw new HttpError(400, "level must be from 0 to 1");
      if (command.action === "repeat" && !["off", "all", "one"].includes(command.mode)) throw new HttpError(400, "Invalid repeat mode");
      if (command.action === "shuffle" && typeof command.on !== "boolean") throw new HttpError(400, "on must be boolean");
      if (command.tracks !== undefined && (!Array.isArray(command.tracks) || command.tracks.length > MAX_TRACKS)) throw new HttpError(400, "Invalid tracks array");
      for (const field of ["listId", "snapshot"]) if (command[field] !== undefined && (typeof command[field] !== "string" || !/^[A-Za-z0-9._:-]{1,80}$/.test(command[field]))) throw new HttpError(400, `Invalid ${field}`);
      if (["playList", "enqueue", "branchOff", "setUpcoming"].includes(command.action) && !Array.isArray(command.tracks) && typeof command.listId !== "string") throw new HttpError(400, "tracks or listId is required");
      if (command.start !== undefined && (!Number.isSafeInteger(command.start) || command.start < 0)) throw new HttpError(400, "Invalid start index");
      if (command.action === "jump" && typeof (command.trackId ?? command.track?.id) !== "string") throw new HttpError(400, "trackId is required");
      if (given.id !== undefined && (typeof given.id !== "string" || !/^[A-Za-z0-9._:-]{1,80}$/.test(given.id))) throw new HttpError(400, "Invalid request id");
      pruneReceipts();
      const requestId = given.id ?? randomBytes(8).toString("hex");
      const fingerprint = sha256(JSON.stringify({ entity, command }));
      const previous = requests.get(requestId);
      if (previous && previous.fingerprint !== fingerprint) throw new HttpError(409, "Request id already used for a different command");
      if (previous) { const result = await previous.promise; stillLinked(); return send(res, 200, result); }
      if (requests.size >= MAX_OUTBOX) throw new HttpError(429, "Too many recent commands");
      const promise = inRoom(entity, async () => {
        stillLinked();
        if (!there()) throw new HttpError(409, "Adapter is disconnected");
        const room = state.rooms[entity];
        if (["seek", "jump", "enqueue", "branchOff", "setUpcoming", "shuffle", "repeat"].includes(command.action) && !room) throw new HttpError(409, "Room has no queue");
        if (command.action === "jump" && !room.tracks.some(t => t.id === (command.trackId ?? command.track?.id))) throw new HttpError(404, "Track is not in this queue");
        const before = seq;
        const result = await runCommand(link.owner, entity, { ...command, action: command.action === "stop" ? "yield" : command.action }, stillLinked, given.via);
        stillLinked();
        return { id: requestId, result, transportCommands: [...receipts.values()].filter(r => r.entity === entity && r.n > before).map(r => r.n), now: nowView().find(r => r.entity === entity) };
      });
      requests.set(requestId, { at: Date.now(), fingerprint, promise });
      try { const result = await promise; stillLinked(); return send(res, 200, result); }
      catch (err) { if (requests.get(requestId)?.promise === promise) requests.delete(requestId); throw err; }
    }

    if (route === "/link/hello") {
      if (method !== "POST") throw new HttpError(405, "Method not allowed");
      const given = await body(req);
      stillLinked();
      state.link.base = homeBase(given.base) ?? homeBase(`http://${req.headers.host ?? ""}`) ?? state.link.base;
      if (!state.link.base) delete state.link.base;
      if (text(given.version, 40)) state.link.version = text(given.version, 40);
      // Which Home Assistant, and its rooms: the apps show both, also a room with no speaker yet.
      if (text(given.haVersion, 40)) state.link.haVersion = text(given.haVersion, 40);
      if (Array.isArray(given.areas)) state.link.areas = readAreas(given.areas);
      const listed = new Set();
      for (const raw of Array.isArray(given.players) ? given.players.slice(0, 100) : []) {
        if (!raw || !ENTITY.test(String(raw.entity))) continue;
        listed.add(raw.entity);
        const p = state.players[raw.entity];
        state.players[raw.entity] = readPlayer({ ...(p ?? {}), name: raw.name, area: raw.area, features: raw.features, gone: false });
        const report = readReport(raw);
        if (report) live.set(raw.entity, { ...(live.get(raw.entity) ?? {}), ...report });
      }
      // Still Home Assistant's, though it can't say what they do: switched off (a DLNA speaker then says it can't do a
      // thing), or Home Assistant is only starting and they aren't up yet. They stay, as not reachable.
      const away = new Set((Array.isArray(given.away) ? given.away.slice(0, 500) : []).filter((entity) => typeof entity === "string"));
      // A speaker Home Assistant doesn't have any more: kept with its settings, not shown.
      for (const [entity, p] of Object.entries(state.players)) {
        if (listed.has(entity) || p.gone) continue;
        if (away.has(entity)) {
          live.set(entity, { ...(live.get(entity) ?? {}), entity, state: "unavailable", at: Date.now() });
          continue;
        }
        if (given.starting === true) continue;
        p.gone = true;
        const room = state.rooms[entity];
        if (room) await inRoom(entity, async()=>{stillLinked();await countIfDue(room);stillLinked();stop(entity, room);});
        await forgetRooms(state.link.owner, [entity]).catch(() => undefined);
        stillLinked();
      }
      seenAt = Date.now();
      await save();
      stillLinked();
      if (wasAway || listed.size) await sayRooms().catch(() => undefined);
      stillLinked();
      // Read ahead when Home Assistant comes (back): the first hand-over of a computer's copies needn't wait for it.
      if (wasAway) void serverLibrary(state.link.owner).catch(() => undefined);
      return send(res, 200, { reachable: !!base(), players: playersView() });
    }

    if (route === "/link/states") {
      if (method !== "POST") throw new HttpError(405, "Method not allowed");
      const given = await body(req);
      stillLinked();
      for (const raw of Array.isArray(given.players) ? given.players.slice(0, 100) : []) {
        const report = readReport(raw);
        if (report) await inRoom(report.entity, () => {stillLinked();return heard(report);});
      }
      stillLinked();
      return send(res, 200, { ok: true });
    }

    if (route === "/link/commands") {
      if (method !== "GET") throw new HttpError(405, "Method not allowed");
      const since = Number(url.searchParams.get("since"));
      const wait = Math.min(MAX_WAIT_SEC, Math.max(0, Number(url.searchParams.get("wait")) || 0));
      return commandsSince(res, Number.isSafeInteger(since) ? since : 0, wait);
    }

    if (route === "/now") {
      if (method !== "GET") throw new HttpError(405, "Method not allowed");
      return send(res, 200, { rooms: nowView() });
    }

    if (route === "/lists") {
      if (method !== "GET") throw new HttpError(405, "Method not allowed");
      const user = await core.userState(link.owner);
      stillLinked();
      // What of each can play here: the server's songs, and a computer's copies of them.
      const count = async (tracks) => {const songs=await onServer(link.owner,tracks);stillLinked();return songs.filter(t=>cleanTrack(t)).length;};
      const named = async (lists, nameOf) => {
        const out = [];
        for (const l of Array.isArray(lists) ? lists : []) {
          const name = text(nameOf(l), 200);
          const songs = name ? await count(l?.tracks) : 0;
          if (songs) out.push({ id: text(l?.id, 80), name, songs });
        }
        return out;
      };
      return send(res, 200, {
        liked: await count(user.docs.likes?.doc?.tracks),
        mixes: await named(user.docs.mixes?.doc?.mixes, (m) => m?.title),
        playlists: await named(user.docs.playlists?.doc?.playlists, (l) => l?.name),
      });
    }

    if (route === "/search") {
      if (method !== "GET") throw new HttpError(405, "Method not allowed");
      await owned();
      stillLinked();
      const q = text(url.searchParams.get("q"), 200);
      if (!q) return send(res, 200, { songs: [], albums: [], artists: [] });
      const items = await searchJellyfin(link.owner, q);
      stillLinked();
      return send(res, 200, {
        songs: items.map(trackOfItem).filter(Boolean),
        albums: items.filter((i) => i.Type === "MusicAlbum").map((i) => ({ id: String(i.Id), name: text(i.Name, 300), artist: text(i.AlbumArtist, 300) })),
        artists: items.filter((i) => i.Type === "MusicArtist").map((i) => ({ id: String(i.Id), name: text(i.Name, 300) })),
      });
    }

    const actionMatch = /^\/(play|pause|resume|next|previous|stop|volume)$/.exec(route);
    if (actionMatch) {
      if (method !== "POST") throw new HttpError(405, "Method not allowed");
      await owned();
      const given = await body(req);
      stillLinked();
      const entity = findRoom(given.room ?? given.raum);
      const action = actionMatch[1];
      if (action === "play") {
        const what = given.what ?? given.was;
        const list = await findList(link.owner, what);
        stillLinked();
        if (!list || !list.tracks.length) throw new HttpError(404, "Nothing of that name");
        const shuffle = given.shuffle === true || given.mischen === true || ((given.shuffle ?? given.mischen) === undefined && (list.kind === "liked" || list.kind === "artist"));
        const via = readVia(given.via) ?? { kind: "other" };
        const result = await inRoom(entity, () => {stillLinked();return startList(link.owner, entity, { tracks: list.tracks, start: 0, shuffle, context: list.name, by: given.via ? via.kind : "voice", via, authorized: stillLinked });});
        stillLinked();
        if (result !== "done") throw new HttpError(409, there() ? "None of those songs can play there" : "Adapter isn't connected");
        return send(res, 200, { room: roomName(entity), what: list.name, kind: list.kind, songs: state.rooms[entity]?.tracks.length ?? 0 });
      }
      await inRoom(entity, async () => {
        stillLinked();
        const room = state.rooms[entity];
        if(room)await countIfDue(room);
        stillLinked();
        if (action === "volume") {
          if (!finite(given.level)) throw new HttpError(400, "A level from 0 to 1");
          setVolume(entity, clamp(given.level, 0, 1) * state.players[entity].maxVolume);
          await sayRooms().catch(() => undefined);
          return;
        }
        const did = action === "pause" ? pause(entity, room) : action === "resume" ? resume(entity, room) : action === "stop" ? stop(entity, room) : false;
        if (action === "next" && room?.active) return advance(entity, room, "next", stillLinked);
        if (action === "previous" && room?.active) {
          if (positionOf(room) < RESTART_FROM_MS && room.index > 0) room.index -= 1;
          playCurrent(entity, room, 0);
          return say(entity, room);
        }
        if (did) {
          await say(entity, room);
          if (action === "resume") await claim(state.link.owner, entity, stillLinked);
        }
      });
      return send(res, 200, { room: roomName(entity), now: nowView().find((r) => r.entity === entity) ?? null });
    }

    throw new HttpError(404, "Not found");
  }

  /** The clock: presence every 40 s while linked, plays counted on the way, a word left over after a restart done. */
  function start() {
    if (ticker) return;
    ticker = setInterval(() => {
      void (async () => {
        await load();
        if (!state.link) return;
        for (const [entity, room] of Object.entries(state.rooms)) if (room.active && room.playing) await inRoom(entity, () => countIfDue(room));
        await sayRooms().catch(() => undefined);
      })().catch((err) => console.error("[ha] tick:", err.message));
    }, PRESENCE_EVERY_MS);
    ticker.unref?.();
  }

  function close() {
    clearInterval(ticker);
    ticker = null;
    for (const timer of stuckTimers.values()) clearTimeout(timer);
    stuckTimers.clear();
    for (const wake of [...waiters]) wake();
    for (const wake of [...eventWaiters]) wake();
  }

  start();
  return {
    handle,
    /** whether a device id is one of the rooms */
    isRoom: (id) => typeof id === "string" && id.startsWith(ROOM),
    commandsArrived: (owner, roomId) => commandsArrived(owner, roomId).catch((err) => console.error("[ha] commands:", err?.message ?? err)),
    close,
  };
}
