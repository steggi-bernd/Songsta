/** Shared room/queue/stream engine. Adapter transports use the versioned HTTP contract;
 * no Home Assistant runtime, MQTT broker or desktop UI is required here.
 * The HA adapter retains its existing persisted state and wire protocol.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { copyFile, readFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { isIP } from "node:net";
import { recordHaReplay } from "./ha-replay.mjs";
// The queue's rules, the very ones the computer and the phone go by (src/lib/roomRules.ts, scripts/room-rules.mjs).
import * as rules from "./queue-rules.mjs";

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
/** What the queue document holds of a long queue, and how much of that from before the song playing. */
const QUEUE_DOC_TRACKS = 500;
const QUEUE_DOC_BEHIND = 50;
/** A speaker that hasn't started a song by then didn't. */
const START_GRACE_MS = 25_000;
/** Stopped this close to its end, a song finished: a tenth of it, of a short one as much as a speaker's word may be late. */
const END_SLACK_MS = 10_000;
const endSlack = (end) => Math.min(END_SLACK_MS, Math.max(end / 10, Math.min(3000, end * 0.4)));
/** Past a song's end by this and still said to be playing: on to the next one. */
const STUCK_MS = 20_000;
/** A speaker plays its buffer to the end after this service stopped: until then "playing" doesn't prove that its stream came back. */
const RESUME_KEPT_MS = 90_000;
/** A song that ended while the integration was away (Home Assistant started anew): the next one still comes this long after. */
const MISSED_END_MS = 3 * 60_000;
/** Back to the start of the song rather than the one before, from this far in (as the apps do). */
const RESTART_FROM_MS = 3000;
/** What a speaker says this soon after a word to be silent, or to go on, it may have said before the word got there. */
const HUSH_MS = 5000;
/** Told to go on and heard of no more: looked at after this. */
const HELD_MS = 10_000;
/** A speaker that can't be reached counts as gone after this: its integration starts anew, or the Wi-Fi drops for a moment. */
const AWAY_MS = 20_000;
/** Songs in a row the server doesn't have any more that a room passes over (as the apps do, src/lib/audio.ts MAX_SKIPS). */
const MAX_GONE = 5;
/** Changes within this are told in one answer. */
const TELL_MS = 40;
/** An answer that has to wait for rooms waits this long. */
const PATIENCE_MS = 5000;
/** What came of a word is of no use to anybody this long after it. */
const RECEIPT_KEPT_MS = 10 * 60_000;
/** The longest a timer is set for at once: one of more than 24 days would go off at once, again and again. */
const DAY_MS = 24 * 60 * 60_000;
/** A note that somebody plays, and nothing newer for this long: they're gone. */
const NOTE_OLD_MS = 10 * 60_000;
// Until 2.1.0 every speaker began at this unless told otherwise: saved without having been chosen, it means nothing.
const OLD_START_VOLUME = 0.25;
const DEFAULT_MAX_VOLUME = 0.7;
// Speakers round their volume, some of them to a hundredth.
const SAME_VOLUME = 0.015;
/** A song on this Jellyfin server (src/lib/jellyfinItem.ts): only those can play from here. */
const JELLYFIN_SONG = /^jf:([A-Za-z0-9-]{32,36})$/;
const JELLYFIN_TIMEOUT_MS = 10_000;
const MAX_SEARCH = 25;
/** The server's whole song list, for the songs devices name by their own ids: read again on use after this. */
const LIBRARY_MS = 15 * 60_000;
/** Old enough to be read again only to count what of a list can play. */
const LISTS_LIBRARY_MS = 12 * 60 * 60_000;
const LIBRARY_TIMEOUT_MS = 60_000;
const LIBRARY_PAGE = 2000;
const LIBRARY_MAX = 200_000;

const text = (v, max) => (typeof v === "string" ? v.slice(0, max).trim() : "");
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");
/** What comes of it, or nothing once it takes longer than this. */
const within = (ms, promise) => {
  let timer;
  const enough = new Promise((done) => {
    timer = setTimeout(done, ms);
    timer.unref?.();
  });
  return Promise.race([promise, enough]).finally(() => clearTimeout(timer));
};
const newQueueId = () => `ha${Date.now()}${randomBytes(3).toString("hex")}`;

/** What started music from the adapter's side, as its integration says it: shown in the apps' "Recently from Home Assistant". */
const VIA_KINDS = ["voice", "automation", "script", "dashboard", "other"];
const MAX_LOG = 30;
// Speakers playing along with one room ("spiel hier auch", "überall").
const MAX_ALONG = 12;
/** What a speaker takes from the word to play until it's heard, till it has shown it itself; and the most that counts as that. */
const START_LAG_MS = 1500;
const MAX_LAG_MS = 8000;
/** A speaker's timing set by hand, either way (the apps' "Fine-tune timing"). */
const MAX_AHEAD_MS = 3000;
/**
 * A computer or a phone that leads rooms: not heard of for this long (its app closed, the computer asleep), or with
 * nothing to play for the second, the rooms stop. Paused there for the third, they're no longer its rooms: what
 * somebody starts at the computer the next morning doesn't wake the bedroom.
 */
const LEAD_SILENT_MS = 100_000;
const LEAD_EMPTY_MS = 8_000;
const LEAD_PAUSED_MS = 60 * 60_000;
/** Its song this far from where it should be: sought there. */
const LEAD_JUMP_MS = 2_500;
/** A pause said to a speaker that plays along with a device which doesn't take it (asleep): the speaker alone, after this. */
const LEAD_ANSWER_MS = 4_000;
function readVia(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const name = text(raw.name, 80);
  const said = text(raw.said, 200);
  return { kind: VIA_KINDS.includes(raw.kind) ? raw.kind : "other", ...(name ? { name } : {}), ...(said ? { said } : {}) };
}
/** The adapter's areas (Home Assistant's rooms), also those with no speaker yet. */
const readAreas = (raw) => [...new Set((Array.isArray(raw) ? raw : []).map((a) => text(a, 80)).filter(Boolean))].slice(0, 50);

/** Words as they're compared: small letters of any script, no accents, no punctuation (custom_components/songsta/names.py plain). */
export const plain = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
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

/** Shuffled with variety, the first one by somebody else than the song before it, as the apps shuffle. */
const varied = (songs, before) => rules.shuffleAfter(before, songs);
const idOf = (track) => track.id;

/** A room's list as the queue's rules know it, and what they made of it back in the room. */
const listOf = (room) => ({ queue: room.tracks, index: room.index, lineEnd: room.lineEnd ?? 0, unshuffled: room.unshuffled ?? null, branches: room.branches ?? [] });
function takeList(room, next) {
  if (next.queue) room.tracks = next.queue.slice(0, MAX_TRACKS);
  if (next.index !== undefined) room.index = clamp(next.index, 0, room.tracks.length - 1);
  if (next.lineEnd !== undefined) room.lineEnd = next.lineEnd;
  if (next.unshuffled !== undefined) room.unshuffled = next.unshuffled?.slice(0, MAX_TRACKS) ?? null;
  if (next.branches) room.branches = next.branches;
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
/** A stream ticket kept over a restart. */
function readTicket(t, owner) {
  if (!t || typeof t !== "object" || !/^[A-Za-z0-9_-]{16,64}$/.test(String(t.id)) || !finite(t.until)) return null;
  return { id: t.id, owner, item: String(t.item ?? ""), until: t.until, startMs: finite(t.startMs) ? t.startMs : 0, format: t.format === "mp3" ? "mp3" : "original", ...(t.album ? { album: String(t.album) } : {}) };
}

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
    const ticket = readTicket(room.ticket, room.owner);
    rooms[entity] = {
      owner: room.owner,
      queueId: text(room.queueId, 80) || newQueueId(),
      ...(text(room.context, 200) ? { context: text(room.context, 200) } : {}),
      tracks,
      index: clamp(Math.floor(Number(room.index) || 0), 0, tracks.length - 1),
      shuffle: room.shuffle === true,
      repeat: ["off", "all", "one"].includes(room.repeat) ? room.repeat : "off",
      unshuffled: Array.isArray(room.unshuffled) ? room.unshuffled.map(cleanTrack).filter(Boolean).slice(0, MAX_TRACKS) : null,
      // What was asked for by hand, and the branches in it, as in the apps' queues.
      lineEnd: finite(room.lineEnd) ? clamp(Math.floor(room.lineEnd), 0, tracks.length) : 0,
      branches: rules.branchesHere(room.branches, [], []),
      active: room.active === true,
      playing: room.active === true && room.playing === true,
      ...(room.over === true ? { over: true } : {}),
      positionMs: finite(room.positionMs) ? Math.max(0, room.positionMs) : 0,
      positionAt: finite(room.positionAt) ? room.positionAt : Date.now(),
      songAt: finite(room.songAt) ? room.songAt : Date.now(),
      counted: room.counted === true,
      heardMs:finite(room.heardMs)?room.heardMs:0,heardAt:Date.now(),audible:false,
      // Heard before the restart and not in the replay yet.
      ...(finite(room.unsaid?.ms) && finite(room.unsaid?.to) && cleanTrack(room.unsaid.track) ? { unsaid: { track: cleanTrack(room.unsaid.track), ms: clamp(room.unsaid.ms, 0, 10 * 60_000), to: room.unsaid.to } } : {}),
      ...(ticket ? { ticket } : {}),
      ...(text(room.by, 20) ? { by: text(room.by, 20) } : {}),
      ...(finite(room.startedAt) ? { startedAt: room.startedAt } : {}),
      ...(readVia(room.via) ? { via: readVia(room.via) } : {}),
      // Playing along: sent their song anew when the room's goes on (pending).
      ...(Array.isArray(room.with) && room.active === true
        ? { with: room.with.filter((m) => m && typeof m === "object" && ENTITY.test(String(m.entity)) && m.entity !== entity).slice(0, MAX_ALONG).map((m) => ({ entity: m.entity, playing: m.playing === true, pending: true, ...(readTicket(m.ticket, room.owner) ? { ticket: readTicket(m.ticket, room.owner) } : {}) })) }
        : {}),
    };
  }
  // A speaker plays along with one room at most, and not while it plays a list of its own.
  const along = new Set();
  for (const room of Object.values(rooms)) {
    if (!room.with) continue;
    room.with = room.with.filter((m) => !along.has(m.entity) && !rooms[m.entity]?.active && along.add(m.entity));
    if (!room.with.length) delete room.with;
  }
  // Along with a computer or a phone: they go on once that device says something again.
  const leads = Object.create(null);
  if (link) for (const [device, l] of Object.entries(r.leads && typeof r.leads === "object" ? r.leads : {})) {
    if (!text(device, 80) || l?.owner !== link.owner || !Array.isArray(l.with)) continue;
    const members = l.with.filter((m) => m && ENTITY.test(String(m.entity)) && !along.has(m.entity) && !rooms[m.entity]?.active && along.add(m.entity)).slice(0, MAX_ALONG);
    if (members.length) leads[device] = newLead(link.owner, text(l.name, 80), members.map((m) => ({ entity: m.entity, pending: true })));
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
  // Whose speakers these were, unlinked now: somebody else gives them to Songsta anew.
  const lastOwner = !link && /^[a-f0-9]{32}$/.test(String(r.lastOwner)) ? { lastOwner: r.lastOwner } : {};
  return { link, players, rooms, leads, clients, log, ...lastOwner };
}

/**
 * A computer or a phone whose music rooms play along with, kept as a room of one song: the one that device plays, as
 * this server has it (none when it hasn't). It has no list, no presence and no plays of its own; those are the device's.
 */
const newLead = (owner, name, members = []) => ({
  lead: true,
  owner,
  name,
  tracks: [],
  index: 0,
  shuffle: false,
  repeat: "off",
  active: true,
  playing: false,
  audible: false,
  positionMs: 0,
  positionAt: Date.now(),
  word: 0,
  songId: null,
  seenAt: Date.now(),
  ...(members.length ? { with: members } : {}),
});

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
    // null: as loud as the speaker is set itself.
    startVolume: finite(p.startVolume) && (p.startChosen === true || p.startVolume !== OLD_START_VOLUME) ? Math.min(level(p.startVolume, 0), maxVolume) : null,
    ...(finite(p.startVolume) && p.startChosen === true ? { startChosen: true } : {}),
    maxVolume,
    // What Songsta turned it to for its music, and how loud it was before.
    ...(finite(p.turned?.from) && finite(p.turned?.to) ? { turned: { from: level(p.turned.from, 0), to: level(p.turned.to, 0) } } : {}),
    format: p.format === "mp3" ? "mp3" : "original",
    gone: p.gone === true,
    // How long it took to start its last songs (whole files, and ones made from their middle), and its timing set by hand.
    ...(p.lags && typeof p.lags === "object" ? { lags: { whole: readLags(p.lags.whole), made: readLags(p.lags.made) } } : {}),
    ...(finite(p.aheadMs) && p.aheadMs ? { aheadMs: Math.round(clamp(p.aheadMs, -MAX_AHEAD_MS, MAX_AHEAD_MS)) } : {}),
  };
}
const readLags = (list) => (Array.isArray(list) ? list : []).filter((ms) => finite(ms) && ms >= 0 && ms <= MAX_LAG_MS).slice(-5);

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
  /**
   * Speakers Home Assistant didn't see while something was decided about their music (or that dropped out of their group
   * because of that): entity → the word that missed them, whether they hold an older song than their room's, and that
   * group. One that still plays when it's back is put right.
   */
  const missed = new Map();
  const requests = new Map();
  const actions = ["playList", "takeOver", "play", "pause", "stop", "next", "previous", "seek", "jump", "enqueue", "branchOff", "cancelBranch", "mixBranch", "setUpcoming", "shuffle", "repeat", "volume", "join", "leave", "alone", "timing"];
  function pruneReceipts() {
    const now = Date.now();
    for (const [n, receipt] of receipts) {
      if (receipt.at + RECEIPT_KEPT_MS <= now) receipts.delete(n);
      else if (receipt.state === "pending" && receipt.at + COMMAND_KEPT_MS <= now) receipt.state = "expired";
    }
    while (receipts.size > MAX_OUTBOX * 2) receipts.delete(receipts.keys().next().value);
    for (const [key, request] of requests) if (request.at + COMMAND_KEPT_MS <= now) requests.delete(key);
  }
  let seq = Date.now();
  const waiters = new Set();
  const eventWaiters = new Set();
  const eventEpoch = randomBytes(8).toString("hex");
  let eventRevision = 0;
  const revision = () => `${eventEpoch}:${eventRevision}`;
  let telling = null;
  function notifyChange() {
    eventRevision++;
    // What changes in one go (a word, the rooms, what's kept) is told once: each answer is a whole picture of all rooms.
    if (telling || !eventWaiters.size) return;
    telling = setTimeout(tellNow, TELL_MS);
    telling.unref?.();
  }
  /** At once, before a word is answered: the next one ("a bit louder" again) builds on what this one changed. */
  function tellNow() {
    if (!telling) return;
    clearTimeout(telling);
    telling = null;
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
  /** a device leading rooms that has nothing to play just now, looked at again; and a speaker's timing just changed */
  const leadTimers = new Map();
  let leadWord = Date.now();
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
          // Not to be read just now (the disk, not what's in it): tried again at the next request, or the link would be gone.
          if (err.code && err.code !== "ENOENT") {
            loading = null;
            console.error("[ha] state not readable now:", err.message);
            throw new HttpError(503, "The adapter's state can't be read just now");
          }
          if (err.code !== "ENOENT") {
            console.error("[ha] unreadable state, starting without a link:", err.message);
            // Kept aside, before the next write goes over it.
            await copyFile(file, `${file}.unreadable-${Date.now()}`).catch(() => undefined);
          }
          next = readState(null, ENTITY, adapterName);
        }
        for (const [entity, room] of Object.entries(next.rooms)) {
          if (room.ticket) tickets.set(room.ticket.id, room.ticket);
          for (const m of room.with ?? []) if (m.ticket) tickets.set(m.ticket.id, m.ticket);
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

  /** What only matters while this service runs isn't kept. */
  const lasting = ({ resume: _resume, started: _started, sentAt: _sentAt, old: _old, word: _word, leaderWord: _leaderWord, hushed: _hushed, goesOn: _goesOn, late: _late, zeroAt: _zeroAt, ...rest }) => rest;
  /** what's to be written next, while another write is under way: { text, run } */
  let nextSave = null;
  /** how often the state was written, or is to be */
  let saves = 0;
  /** The state as it is now, on disk. Of several asked for during a write, the last one is written, for all of them. */
  function save() {
    saves++;
    for (const [device, lead] of Object.entries(state.leads)) if (!lead.with?.length) delete state.leads[device];
    const rooms = {};
    for (const [entity, room] of Object.entries(state.rooms)) {
      // Where a playing song stands now, not where its speaker last said: after a restart it goes on from there.
      rooms[entity] = { ...lasting(room), ...(room.active && room.playing ? { positionMs: Math.round(positionOf(room)), positionAt: Date.now() } : {}), ...(room.with ? { with: room.with.map(lasting) } : {}) };
    }
    const leads = Object.fromEntries(Object.entries(state.leads).map(([device, l]) => [device, { owner: l.owner, name: l.name, with: l.with.map((m) => ({ entity: m.entity })) }]));
    const text = JSON.stringify({ ...state, rooms, leads });
    if (nextSave) {
      nextSave.text = text;
      return nextSave.run;
    }
    const mine = (nextSave = { text });
    mine.run = saving
      .then(() => {
        nextSave = null;
        return core.writeAtomic(file, mine.text, true);
      })
      .then(notifyChange);
    saving = mine.run.catch((err) => console.error("[ha] state not written:", err.message));
    return mine.run;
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

  /** room → the one it waits for from within its own turn: { other, give }; `give` ends a wait that needn't be */
  const waits = new Map();
  /** Whether that room waits for this one, itself or through others; if one of them needn't wait, it goes on instead. */
  function waitsForUs(entity, other) {
    const round = [];
    for (let at = waits.get(other); at && round.length < waits.size; at = waits.get(at.other)) {
      round.push(at);
      if (at.other !== entity) continue;
      const may = round.find((w) => w.give);
      may?.give();
      return !may;
    }
    return false;
  }
  /**
   * In another room's turn, from within one's own. Two rooms told to join each other would wait for each other for ever,
   * and no word would reach either any more: the second one goes without (`undefined`), what the first one wants is done.
   */
  async function inTurnOf(entity, other, run) {
    if (waitsForUs(entity, other)) return undefined;
    const mine = { other };
    waits.set(entity, mine);
    try {
      return await inRoom(other, run);
    } finally {
      if (waits.get(entity) === mine) waits.delete(entity);
    }
  }
  /** What that room is at is done; not waited for for ever, nor where it waits for this one. */
  async function settled(entity, other) {
    if (waitsForUs(entity, other)) return;
    const mine = { other };
    const given = new Promise((done) => { mine.give = done; });
    waits.set(entity, mine);
    await within(JELLYFIN_TIMEOUT_MS, Promise.race([inRoom(other, () => undefined), given]));
    if (waits.get(entity) === mine) waits.delete(entity);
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

  /**
   * The room this speaker plays along with: its speaker, its room, and this one's place in it. Or the computer or phone
   * (`device`) it plays along with, whose music stands in `state.leads` as a room of one song.
   */
  function leaderOf(entity) {
    for (const [leader, room] of Object.entries(state?.rooms ?? {})) {
      const member = room.active ? room.with?.find((m) => m.entity === entity) : null;
      if (member) return { leader, room, member };
    }
    for (const [device, room] of Object.entries(state?.leads ?? {})) {
      const member = room.with?.find((m) => m.entity === entity);
      if (member) return { leader: leadKey(device), room, member, device };
    }
    return null;
  }
  const leadKey = (device) => `device:${device}`;
  /** A room with the speakers playing along, as the apps show it: "Küche · Echo + Schlafzimmer". */
  const groupName = (entity) => {
    const room = state.rooms[entity];
    const along = room?.active ? room.with ?? [] : [];
    return [roomName(entity), ...along.map((m) => state.players[m.entity]?.area || playerName(state.players[m.entity], m.entity))].join(" + ").slice(0, 80);
  };

  /** Where a room's song stands now (ms). */
  function positionOf(room) {
    const track = room.tracks[room.index];
    const at = room.positionMs + (room.playing && room.audible && (room.lead || there()) ? Math.max(0, Date.now() - room.positionAt) : 0);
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
    // (Home Assistant passes over a speaker it doesn't see, and says nothing of it.)
    if (command.type !== "volume") {
      if (live.get(command.entity)?.state !== "unavailable") missed.delete(command.entity);
      else missed.set(command.entity, { type: command.type, older: command.type === "play" || !!missed.get(command.entity)?.older });
    }
    seq = Math.max(seq + 1, now);
    outbox.push({ n: seq, at: now, ...command });
    receipts.set(seq, { n: seq, entity: command.entity, type: command.type, at: now, state: "pending" });
    pruneReceipts();
    outbox = outbox.filter((c) => now - c.at <= COMMAND_KEPT_MS).slice(-MAX_OUTBOX);
    const n = seq;
    for (const wake of [...waiters]) wake();
    notifyChange();
    // (After it: the music doesn't end louder than it was.)
    if (command.type === "stop") turnBack(command.entity);
    return n;
  }

  /** Its song is on the way to the speaker: the integration hasn't said yet that it handed it over. */
  function awaitsPlay(entity) {
    pruneReceipts();
    return [...receipts.values()].some((r) => r.entity === entity && r.type === "play" && r.state === "pending");
  }
  /** A song (of a room, or of a speaker along with it) that hasn't begun yet, and still may. */
  const isComing = (entity, x) => !x.started && (Date.now() - (x.sentAt ?? 0) < START_GRACE_MS || awaitsPlay(entity));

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
        // (A play session of its own: Jellyfin names what it makes after the song and the session, not after where it
        // begins. Sought twice, or for two speakers, the second one got what was made for the first.)
        ? `/Audio/${t.item}/stream.mp3?static=false&audioCodec=mp3&audioBitRate=320000&playSessionId=${sha256(t.id).slice(0, 32)}${t.startMs > 0 ? `&startTimeTicks=${t.startMs * 10_000}` : ""}`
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
    if (!cover && up.status === 404) void songGone(t.id).catch(() => undefined);
    if (!cover && up.ok) delete t.broken;
    res.writeHead(up.status, out);
    if (req.method === "HEAD" || !up.body) return res.end();
    Readable.fromWeb(up.body)
      .on("error", () => {
        // (Jellyfin's end broke off, not the speaker's.)
        if (!cover && !res.destroyed) t.broken = true;
        res.destroy();
      })
      .pipe(res);
  }

  /**
   * The server doesn't have a room's song any more: on to the next one, as the apps do. After a few of them in a row (its
   * drive is away) the room stops.
   */
  async function songGone(ticketId) {
    const entity = Object.keys(state.rooms).find((e) => state.rooms[e].ticket?.id === ticketId);
    if (!entity) return;
    await inRoom(entity, async () => {
      const room = state.rooms[entity];
      if (!room?.active || !room.playing || room.started || room.ticket?.id !== ticketId) return;
      room.gone = (room.gone ?? 0) + 1;
      if (room.gone <= MAX_GONE) return advance(entity, room, "next");
      delete room.gone;
      return giveUp(entity, room, "The server doesn't have these songs any more");
    });
  }

  /** The stream of a song broke off at the server's end, and nobody stopped it: it goes on, though not again and again at one place. */
  function brokeOff(x, room) {
    const at = positionOf(room);
    const id = room.tracks[room.index]?.id;
    if (!tickets.get(x.ticket?.id)?.broken || (x.broke?.id === id && at - x.broke.at < 5000)) return false;
    x.broke = { id, at };
    return true;
  }

  /* ------------------------------------------------------------------ what the rooms say */

  function presenceDoc(entity) {
    const p = state.players[entity];
    const along = leaderOf(entity);
    const room = along ? along.room : state.rooms[entity];
    const heard = live.get(entity);
    const active = !!room?.active;
    const track = active ? (room.tracks[room.index] ?? null) : null;
    const max = p.maxVolume || 1;
    return {
      name: along ? roomName(entity) : groupName(entity),
      kind: "room",
      playing: !!(active && room.playing && (!along || along.member.playing)),
      positionMs: active ? Math.round(positionOf(room)) : 0,
      durationMs: track ? Math.round((track.duration || 0) * 1000) : 0,
      track,
      ...(active && !room.lead ? { queueId: room.queueId, shuffle: room.shuffle, repeat: room.repeat, ...(room.context ? { context: room.context } : {}) } : {}),
      // Along with a computer or a phone, the music is that device's: nobody follows this room for it, or stops it here.
      ...(along?.device ? { separate: true } : {}),
      // The slider's whole way is what this speaker may get: its highest volume is the top.
      ...(finite(heard?.volume) ? { volume: Math.round(clamp(heard.volume / max, 0, 1) * 1000) / 1000 } : {}),
      abilities: ["lists", "kept", "handover", "branches"],
      room: {
        area: p.area,
        player: playerName(p, entity),
        entity,
        state: heard?.state ?? "unknown",
        ...(room?.by && active ? { by: room.by } : {}),
        ...(along ? { along: along.device ?? roomIdOf(along.leader) } : active && room.with?.length ? { with: room.with.map((m) => roomIdOf(m.entity)) } : {}),
        // That device plays a song this server doesn't have: silent here until the next one.
        ...(along?.device && along.room.songId && !track ? { missing: true } : {}),
        ...(p.aheadMs ? { aheadMs: p.aheadMs } : {}),
      },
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
      const from = room.tracks.length > QUEUE_DOC_TRACKS ? clamp(room.index - QUEUE_DOC_BEHIND, 0, room.tracks.length - QUEUE_DOC_TRACKS) : 0;
      const tracks = room.tracks.slice(from, from + QUEUE_DOC_TRACKS);
      const end = from + tracks.length;
      shownUpTo.set(room, end < room.tracks.length && end > room.index + 1 ? { track: tracks[tracks.length - 1], ahead: end - 1 - room.index } : null);
      await core.write(user, "queue", undefined, {
        id: room.queueId,
        tracks,
        from,
        total: room.tracks.length,
        lineEnd: Math.max(0, (room.lineEnd ?? 0) - from),
        branches: (room.branches ?? []).map((b) => ({ ...b, ids: b.ids.slice(0, QUEUE_DOC_TRACKS) })),
        ...(room.shuffle && room.unshuffled ? { unshuffled: rules.listAround(room.unshuffled, track.id, QUEUE_DOC_BEHIND, QUEUE_DOC_TRACKS - QUEUE_DOC_BEHIND) } : {}),
        ...context,
      });
    }
    await core.write(user, "position", undefined, {
      device: { id: roomIdOf(entity), name: groupName(entity) },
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

  /** What each branch of a room changed, while it can still be taken back; the last song of a long list the apps were shown. In memory only. */
  const undos = new WeakMap();
  const shownUpTo = new WeakMap();
  const undosOf = (room) => {
    if (!undos.has(room)) undos.set(room, new Map());
    return undos.get(room);
  };

  /** The branches as the room's list stands now: another song is on. */
  function tendList(room) {
    const next = rules.tended(listOf(room));
    if (next) takeList(room, next);
  }

  /** A branch of a room taken back. Answers whether there was one of that name. */
  function dropBranch(room, name) {
    const branch = (room.branches ?? []).find((b) => b.name === name);
    if (!branch) return false;
    takeList(room, rules.takeBack(listOf(room), branch, undosOf(room).get(name)));
    undosOf(room).delete(name);
    return true;
  }

  /** Whether the shared documents are this room's to write: it plays, they're about it already, or nobody else plays. */
  async function speaks(entity, room) {
    if (room.playing) return true;
    const note = readNote((await core.userState(room.owner)).docs.position?.doc);
    return !note?.playing || note.device.id === roomIdOf(entity) || Date.now() - note.at > NOTE_OLD_MS;
  }

  /**
   * Said everywhere: the presence at once, the shared documents too when the room is the one playing (a device says its
   * own). What can't be written (a full disk) keeps nobody from their music: the words to the speakers are out already.
   */
  async function say(entity, room, withQueue = false) {
    if (room?.with?.length) mirror(entity, room);
    await save().catch(() => undefined);
    await sayRooms().catch((err) => console.error("[ha] presence not written:", err.message));
    if (!room?.active || room.lead) return countingRooms.get(room);
    try {
      if (await speaks(entity, room)) await sayPlayback(entity, room, withQueue);
    } catch (err) {
      console.error("[ha] playback not written:", err.message);
    }
    await countingRooms.get(room);
  }

  /* ------------------------------------------------------------------ playing */

  const dueMs = (track) => Math.min(240_000, Math.max(30_000, ((track?.duration || 0) * 1000) / 2));
  /** While a room plays on, its listening goes into the shared replay this often; at once when something changes there. */
  const HEARD_SAID_MS = 60_000;
  /** What of it waits at most for a replay that can't be written. */
  const MAX_UNSAID_MS = 10 * 60_000;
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

  /**
   * What was heard of a room's song until now is that song's: noted at once, so the room can go on to something else, and
   * written behind it, since a word to a speaker waits for no disk (`say` ends when it's written). A play for the shared
   * history comes of it once the song played long enough (the apps' rule: half, 30 s at least, 4 minutes at most).
   * `playsOn`: nothing changes for the room, its speaker just says every few seconds that it still plays.
   */
  function countIfDue(room, playsOn = false) {
    const before = countingRooms.get(room) ?? Promise.resolve();
    const heard = hearUntilNow(room, playsOn);
    if (!heard) return before;
    const task = before.then(() => writeHeard(room, heard));
    countingRooms.set(room, task);
    void task.finally(() => { if (countingRooms.get(room) === task) countingRooms.delete(room); });
    return task;
  }
  /** The time heard since the last look, for the song on: what's to be written of it now, or nothing yet. */
  function hearUntilNow(room, playsOn) {
    const track = room.tracks[room.index];
    // (Along with a computer or a phone, the play is that device's.)
    if(!track||room.lead)return null;
    const ending=endingRooms.get(room),now=ending?.at??Date.now(),since=room.heardAt??now;
    const remaining=track.duration>0?Math.max(0,track.duration*1000-room.positionMs-Math.max(0,since-room.positionAt)):Infinity;
    const elapsed=(ending?.audible??(room.audible&&room.playing&&there()))?Math.min(remaining,Math.max(0,now-since)):0;
    const spans = [];
    const take = () => {
      spans.push(room.unsaid);
      delete room.unsaid;
    };
    if (elapsed) {
      // Of the song before, or from before a pause: said by itself.
      if (room.unsaid && (room.unsaid.track.id !== track.id || now - elapsed - room.unsaid.to > 1000)) take();
      room.unsaid = { ...room.unsaid, track, ms: (room.unsaid?.ms ?? 0) + elapsed, to: now };
      room.heardMs = (room.heardMs ?? 0) + elapsed;
    }
    room.heardAt = now;
    const due = !room.counted && (room.heardMs ?? 0) >= dueMs(track) && now >= (room.countAgain ?? 0);
    // Written every few seconds, the replay had each device at home fetch it as often while a room played.
    if (room.unsaid && (!playsOn || due || (room.unsaid.ms >= HEARD_SAID_MS && now >= (room.unsaid.again ?? 0)))) take();
    if (!due) return spans.length ? { spans, saves } : null;
    room.counted = true;
    return { spans, saves, now, track, listen: { at: room.songAt, id: track.id, title: track.title, artist: track.artist, ms: Math.round((track.duration||0)*1000), ...(track.album ? { album: track.album } : {}) } };
  }
  /** What was heard goes into the shared replay, and the play into the history. The music goes on, also where that fails. */
  async function writeHeard(room, { spans, saves: before, now, track, listen }) {
    let written = false;
    for (const heard of spans) {
      try {
        await recordHaReplay(core, room.owner, heard.track, heard.ms, heard.to, { device: LISTEN_DEVICE });
        written = true;
      } catch (err) {
        console.error("[ha] listening not written:", err.message);
        // Tried again in a minute, though not for ever, nor over what was heard of another song since.
        const since = room.unsaid;
        const goesOn = !since || (since.track.id === heard.track.id && since.to - since.ms - heard.to <= 1000);
        const ms = heard.ms + (since?.ms ?? 0);
        if (goesOn && ms < MAX_UNSAID_MS) room.unsaid = { track: heard.track, ms, to: since?.to ?? heard.to, again: Date.now() + HEARD_SAID_MS };
      }
    }
    if (listen) {
      try {
        await core.appendListens(await core.userState(room.owner), LISTEN_DEVICE, [listen]);
        await recordHaReplay(core, room.owner, track, 0, now, { play: true, device: LISTEN_DEVICE });
        written = true;
      } catch (err) {
        console.error("[ha] a play wasn't counted:", err.message);
        if (room.songAt === listen.at) Object.assign(room, { counted: false, countAgain: now + HEARD_SAID_MS });
      }
    }
    // Not said once more after a restart: the state no longer has it, unless it was written meanwhile anyway.
    if (written && saves === before) await save().catch(() => undefined);
  }
  /** A word that leaves the music as it is: what was heard is written with the next that doesn't, or once a minute. */
  const LEAVES_THE_MUSIC = ["volume", "timing", "repeat", "shuffle", "enqueue", "branchOff", "cancelBranch", "mixBranch", "setUpcoming"];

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
    }, clamp(left, 1000, DAY_MS));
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

  /** What a speaker says now may mean nothing yet: heard once more after this, unless it says something else until then. */
  function hearAgain(entity, ms) {
    clearTimeout(stuckTimers.get(entity));
    const timer = setTimeout(() => {
      stuckTimers.delete(entity);
      void inRoom(entity, async () => {
        const last = live.get(entity);
        if (!last || !there()) return;
        await heard({ entity, state: last.state, foreign: last.foreign, at: Date.now(), ...(last.state === "playing" && finite(last.positionMs) ? { positionMs: last.positionMs + Date.now() - last.positionAt } : {}) }, true);
      }).catch(() => undefined);
    }, ms);
    timer.unref?.();
    stuckTimers.set(entity, timer);
  }

  /** A speaker that couldn't go on with the song it held (it lost it in a long pause): it gets it anew, from there. */
  async function sentAnew(receipt) {
    const { entity } = receipt;
    const along = leaderOf(entity);
    if (along) {
      if (!along.room.playing || along.member.goesOn?.word !== receipt.n) return;
      sendAlong(along.room, along.member);
      return sayRooms().catch(() => undefined);
    }
    const room = state.rooms[entity];
    if (!room?.active || !room.playing || room.goesOn?.word !== receipt.n) return;
    playCurrent(entity, room, room.positionMs);
    await say(entity, room);
  }

  /** A song the speaker didn't take (it's unplugged, it can't play the file): the room stops there, with the reason. */
  async function refused(receipt) {
    const { entity } = receipt;
    const along = leaderOf(entity);
    if (along) {
      if (along.member.word !== receipt.n || along.member.started) return;
      live.set(entity, { ...(live.get(entity) ?? { entity, state: "unknown", at: Date.now() }), error: receipt.error });
      if (dropAlong(along.room, entity, true)) void inRoom(along.leader, () => say(along.leader, along.room)).catch(() => undefined);
      return;
    }
    const room = state.rooms[entity];
    if (!state.players[entity]?.on || !room?.active || !room.playing || room.started || room.word !== receipt.n) return;
    return giveUp(entity, room, receipt.error);
  }

  /** The room stops where it is, its speaker silent already, with the reason. */
  async function giveUp(entity, room, error) {
    live.set(entity, { ...(live.get(entity) ?? { entity, state: "unknown", at: Date.now() }), error });
    room.positionMs = positionOf(room);
    room.positionAt = Date.now();
    room.playing = false;
    room.audible = false;
    watchEnd(entity, room);
    await say(entity, room);
  }

  /** Where a speaker is in the stream it plays right now. */
  function clockOf(entity) {
    const said = live.get(entity);
    return said?.state === "playing" && !said.foreign && finite(said.positionMs) ? { positionMs: said.positionMs, at: said.positionAt } : null;
  }
  /**
   * It was just given a song, and still says where it is in the one before: further in than the new one can be by now,
   * and right where the old one would be. Taken for the new one, that moved the seek bar everywhere, and the moment of
   * silence between the two counted as stopped by hand.
   */
  function stillOnTheOld(x, report) {
    if (!x?.old || x.started || report.state !== "playing" || !finite(report.positionMs)) return false;
    const now = Date.now();
    return report.positionMs > now - x.sentAt + 1500 && Math.abs(report.positionMs - (x.old.positionMs + now - x.old.at)) < 3000;
  }

  /** The room's song, sent to its speaker from `positionMs` on. */
  function playCurrent(entity, room, positionMs = 0) {
    // Silent until now, as loud as the speaker is itself: the music had moved elsewhere, or its list was over.
    if (!room.active || room.over) for (const e of [entity, ...(room.with ?? []).map((m) => m.entity)]) turnToStart(e);
    delete room.over;
    tendList(room);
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
    delete room.sought;
    delete room.hushed;
    delete room.goesOn;
    room.audible=false;room.heardAt=Date.now();
    room.sentAt = Date.now();
    room.old = clockOf(entity);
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
    void countIfDue(room);
    authorized();
    if(state.rooms[entity]!==room||state.link?.owner!==room.owner)return;
    let next = how === "finished" && room.repeat === "one" ? room.index : room.index + 1;
    let around = false;
    if (next >= room.tracks.length) {
      if (room.repeat !== "all") {
        // The list is over: the room stops at its last song.
        room.playing = false;
        room.positionMs = 0;
        room.positionAt = Date.now();
        retire(room.ticket);
        if (how !== "finished") {
          room.hushed = Date.now();
          tell({ type: "stop", entity });
        } else turnBack(entity);
        for (const m of room.with ?? []) turnBack(m.entity);
        room.over = true;
        watchEnd(entity, room);
        return say(entity, room);
      }
      next = 0;
      const again = rules.roundAgain(listOf(room));
      if (again) {
        takeList(room, again);
        undosOf(room).clear();
        changed(room);
        around = true;
      }
    }
    room.index = next;
    playCurrent(entity, room, 0);
    await say(entity, room, around);
  }

  function pause(entity, room) {
    if (!room?.active) return false;
    if (!room.playing) {
      // Silent only while somebody talks to it, it would go on afterwards, by itself or by its integration's word.
      if (live.get(entity)?.talk) {
        room.hushed = Date.now();
        tell({ type: "pause", entity });
      }
      return false;
    }
    room.positionMs = positionOf(room);
    room.positionAt = Date.now();
    room.playing = false;
    room.audible=false;
    room.hushed = Date.now();
    delete room.goesOn;
    tell({ type: "pause", entity });
    watchEnd(entity, room);
    return true;
  }

  /** Whether a speaker can still fetch the rest of its song: after a pause of hours its ticket has run out, or its stream broke off. */
  const lasts = (ticket, room) => {
    const kept = tickets.get(ticket?.id);
    return !!kept && !kept.broken && kept.until > Date.now() + Math.max(0, (room.tracks[room.index]?.duration ?? 0) * 1000 - positionOf(room));
  };

  function resume(entity, room) {
    if (!room) return false;
    if (room.active && room.playing) return false;
    const heard = live.get(entity);
    // (Sought meanwhile: what it holds is elsewhere in the song.)
    const holding = room.active && heard?.state === "paused" && !heard.foreign && lasts(room.ticket, room) && !room.sought;
    if (holding) {
      room.playing = true;
      room.audible=false;room.heardAt=Date.now();
      room.positionAt = Date.now();
      delete room.hushed;
      room.goesOn = { word: tell({ type: "resume", entity }), at: Date.now() };
      hearAgain(entity, HELD_MS);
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

  /* ------------------------------------------------------------------ playing along: "spiel hier auch", "überall" */

  /**
   * The speakers playing along with a room: its song from where it is, paused and going on with it, and no more when the
   * room's music stops. They don't go on by themselves: the room's song is theirs, its end is theirs too.
   */
  function mirror(entity, room) {
    const track = room.tracks[room.index];
    const keep = [];
    for (const m of room.with ?? []) {
      const p = state.players[m.entity];
      if (room.lead && !track && p?.on && !p.gone && !state.rooms[m.entity]?.active) {
        // The device plays something this server doesn't have (or nothing just now): silent, and along again after it.
        if (m.playing || m.ticket) tell({ type: "stop", entity: m.entity });
        retire(m.ticket);
        keep.push({ entity: m.entity, playing: false, pending: true });
        continue;
      }
      if (!room.active || !track || !p?.on || p.gone || state.rooms[m.entity]?.active) {
        if (p?.on && !p.gone && !state.rooms[m.entity]?.active && (m.playing || m.ticket)) tell({ type: "stop", entity: m.entity });
        retire(m.ticket);
        continue;
      }
      keep.push(m);
      if (room.playing) {
        if (m.leaderWord !== room.word || !m.ticket || m.pending) sendAlong(room, m);
        else if (!m.playing) bringBack(room, m);
      } else if (m.playing || m.talked) {
        // (Also one that's only silent while somebody talks to it: it would go on by itself.)
        m.playing = false;
        delete m.talked;
        delete m.goesOn;
        m.heldAt = positionOf(room);
        tell({ type: "pause", entity: m.entity });
      }
    }
    if (keep.length) room.with = keep;
    else delete room.with;
  }

  /**
   * A speaker playing along goes on: held where the room paused with it, it goes on by itself; silent while the room
   * played on (somebody talked to it), it gets the room's song from where the room is now.
   */
  function bringBack(room, m) {
    const heard = live.get(m.entity);
    const held = heard?.state === "paused" && !heard.foreign && lasts(m.ticket, room) && m.leaderWord === room.word && finite(m.heldAt) && Math.abs(positionOf(room) - m.heldAt) < 1500;
    if (!held) return sendAlong(room, m);
    m.playing = true;
    m.sentAt = Date.now();
    delete m.heldAt;
    delete m.talked;
    m.word = tell({ type: "resume", entity: m.entity });
    m.goesOn = { word: m.word, at: Date.now() };
    hearAgain(m.entity, HELD_MS);
  }

  /** How long this speaker takes from the word to play until it's heard: the middle one of its last starts. */
  function lagOf(entity, made) {
    const lags = state.players[entity]?.lags;
    const own = (made ? [lags?.made, lags?.whole] : [lags?.whole, lags?.made]).find((list) => list?.length);
    return own ? [...own].sort((a, b) => a - b)[own.length >> 1] : START_LAG_MS;
  }
  function learnLag(entity, { kind, took }) {
    const p = state.players[entity];
    if (!p || took < 0 || took > MAX_LAG_MS) return;
    p.lags = { whole: [], made: [], ...p.lags };
    p.lags[kind] = [...p.lags[kind], Math.round(took)].slice(-5);
  }
  /**
   * A song is heard now where it was sent (x: a room, or a speaker along with it): how long that took is learnt, and when
   * its beginning was. Its position, where it says one, tells when it really began. True: it's well behind the others, who are `there` by now,
   * because it had to wait for the end of a talk, or until the speaker was on. Then it gets its song anew, in step with them.
   */
  function begins(entity, x, report, there) {
    const from = x.ticket?.startMs ?? 0;
    const at = finite(report.positionMs) ? report.positionMs : 0;
    const start = { kind: from > 0 ? "made" : "whole", took: Date.now() - (x.sentAt ?? 0) - at };
    const before = x.late;
    delete x.late;
    if (!before && start.took - lagOf(entity, from > 0) > LEAD_JUMP_MS && there - from - at > LEAD_JUMP_MS) {
      x.late = start;
      return true;
    }
    x.zeroAt = Date.now() - from - at;
    // (As long the second time: that's how slow it is.)
    if (before && Math.abs(before.took - start.took) <= LEAD_JUMP_MS) learnLag(entity, before);
    learnLag(entity, start);
    return false;
  }

  /**
   * The room's song to a speaker playing along, from where the room will be in it by the time the speaker is heard.
   * Where a song begins in a room, it begins at the same word for all of them, from its start; a computer or phone is
   * already playing it by then.
   */
  function sendAlong(room, m) {
    const track = room.tracks[room.index];
    const end = (track.duration || 0) * 1000;
    const now = positionOf(room);
    const leader = room.lead ? null : Object.keys(state.rooms).find((entity) => state.rooms[entity] === room);
    const nudge = (state.players[m.entity]?.aheadMs ?? 0) - (state.players[leader]?.aheadMs ?? 0);
    const at = now + (room.lead || now >= 3000 ? lagOf(m.entity, true) : 0) + nudge;
    const from = end > 0 ? clamp(at, 0, Math.max(0, end - 1000)) : Math.max(0, at);
    const start = from >= (room.lead || nudge ? 500 : 3000) ? from : 0;
    retire(m.ticket);
    m.ticket = makeTicket(room.owner, track, state.players[m.entity]?.format, start);
    m.playing = true;
    m.started = false;
    m.sentAt = Date.now();
    m.old = clockOf(m.entity);
    m.leaderWord = room.word;
    delete m.pending;
    delete m.heldAt;
    delete m.talked;
    delete m.goesOn;
    m.word = tell({
      type: "play",
      entity: m.entity,
      url: streamUrl(m.ticket),
      cover: coverUrl(m.ticket),
      title: track.title,
      artist: track.artist,
      ...(track.album ? { album: track.album } : {}),
      durationMs: Math.round(end),
      positionMs: start,
      contentType: start > 0 || m.ticket.format === "mp3" ? "audio/mpeg" : "music",
    });
  }

  /** A speaker no longer plays along; `quiet`: it stopped by itself, or plays something else now, and no word ends that. */
  function dropAlong(room, entity, quiet = false) {
    const m = room.with?.find((x) => x.entity === entity);
    if (!m) return false;
    room.with = room.with.filter((x) => x !== m);
    if (!room.with.length) delete room.with;
    retire(m.ticket);
    if (!quiet) tell({ type: "stop", entity });
    return true;
  }

  /**
   * A speaker playing along takes the room's lead, with the others still along (or none, alone); the speaker that led
   * stops, or plays along itself (keep). For "hier nicht mehr" in the room that leads, and "nur noch hier" where one only
   * plays along.
   */
  function handOver(leader, room, to, { alone = false, keep = false, quiet = false } = {}) {
    const m = room.with?.find((x) => x.entity === to);
    if (!m) return null;
    const now = Date.now();
    const rest = alone ? [] : room.with.filter((x) => x !== m);
    for (const x of alone ? room.with.filter((y) => y !== m) : []) {
      retire(x.ticket);
      tell({ type: "stop", entity: x.entity });
    }
    // (It's heard already: it says nothing of itself again before its song ends.)
    const audible = m.playing && !!m.started && live.get(to)?.state === "playing";
    const next = { ...room, ticket: m.ticket, word: m.word, started: m.started, sentAt: m.sentAt, playing: room.playing && m.playing, audible, heardAt: now, positionMs: positionOf(room), positionAt: now };
    for (const x of rest) x.leaderWord = next.word;
    if (keep) rest.push({ entity: leader, playing: room.playing, ticket: room.ticket, word: room.word, leaderWord: next.word, started: room.started, sentAt: room.sentAt });
    if (rest.length) next.with = rest;
    else delete next.with;
    delete next.resume;
    room.active = false;
    room.playing = false;
    room.audible = false;
    delete room.with;
    // (Heard in the room that led and not written yet: the new one says it, once.)
    delete room.unsaid;
    if (!keep) {
      retire(room.ticket);
      if (!quiet) tell({ type: "stop", entity: leader });
    }
    state.rooms[to] = next;
    watchEnd(leader, room);
    watchEnd(to, next);
    return next;
  }

  /**
   * "Spiel hier auch": this speaker plays along with the room that plays (or the one named, or a computer or a phone by
   * its device id). "elsewhere": the music is on a computer or a phone and this server hasn't got it; "nothing": no music
   * anywhere.
   */
  async function join(owner, entity, command, authorized) {
    let user = await core.userState(owner);
    authorized();
    if (state.link?.owner !== owner) return "declined";
    const named = typeof command.to === "string" ? entityOf(command.to) ?? (ENTITY.test(command.to) ? command.to : null) : null;
    if (typeof command.to === "string" && !named && Object.hasOwn(user.devices, command.to)) return joinDevice(owner, entity, command.to, authorized);
    if (named && named !== entity) {
      // Its music may only just be on its way there (several rooms chosen at once: the first one starts, the others
      // come along).
      await settled(entity, named);
      user = await core.userState(owner);
      authorized();
      if (state.link?.owner !== owner) return "declined";
    }
    const leading = (e) => (state.rooms[e]?.active ? e : leaderOf(e)?.leader ?? null);
    const doc = readNote(user.docs.position?.doc);
    const fromDoc = doc ? entityOf(doc.device.id) : null;
    const playing = Object.entries(state.rooms).filter(([, r]) => r.active && r.playing && r.owner === owner).map(([e]) => e);
    const target = (named && leading(named)) || (fromDoc && leading(fromDoc)) || playing[0] || null;
    // The room named plays along with a computer or a phone itself: along with that one, then.
    const led = Object.entries(state.leads).find(([device]) => target === leadKey(device))?.[0];
    if (led) return joinDevice(owner, entity, led, authorized);
    if (!target) {
      if (!doc?.playing || fromDoc || Date.now() - doc.at >= NOTE_OLD_MS) return "nothing";
      const along = await joinDevice(owner, entity, doc.device.id, authorized, true);
      return along === "nothing" ? "elsewhere" : along;
    }
    if (target === entity || leaderOf(entity)?.leader === target) return "done";
    const did = await inTurnOf(entity, target, async () => {
      authorized();
      const room = state.rooms[target];
      if (!room?.active || room.owner !== owner || state.link?.owner !== owner) return "nothing";
      if (!state.players[entity]?.on || state.players[entity].gone) return "declined";
      if ((room.with?.length ?? 0) >= MAX_ALONG) return "declined";
      const before = leaderOf(entity);
      // (Its next song takes the place of what it plays now. Along with a room that's silent it gets none.)
      if (before) dropAlong(before.room, entity, room.playing);
      const own = state.rooms[entity];
      const wasPlaying = !!(own?.active && own.playing) || !!before?.member.playing;
      if (own?.active) {
        await countIfDue(own);
        authorized();
        for (const m of own.with ?? []) dropAlong(own, m.entity);
        stop(entity, own, room.playing);
      }
      room.with = [...(room.with ?? []), { entity }];
      if (!wasPlaying || !room.playing) turnToStart(entity);
      await say(target, room);
      if (before) void inRoom(before.leader, () => say(before.leader, before.room)).catch(() => undefined);
      return "done";
    });
    // (That one is told to come along here at the same moment.)
    return did ?? "done";
  }

  /* ------------------------------------------------------------------ along with a computer or a phone */

  /**
   * This speaker plays along with a computer or a phone: its songs, from this server, paused and skipped with it.
   * `needsSong`: only if it plays one this server has ("spiel hier auch", said to a speaker).
   */
  async function joinDevice(owner, entity, device, authorized, needsSong = false) {
    const before = leaderOf(entity);
    if (before?.device === device) {
      if (before.room.playing && !before.member.playing) bringBack(before.room, before.member);
      return "done";
    }
    return inRoom(leadKey(device), async () => {
      const mayPlay = () => state.link?.owner === owner && !!state.players[entity]?.on && !state.players[entity].gone && there() && !!base();
      const lead = state.leads[device] ?? newLead(owner, "");
      // What it says now, and once more when it said something else while its song was looked for on the server.
      for (let heardOf = null, looks = 0; looks < 4; looks++) {
        const said = (await core.userState(owner)).devices[device];
        authorized();
        if (!said?.doc || Date.now() - said.updatedAt > LEAD_SILENT_MS) return "nothing";
        if (!mayPlay() || (lead.with?.length ?? 0) >= MAX_ALONG) return "declined";
        if (said === heardOf) break;
        heardOf = said;
        await hearLead(owner, device, lead, said.doc, said.updatedAt);
        authorized();
      }
      if (!mayPlay()) return "declined";
      if (needsSong && !lead.tracks.length) return "nothing";
      const from = leaderOf(entity);
      // (As in join: with nothing to play along with just now, it falls silent.)
      const comes = lead.playing && lead.tracks.length > 0;
      if (from) dropAlong(from.room, entity, comes);
      const own = state.rooms[entity];
      const wasPlaying = !!(own?.active && own.playing) || !!from?.member.playing;
      if (own?.active) {
        await countIfDue(own);
        authorized();
        for (const m of own.with ?? []) dropAlong(own, m.entity);
        stop(entity, own, comes);
      }
      state.leads[device] = lead;
      lead.with = [...(lead.with ?? []), { entity }];
      if (!wasPlaying || !comes) turnToStart(entity);
      await say(leadKey(device), lead);
      if (from) void inRoom(from.leader, () => say(from.leader, from.room)).catch(() => undefined);
      return "done";
    });
  }

  /** What the device plays and where it is in it, for its rooms; whether anything changed for them. */
  async function hearLead(owner, device, lead, doc, at) {
    const song = doc.track && typeof doc.track === "object" && typeof doc.track.id === "string" ? doc.track : null;
    const playing = !!song && doc.playing === true;
    const position = song && finite(doc.positionMs) ? Math.max(0, doc.positionMs) : 0;
    let changed = false;
    lead.seenAt = Date.now();
    lead.name = text(doc.name, 80) || lead.name;
    if ((song?.id ?? null) !== lead.songId) {
      lead.songId = song?.id ?? null;
      const known = song ? cleanTrack((await onServer(owner, [song]))[0]) : null;
      lead.tracks = known ? [known] : [];
      lead.word = ++leadWord;
      changed = true;
    } else if (song) {
      // Sought there, or the song over again from its start: they get it anew from there.
      const expected = lead.playing ? lead.positionMs + (at - lead.positionAt) : lead.positionMs;
      if (Math.abs(position - expected) > LEAD_JUMP_MS) {
        lead.word = ++leadWord;
        changed = true;
      }
    }
    if (lead.playing !== playing) changed = true;
    lead.playing = playing;
    lead.audible = playing;
    lead.positionMs = position;
    lead.positionAt = at;
    if (playing) delete lead.pausedAt;
    else lead.pausedAt ??= Date.now();
    // Nothing to play there: it moved on to another device, or its list is over. Looked at again in a moment, since
    // music on its way there ("this computer and the kitchen", while the kitchen plays) comes with its next word.
    clearTimeout(leadTimers.get(leadKey(device)));
    leadTimers.delete(leadKey(device));
    if (!song) {
      const timer = setTimeout(() => {
        leadTimers.delete(leadKey(device));
        void inRoom(leadKey(device), () => (lead.songId ? undefined : endLead(device, lead))).catch(() => undefined);
      }, LEAD_EMPTY_MS);
      timer.unref?.();
      leadTimers.set(leadKey(device), timer);
    }
    return changed;
  }

  /** A computer or a phone said where it stands (server.mjs, PUT /v1/devices/:id). */
  async function deviceSaid(owner, device, doc) {
    const at = Date.now();
    await load();
    if (state.leads[device]?.owner !== owner || !doc || typeof doc !== "object") return;
    await inRoom(leadKey(device), async () => {
      const lead = state.leads[device];
      if (lead?.owner !== owner || state.link?.owner !== owner) return;
      const changed = await hearLead(owner, device, lead, doc, at);
      if (state.leads[device] === lead && (changed || lead.with?.some((m) => m.pending))) await say(leadKey(device), lead);
    });
  }

  /** The device's music is over, elsewhere, or not to be heard of any more: its rooms stop. */
  async function endLead(device, lead) {
    if (state.leads[device] !== lead) return;
    for (const m of [...(lead.with ?? [])]) dropAlong(lead, m.entity);
    clearTimeout(leadTimers.get(leadKey(device)));
    leadTimers.delete(leadKey(device));
    await save();
    await sayRooms().catch(() => undefined);
  }

  /** Computers and phones that led rooms and are gone, or were paused long ago. */
  async function endOldLeads() {
    const now = Date.now();
    for (const [device, lead] of Object.entries(state.leads)) {
      if (now - lead.seenAt > LEAD_SILENT_MS || (lead.pausedAt && now - lead.pausedAt > LEAD_PAUSED_MS)) await inRoom(leadKey(device), () => endLead(device, lead));
    }
  }

  /** A word for a speaker that plays along with a computer or a phone: that device's to do. */
  async function throughDevice(owner, entity, { device, room: lead, member }, command) {
    // Silent there only (somebody talked to it): it comes back with the song; the device isn't sought.
    if ((command.action === "play" || command.action === "seek") && lead.playing && !member.playing) {
      if (command.action === "play") {
        bringBack(lead, member);
        await sayRooms().catch(() => undefined);
      }
      return "done";
    }
    if (command.action === "play" && lead.playing) return "done";
    await core.postCommand(await core.userState(owner), device, command).catch(() => undefined);
    // Its app doesn't answer: whoever said "pause" to the speaker gets their quiet there all the same.
    if (command.action === "pause" && lead.playing) {
      setTimeout(() => {
        void inRoom(leadKey(device), async () => {
          if (state.leads[device] === lead && lead.playing && lead.with?.includes(member) && dropAlong(lead, entity)) await say(leadKey(device), lead);
        }).catch(() => undefined);
      }, LEAD_ANSWER_MS).unref?.();
    }
    return "done";
  }

  /** The room's own speaker stopped by itself (by hand, switched off, a radio on it): the others go on without it. */
  async function handOverBy(entity, room) {
    const to = room.with.find((m) => m.playing)?.entity;
    const next = to ? handOver(entity, room, to, { quiet: true }) : null;
    if (!next) return;
    if (live.get(entity)?.state === "unavailable") missed.set(entity, { type: "gone", ...missed.get(entity), group: next });
    await say(to, next, true);
    await say(entity, room);
  }

  /** "Hier nicht mehr": this speaker stops, the others go on; where it plays alone, its music pauses. */
  async function leave(owner, entity) {
    const along = leaderOf(entity);
    if (along) {
      return inTurnOf(entity, along.leader, async () => {
        if (dropAlong(along.room, entity)) await say(along.leader, along.room);
        await sayRooms().catch(() => undefined);
        return "done";
      });
    }
    const room = state.rooms[entity];
    if (room?.active && room.with?.length) {
      await countIfDue(room);
      const to = room.with[0].entity;
      const next = handOver(entity, room, to);
      if (next) await say(to, next, true);
      await say(entity, room);
      return "done";
    }
    if (pause(entity, room)) await say(entity, room);
    return "done";
  }

  /** "Nur noch hier": the others stop; where nothing plays here, the music comes here (takeOver). */
  async function alone(owner, entity, command, authorized) {
    const along = leaderOf(entity);
    // Along with a computer or a phone: its music comes here, and it stops. Where its list isn't to be had, the song does.
    if (along?.device) {
      const lead = along.room;
      const came = await takeOver(owner, entity, { from: along.device, alone: true }, authorized);
      if (came !== "declined" || !lead.tracks.length) return came;
      return startList(owner, entity, { tracks: lead.tracks, positionMs: positionOf(lead), by: "app", alone: true, authorized });
    }
    if (along) {
      return inTurnOf(entity, along.leader, async () => {
        await countIfDue(along.room);
        authorized();
        const next = handOver(along.leader, along.room, entity, { alone: true });
        if (!next) return "declined";
        await say(entity, next, true);
        await say(along.leader, along.room);
        return "done";
      });
    }
    const room = state.rooms[entity];
    if (room?.active && room.with?.length) {
      for (const m of room.with) dropAlong(room, m.entity);
      await say(entity, room);
      return "done";
    }
    if (room?.active && room.playing) return "done";
    return takeOver(owner, entity, command, authorized);
  }

  /** Whatever plays the one stream now, as far as it says so: computers, phones and rooms, that one aside. */
  function sounding(user, me) {
    const plays = ({ doc, updatedAt }) => Date.now() - updatedAt <= 100_000 && !!doc?.playing && !doc.separate && !!doc.track;
    return Object.keys(user.devices).filter((id) => id !== me && plays(user.devices[id]));
  }

  /** One stream: whatever else of this person plays stops, as when an app starts something (src/lib/homeSync.ts claimStream). */
  async function claim(owner, entity, authorized = () => {}) {
    const user = await core.userState(owner);
    authorized();
    if(state.link?.owner!==owner)return;
    const me = roomIdOf(entity);
    // The rooms along with a computer or a phone: that one stops, and they do at once.
    for (const [device, lead] of Object.entries(state.leads)) if (lead.owner === owner) void inRoom(leadKey(device), () => endLead(device, lead)).catch(() => undefined);
    // A room only silent while somebody talks to it would go on afterwards ("Musik in die Küche", said to an Echo).
    for (const [other, room] of Object.entries(state.rooms)) {
      if (other === entity || !room.active || room.playing || room.owner !== owner || !live.get(other)?.talk) continue;
      void inRoom(other, async () => {
        if (state.rooms[other] === room && stop(other, room)) await say(other, room);
      }).catch(() => undefined);
    }
    for (const id of sounding(user, me)) {
      const other = entityOf(id);
      if (other) {
        void inRoom(other, async () => {
          const room = state.rooms[other];
          if (room?.active) await countIfDue(room);
          if (stop(other, room)) await say(other, room);
        }).catch(() => undefined);
      } else await core.postCommand(user, id, { action: "yield", to: me }).catch(() => undefined);
    }
  }

  /**
   * A list to play in a room: only songs on this Jellyfin server can, the chosen one or the next one that can.
   * "declined" when nothing of it can, or the speaker can't be reached now: the music stays where it is.
   */
  async function startList(owner, entity, { tracks, start = 0, positionMs = 0, shuffle = false, repeat, context, keepOrder = false, lineEnd = 0, branches = [], unshuffled = null, by, via: rawVia, alone = false, authorized = () => {} }) {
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
    let line = 0;
    // (As far as needed: the song asked for, and as many behind it as a room holds.)
    for (let i = 0; i < wires.length && (at < 0 || songs.length < at + MAX_TRACKS); i++) {
      const track = cleanTrack(wires[i]);
      if (!track) continue;
      if (at < 0 && i >= start) at = songs.length;
      songs.push(track);
      if (i < lineEnd) line = songs.length;
    }
    if (!songs.length || at < 0) return "declined";
    // A very long list: a stretch of it around the song asked for.
    const from = songs.length > MAX_TRACKS ? clamp(at - 100, 0, songs.length - MAX_TRACKS) : 0;
    const list = songs.slice(from, from + MAX_TRACKS);
    at -= from;
    const before = state.rooms[entity];
    const heardBefore = Promise.all([before, leaderOf(entity)?.room].map((room) => room && countIfDue(room)));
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
      lineEnd: Math.max(0, line - from),
      branches,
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
    // Playing along with another room: this one leads now, the others (and the one that led) along with it.
    const along = leaderOf(entity);
    let others = before?.active ? before.with ?? [] : [];
    if (along) {
      dropAlong(along.room, entity, true);
      const led = along.room;
      // (A computer or phone that led isn't a room: it's told to stop below, as whatever else plays.)
      others = [...(along.device ? [] : [{ entity: along.leader, playing: led.playing, ticket: led.ticket, word: led.word, started: led.started, sentAt: led.sentAt }]), ...(led.with ?? [])];
      led.active = false;
      led.playing = false;
      led.audible = false;
      delete led.with;
      if (along.device) delete state.leads[along.device];
      else watchEnd(along.leader, led);
      if (!wasPlaying && along.member.playing) room.quietStart = true;
    }
    if (alone) {
      for (const m of others) {
        retire(m.ticket);
        if (state.players[m.entity]?.on && !state.players[m.entity].gone) tell({ type: "stop", entity: m.entity });
      }
      others = [];
    }
    if (others.length) room.with = others;
    // Started from Home Assistant's side (a voice, an automation): the apps list it under "Recently from Home Assistant".
    if (via) {
      state.log = [...(state.log ?? []), { at: room.startedAt, entity, room: roomName(entity), what: room.context || list[at].title, via }].slice(-MAX_LOG);
    }
    if (shuffle) {
      // Mixed already where it comes from: its own order as that device said it, for when shuffle goes off here.
      room.unshuffled = unshuffled?.length ? unshuffled : list;
      room.shuffle = true;
      if (!keepOrder) {
        room.tracks = [list[at], ...varied(list.filter((_, i) => i !== at), list[at])];
        room.index = 0;
      }
    }
    state.rooms[entity] = room;
    if (!wasPlaying && !room.quietStart) turnToStart(entity);
    delete room.quietStart;
    playCurrent(entity, room, positionMs);
    await say(entity, room, true);
    await claim(owner, entity, authorized);
    await heardBefore;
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
    const ownOrder = note.shuffle === true && Array.isArray(queue?.unshuffled) ? (await onServer(owner, queue.unshuffled)).map(cleanTrack).filter(Boolean) : null;
    authorized();
    const positionMs = (finite(note.positionMs) ? note.positionMs : 0) + (note.playing ? Math.max(0, Date.now() - note.at) : 0);
    // The song handed over is the one to go on from; another one only when that one can't play here.
    const startsThere = cleanTrack(tracks[start]);
    return startList(owner, entity, { tracks, start, positionMs: startsThere ? positionMs : 0, shuffle: note.shuffle === true, repeat: note.repeat, context: note.context ?? queue?.context, keepOrder: true, lineEnd: finite(queue?.lineEnd) ? queue.lineEnd : 0, branches: rules.branchesHere(queue?.branches, said, tracks.map((t) => cleanTrack(t) ?? undefined)), unshuffled: ownOrder, by: "app", alone: command.alone === true, authorized });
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
    if (room) void countIfDue(room, LEAVES_THE_MUSIC.includes(command.action));
    authorized();
    // (Decided anew: one that dropped out unseen doesn't come along again by itself.)
    if (command.action === "alone") for (const lost of missed.values()) delete lost.group;
    else if (command.action !== "volume") delete missed.get(entity)?.group;
    const along = leaderOf(entity);
    if (along?.device && !["volume", "join", "leave", "yield", "alone", "playList", "takeOver", "timing"].includes(command.action)) return throughDevice(owner, entity, along, command);
    if (along && !along.device && !["volume", "join", "leave", "yield", "alone", "playList", "timing"].includes(command.action)) {
      // The room's music: the room's word. (Taken over where it plays already: nothing changes.)
      if (command.action === "takeOver") {
        if (along.room.playing) return "done";
        command = { action: "play" };
      }
      // Silent there only (somebody talked to it): it comes back with the room's song; the others aren't sought.
      if ((command.action === "play" || command.action === "seek") && along.room.playing && !along.member.playing) {
        if (command.action === "play") {
          bringBack(along.room, along.member);
          await sayRooms().catch(() => undefined);
        }
        return "done";
      }
      return inTurnOf(entity, along.leader, () => runCommand(owner, along.leader, command, authorized, via));
    }
    const silent = !room?.playing;
    /** Said everywhere; and where the room was silent until now, the one stream is here. */
    const goesOn = async (withQueue) => {
      await say(entity, room, withQueue);
      if (silent && room.playing) await claim(owner, entity, authorized);
      return "done";
    };
    switch (command.action) {
      case "join":
        return join(owner, entity, command, authorized);
      case "leave":
        return leave(owner, entity);
      case "alone":
        return alone(owner, entity, command, authorized);
      case "takeOver":
        return takeOver(owner, entity, command, authorized);
      case "playList": {
        const tracks = await songsOf(owner, command);
        if(state.link!==link)return 'declined';
        authorized();
        return startList(owner, entity, { tracks, start: Math.max(0, Math.floor(Number(command.start) || 0)), shuffle: command.shuffle ?? room?.shuffle ?? false, repeat: room?.repeat, context: command.context, keepOrder: command.keepOrder === true, by: readVia(via)?.kind ?? "app", via, alone: command.alone === true, authorized });
      }
      case "play":
        return resume(entity, room) ? goesOn() : "done";
      case "pause":
        if (pause(entity, room)) await say(entity, room);
        return "done";
      case "yield":
        if (along) return leave(owner, entity);
        if (stop(entity, room)) await say(entity, room);
        return "done";
      case "next":
        if (!room?.active) return "done";
        await advance(entity, room, "next", authorized);
        if (silent && room.playing) await claim(owner, entity, authorized);
        return "done";
      case "previous":
        if (!room?.active) return "done";
        // (From the first song round to the last where the list goes round, as in the apps.)
        if (positionOf(room) < RESTART_FROM_MS) room.index = room.index > 0 ? room.index - 1 : room.repeat === "all" ? room.tracks.length - 1 : 0;
        playCurrent(entity, room, 0);
        return goesOn();
      case "seek":
        if (!room?.active || !finite(command.positionMs)) return "done";
        if (room.playing) playCurrent(entity, room, command.positionMs);
        else {
          room.positionMs = Math.max(0, command.positionMs);
          room.positionAt = Date.now();
          room.sought = true;
        }
        await say(entity, room);
        return "done";
      case "jump": {
        if (!room) return "done";
        const id = typeof command.track?.id === "string" ? command.track.id : command.trackId;
        const after = room.tracks.findIndex((t, i) => i > room.index && t.id === id);
        // In the list twice: the copy that was meant, so many places from this song.
        const at = finite(command.by) ? rules.placeOf(room.tracks, id, room.index, command.by) : after >= 0 ? after : room.tracks.findIndex((t) => t.id === id);
        if (at < 0) return "done";
        // Shuffled and further down: it comes up, what it jumped stays to come, as in the apps.
        const comes = room.shuffle && rules.comesUp(listOf(room), at);
        if (comes) {
          takeList(room, rules.moveEntry(listOf(room), at, room.index + 1));
          changed(room);
        }
        room.index = comes ? room.index + 1 : at;
        playCurrent(entity, room, 0);
        return goesOn(comes);
      }
      case "enqueue": {
        if (!room) return "done";
        const songs = (await onServer(owner, await songsOf(owner, command))).map(cleanTrack).filter(Boolean);
        if(state.link!==link||state.rooms[entity]!==room)return 'declined';
        authorized();
        if (!songs.length) return "done";
        // From an app behind what was asked for before, first come, first played; from outside where its contract says: right after this song, or last.
        const list = listOf(room);
        takeList(room, command.outside ? rules.insertAt(list, songs, command.next ? room.index + 1 : room.tracks.length).state : rules.enqueue(list, songs).state);
        changed(room);
        await say(entity, room, true);
        return "done";
      }
      case "branchOff": {
        // A side list, behind what was asked for before; the rest goes on after it. Shuffled, it's mixed behind its first
        // song: the way the app that asked shows it, else here.
        if (!room) return "done";
        const found = (await onServer(owner, await songsOf(owner, command))).map(cleanTrack);
        if(state.link!==link||state.rooms[entity]!==room)return 'declined';
        authorized();
        const songs = found.filter(Boolean);
        const own = rules.inOwnOrder(found, command.order).filter(Boolean);
        if (!own.length) return "done";
        const name = text(command.name, 200) || own[0].album || own[0].title;
        // Another song of the same list: the branch starts there instead.
        dropBranch(room, name);
        const mix = !room.shuffle ? undefined : Array.isArray(command.order) && songs[0].id === own[0].id ? () => songs.slice(1) : varied;
        const at = finite(command.ahead) ? room.index + Math.max(1, Math.round(command.ahead)) : command.outside ? room.index + 1 : undefined;
        const { undo, state: next } = rules.branchOff(listOf(room), own, name, undefined, at, mix);
        undosOf(room).set(name, undo);
        takeList(room, next);
        changed(room);
        await say(entity, room, true);
        return "done";
      }
      case "cancelBranch":
      case "mixBranch": {
        if (!room) return "done";
        const name = text(command.name, 200);
        if (command.action === "cancelBranch") {
          if (!dropBranch(room, name)) return "done";
        } else {
          const next = rules.mixBranch(listOf(room), name, command.on === true ? varied : null);
          if (!next) return "done";
          takeList(room, next);
        }
        changed(room);
        await say(entity, room, true);
        return "done";
      }
      case "setUpcoming": {
        if (!room) return "done";
        const songs = (await onServer(owner, await songsOf(owner, command))).map(cleanTrack).filter(Boolean);
        // Edited where only a stretch of a long list was known: what comes after the last song known there stays. An older app doesn't say; what it was shown, then.
        const keep = command.keepAfter && finite(command.keepAfter.ahead) ? command.keepAfter : command.outside ? null : shownUpTo.get(room);
        const anchor = keep ? cleanTrack((await onServer(owner, [keep.track]))[0]) : null;
        if(state.link!==link||state.rooms[entity]!==room)return 'declined';
        authorized();
        const cut = keep ? rules.keptFrom(room.tracks, room.index, keep, (t) => t.id === anchor?.id, songs, idOf) : undefined;
        const { cleared, state: next } = rules.replaceComing(listOf(room), songs, finite(command.line) ? clamp(Math.floor(command.line), 0, songs.length) : 0, cut);
        if (cleared) undosOf(room).clear();
        takeList(room, next);
        changed(room);
        await say(entity, room, true);
        return "done";
      }
      case "shuffle": {
        if (!room || room.shuffle === (command.on === true)) return "done";
        // As in the apps: what was asked for by hand stays next, its branches mixed among themselves, the rest behind it.
        takeList(room, command.on === true ? rules.shuffleOn(listOf(room), varied) : rules.shuffleOff(listOf(room), () => false));
        room.shuffle = command.on === true;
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
      case "timing": {
        // Set by ear, in steps: the speaker gets its song anew once nobody has turned it any more for a moment.
        const p = state.players[entity];
        if (!p || !finite(command.aheadMs)) return "done";
        const next = readPlayer({ ...p, aheadMs: command.aheadMs });
        if ((next.aheadMs ?? 0) === (p.aheadMs ?? 0)) return "done";
        state.players[entity] = next;
        clearTimeout(leadTimers.get(entity));
        const timer = setTimeout(() => {
          leadTimers.delete(entity);
          const group = leaderOf(entity) ?? (state.rooms[entity]?.active && state.rooms[entity].with ? { leader: entity, room: state.rooms[entity] } : null);
          if (!group?.room.playing) return;
          void inRoom(group.leader, async () => {
            for (const m of group.room.with ?? []) if (m.entity === entity || group.leader === entity) m.pending = true;
            await say(group.leader, group.room);
          }).catch(() => undefined);
        }, 900);
        timer.unref?.();
        leadTimers.set(entity, timer);
        await save();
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

  /**
   * Music begins in a silent room: at the start volume chosen for the speaker, or else as loud as it's set itself, though
   * never above the highest it may be.
   */
  function turnToStart(entity) {
    const p = state.players[entity];
    if (!p) return;
    const own = live.get(entity)?.volume;
    const to = p.startVolume ?? (finite(own) && own > p.maxVolume ? p.maxVolume : null);
    if (to === null) return;
    if (finite(own) && Math.abs(own - to) > SAME_VOLUME) {
      p.turned = { from: own, to };
    } else if (!finite(own) || !p.turned || Math.abs(p.turned.to - to) > SAME_VOLUME) delete p.turned;
    setVolume(entity, to);
  }

  /** The music is over: the speaker is as loud as before it, unless somebody turned it meanwhile. */
  function turnBack(entity) {
    const p = state.players[entity];
    const turned = p?.turned;
    if (!turned) return;
    delete p.turned;
    const heard = live.get(entity);
    if (p.gone || !finite(heard?.volume) || Math.abs(heard.volume - turned.to) > SAME_VOLUME) return;
    tell({ type: "volume", entity, level: turned.from });
    live.set(entity, { ...heard, volume: turned.from });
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
    // Only silent while somebody talks to it (an Echo after its wake word): nobody stopped it. (Said every time: what a
    // speaker said before is kept with what it says now.)
    report.talk = raw.talk === true;
    return report;
  }

  /**
   * What a speaker does now, from the integration: a song over goes on to the next one; paused, stopped or taken by
   * something else, the room follows. `sure`: it says so for a while already (hearAgain).
   */
  async function heard(report, sure = false) {
    const before = live.get(report.entity);
    if (stillOnTheOld(leaderOf(report.entity)?.member ?? state.rooms[report.entity], report)) report = { ...report, state: "buffering", positionMs: undefined };
    const said = { ...(before ?? {}), ...report, ...(finite(report.positionMs) ? { positionAt: Date.now() } : {}) };
    // It plays: whatever went wrong before is over.
    if (report.state === "playing" && !report.error) delete said.error;
    live.set(report.entity, said);
    const entity = report.entity;
    // (One that doesn't say how loud it is hasn't been turned.)
    const changed = (finite(report.volume) && before?.volume !== report.volume) || before?.state !== report.state;
    if (report.state !== "unavailable" && report.state !== "buffering") {
      const own = leaderOf(entity)?.member ?? state.rooms[entity];
      const lost = missed.get(entity) ?? (report.state === "playing" && !own?.playing ? neverDone(entity, before?.state) : null);
      missed.delete(entity);
      // Silent, and on, it gets the song it was to begin. Playing, it's put right, unless that is this song already.
      const begun = lost?.type === "play" && finite(report.positionMs) && report.positionMs <= Date.now() - (own?.sentAt ?? 0) + 1500;
      const wrong = report.state === "playing" ? report.foreign === false && !begun : own?.playing && lost?.type === "play" && ["idle", "paused", "on"].includes(report.state);
      if (lost && wrong && (await putRight(entity, lost))) return;
    }
    const along = leaderOf(entity);
    if (along && !along.room.playing && !along.member.playing && !along.member.pending && report.state === "playing" && report.foreign === false && !before?.talk && (before?.state === "paused" || before?.state === "idle")) {
      // Started again there while they're all paused: they all go on, as when a room alone is.
      if (!along.device) along.member.playing = true;
      await runCommand(state.link?.owner, entity, { action: "play" });
      return;
    }
    if (along) return heardAlong(entity, report, along, changed, sure);
    const p = state.players[entity];
    const room = state.rooms[entity];
    if (!p?.on || !room?.active) {
      if (p?.on && changed) await sayRooms().catch(() => undefined);
      return;
    }
    // Gone for good: where it stands is where it was last heard, unless others play on.
    if (sure && report.state === "unavailable" && !room.with?.some((m) => m.playing)) room.audible = false;
    void countIfDue(room, report.state === "playing" && !report.foreign && room.playing && room.audible);
    const now = Date.now();
    if (report.state === "playing" && report.foreign) {
      // What it said before it got the song on its way to it: that one still comes.
      if (!room.started && now - (room.sentAt ?? 0) < START_GRACE_MS && awaitsPlay(entity)) return;
      // Something else plays there now (a radio station from Home Assistant): the speaker is that one's.
      if (room.with?.some((m) => m.playing)) return handOverBy(entity, room);
      stop(entity, room, true);
      return say(entity, room);
    }
    if (report.state === "playing" || report.state === "buffering") {
      const hushed = now - (room.hushed ?? 0) < HUSH_MS;
      if (report.state === "playing" && !room.playing && !sure && (hushed || (room.over && before?.state === "playing"))) {
        // Said before the word to be silent reached it (some say every second where they are), or the rest of the list's
        // last song, longer than its length says: nobody started it again.
        if (hushed) hearAgain(entity, HUSH_MS);
        if (changed) await sayRooms().catch(() => undefined);
        return;
      }
      if (report.state === "playing" && !room.started && room.word && !awaitsPlay(entity)) {
        const word = room.word;
        const others = (room.playing && room.with ? room.with : []).filter((m) => m.playing && m.started && m.leaderWord === word && finite(m.zeroAt));
        const there = Math.max(0, ...others.map((m) => now - m.zeroAt));
        if (begins(entity, room, report, there)) {
          playCurrent(entity, room, there + lagOf(entity, true));
          // (The others have it already.)
          for (const m of room.with) if (m.leaderWord === word) m.leaderWord = room.word;
          return say(entity, room);
        }
      }
      const position=positionOf(room);
      if (report.state === "playing") {
        room.started = true;
        delete room.sought;
        delete room.goesOn;
        delete room.gone;
      }
      room.audible=report.state==='playing';room.heardAt=now;
      room.positionMs=position;room.positionAt=now;
      if (room.resume && now - loadedAt > RESUME_KEPT_MS) delete room.resume;
      let moved = false;
      let started = false;
      if (!room.playing && report.state === "playing") {
        // Started again from Home Assistant, a voice or the speaker's own button.
        room.playing = true;
        delete room.over;
        room.positionAt = now;
        moved = started = true;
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
        // One stream, whoever started it. (Only where it's known to be Songsta's song, not a radio after a restart.)
        if (started && !sure && report.foreign === false) await claim(room.owner, entity);
      } else if (changed) await sayRooms().catch(() => undefined);
      return;
    }
    delete room.hushed;
    if (report.state === "paused") {
      const position=positionOf(room);
      room.audible=false;
      if (!room.playing) return;
      // How it stood before its song, which is still on the way (watchStart looks again when it never comes).
      if (isComing(entity, room)) return;
      if (room.goesOn && !report.talk) {
        // Said before it heard that it goes on. Still held a while later, it has lost its song: it gets it anew.
        const left = HUSH_MS - (now - room.goesOn.at);
        if (left > 0) return hearAgain(entity, left);
        playCurrent(entity, room, room.positionMs);
        return say(entity, room);
      }
      // Paused there by hand: the speakers playing along go on, from where the song is by now.
      if (room.with?.some((m) => m.playing) && !report.talk) {
        room.positionMs = position;
        room.positionAt = now;
        return handOverBy(entity, room);
      }
      room.positionMs = finite(report.positionMs) ? (room.ticket?.startMs ?? 0) + report.positionMs : position;
      room.positionAt = now;
      room.playing = false;
      watchEnd(entity, room);
      return say(entity, room);
    }
    // Idle, off, standby or not there.
    room.positionMs=positionOf(room);room.positionAt=now;
    if (report.state === "unavailable" && room.playing && room.started && !sure) {
      // Perhaps only Home Assistant doesn't see it for a moment, and it plays on all the while.
      hearAgain(entity, AWAY_MS);
      return sayRooms().catch(() => undefined);
    }
    room.audible=false;
    if (!room.playing) return;
    const track = room.tracks[room.index];
    const end = (track?.duration ?? 0) * 1000;
    const over = room.started && end > 0 && positionOf(room) >= end - endSlack(end) && report.state !== "unavailable";
    if (room.resume && !over) {
      if (now < room.resume && report.state !== "unavailable") {
        // This service started anew while the song played: it goes on from where it was.
        playCurrent(entity, room, positionOf(room));
        return say(entity, room);
      }
      delete room.resume;
    }
    if (report.state !== "unavailable" && isComing(entity, room)) return;
    if (over) return advance(entity, room, "finished");
    if (room.started && !report.talk && report.state !== "off" && report.state !== "unavailable" && brokeOff(room, room)) {
      playCurrent(entity, room, positionOf(room));
      return say(entity, room);
    }
    // (Silent while somebody talks to it, the room pauses with the ones along, and goes on with them afterwards.)
    if (room.with?.some((m) => m.playing) && !report.talk) return handOverBy(entity, room);
    if (report.state === "unavailable" && !missed.has(entity)) missed.set(entity, { type: "gone" });
    // Stopped by hand, switched off, or never started: the room stops where it was.
    room.positionMs = positionOf(room);
    room.positionAt = now;
    room.playing = false;
    watchEnd(entity, room);
    await say(entity, room);
  }

  /** The last word to be silent, where a speaker that hasn't been heard silent since never did it: it couldn't be reached then, or its integration was away until the word was too old. */
  function neverDone(entity, before) {
    pruneReceipts();
    const last = [...receipts.values()].filter((r) => r.entity === entity && r.type !== "volume").at(-1);
    const failed = last?.state === "failed" && before === "unavailable";
    const expired = last?.state === "expired" && (before === "unavailable" || before === "playing");
    return (failed || expired) && (last.type === "pause" || last.type === "stop") ? { type: last.type } : null;
  }

  /**
   * A speaker that's back still plays its old song: nobody started that again, it only missed what was decided meanwhile.
   * False where nothing was: it goes on.
   */
  async function putRight(entity, lost) {
    const along = leaderOf(entity);
    const room = along ? null : state.rooms[entity];
    const group = lost.group?.playing && Object.keys(state.rooms).find((e) => state.rooms[e] === lost.group);
    if (room?.active && (lost.type === "play" || lost.type === "gone")) {
      // (The one stream is somewhere else by now: it stays there.)
      if (!room.playing && sounding(await core.userState(room.owner), roomIdOf(entity)).length) stop(entity, room);
      else if (lost.type === "gone") return false;
      else playCurrent(entity, room, positionOf(room));
      await say(entity, room);
      return true;
    }
    if (along?.room.playing) sendAlong(along.room, along.member);
    else if (!group || (await join(lost.group.owner, entity, { to: group }, () => {})) !== "done") {
      if (room) room.hushed = Date.now();
      tell({ type: lost.type === "pause" && !lost.older ? "pause" : "stop", entity });
    }
    await sayRooms().catch(() => undefined);
    return true;
  }

  /**
   * What a speaker playing along says. Its song ends with the room's; stopped or paused there by hand, switched off, or
   * playing something else, it no longer plays along (the others go on).
   */
  async function heardAlong(entity, report, { leader, room, member }, changed, sure) {
    const now = Date.now();
    const fresh = isComing(entity, member);
    const gone = (quiet) => {
      if (dropAlong(room, entity, quiet)) void inRoom(leader, () => say(leader, room)).catch(() => undefined);
    };
    if (report.state === "playing" && report.foreign) {
      if (fresh && awaitsPlay(entity)) return;
      return gone(true);
    }
    if (report.state === "playing" || report.state === "buffering") {
      if (report.state === "playing") {
        if (!member.started && member.word && !awaitsPlay(entity)) {
          if (begins(entity, member, report, member.playing && room.playing ? positionOf(room) : 0)) {
            sendAlong(room, member);
            return sayRooms().catch(() => undefined);
          }
        }
        member.started = true;
        delete member.goesOn;
        if (!member.playing && !member.pending && room.playing) {
          // It went on by itself after somebody talked to it: with the others again, and in step with them.
          const at = finite(report.positionMs) ? (member.ticket?.startMs ?? 0) + report.positionMs : member.heldAt ?? positionOf(room);
          delete member.heldAt;
          delete member.talked;
          if (Math.abs(positionOf(room) - at) > LEAD_JUMP_MS) sendAlong(room, member);
          else member.playing = true;
          changed = true;
        }
      }
      if (changed) await sayRooms().catch(() => undefined);
      return;
    }
    if (!member.playing || member.pending || fresh) return;
    if (report.talk) {
      // Only silent while somebody talks to it: the integration says "play" afterwards, and it comes back.
      member.playing = false;
      member.talked = true;
      member.heldAt = positionOf(room);
      return sayRooms().catch(() => undefined);
    }
    if (report.state === "paused" && member.goesOn) {
      // (As for a room's own speaker: said too early, or its song is lost.)
      const left = HUSH_MS - (now - member.goesOn.at);
      if (left > 0) return hearAgain(entity, left);
      sendAlong(room, member);
      return sayRooms().catch(() => undefined);
    }
    if (report.state === "unavailable" && member.started && !sure) {
      hearAgain(entity, AWAY_MS);
      return sayRooms().catch(() => undefined);
    }
    if (report.state === "paused") return gone(true);
    const track = room.tracks[room.index];
    const end = (track?.duration ?? 0) * 1000;
    // Its song ended a moment before the room's: the next one comes with the room's.
    if (report.state !== "unavailable" && member.started && end > 0 && positionOf(room) >= end - endSlack(end)) return;
    if (report.state !== "off" && report.state !== "unavailable" && member.started && brokeOff(member, room)) {
      sendAlong(room, member);
      return sayRooms().catch(() => undefined);
    }
    if (report.state === "unavailable") missed.set(entity, { type: "gone", ...missed.get(entity), group: room });
    return gone(true);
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
  async function serverLibrary(owner, maxAge = LIBRARY_MS) {
    const fresh = library?.owner === owner;
    if (fresh && Date.now() - library.at < maxAge) return library.byIdentity;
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
  async function onServer(owner, wires, maxAge) {
    const list = Array.isArray(wires) ? wires : [];
    const foreign = (w) => !!w && typeof w.id === "string" && !JELLYFIN_SONG.test(w.id) && typeof w.title === "string" && !!w.title.trim();
    if (!list.some(foreign)) return list;
    let byIdentity;
    try {
      byIdentity = await serverLibrary(owner, maxAge);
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

  /** A genre on the Jellyfin server by its name, the nearest: { name, score }, or null. */
  async function findGenre(owner, q) {
    const res = await askJellyfin(`/MusicGenres?${new URLSearchParams({ searchTerm: q, userId: owner, Limit: "20" })}`);
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    let best = null;
    for (const item of Array.isArray(body?.Items) ? body.Items : []) {
      const name = text(item?.Name, 200);
      // (Or the beginning of it, as a voice may write it down: "jaz".)
      const score = fit(name, asked(q)) || (asked(q).length >= 3 && asked(name).startsWith(asked(q)) ? 2 : 0);
      if (name && score > 0 && (!best || score > best.score)) best = { name, score };
    }
    return best;
  }

  async function genreSongs(owner, genre) {
    const params = new URLSearchParams({ Genres: genre, IncludeItemTypes: "Audio", Recursive: "true", SortBy: "Random", Limit: "200", userId: owner, Fields: "AlbumId,Album,Artists,AlbumArtist" });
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
      if (type === "genre") {
        const asking = text(what.name, 200);
        if (!asking) throw new HttpError(400, "A genre's name is required");
        const genre = await findGenre(owner, asking);
        return genre ? { name: genre.name, kind: "genre", tracks: await genreSongs(owner, genre.name) } : null;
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
    if (best?.score === 3) return best;
    // "Den Morgen-Mix", "the evening mix": the computer's mix of the moment (src/lib/mixes.ts momentMix), whatever
    // part of the day it was named after when the computer last offered it.
    if (MOMENT.test(q)) {
      const moment = (Array.isArray(user.docs.mixes?.doc?.mixes) ? user.docs.mixes.doc.mixes : []).find((m) => m?.id === "moment" && Array.isArray(m.tracks) && m.tracks.length);
      if (moment) return { score: 1, name: text(moment.title, 200), kind: "mix", tracks: moment.tracks };
    }
    const [items, genre] = await Promise.all([searchJellyfin(owner, String(what).slice(0, 200)), findGenre(owner, String(what).slice(0, 200)).catch(() => null)]);
    const named = (item) => fit(item.Name, q);
    const pick = (type) => items.filter((i) => i.Type === type).sort((a, b) => named(b) - named(a))[0];
    const song = pick("Audio");
    const album = pick("MusicAlbum");
    const artist = pick("MusicArtist");
    const order = [song, album, artist].filter(Boolean).sort((a, b) => named(b) - named(a));
    const top = order[0];
    // A list called nearly so, unless something on the server fits better: "Crazy in Love" isn't the playlist "Love".
    if (best && (!top || best.score >= named(top)) && (!genre || best.score >= genre.score)) return best;
    // "Spiel etwas Jazz": a genre called so, unless a song, album or artist has just that name.
    if (genre && genre.score >= 2 && (!top || genre.score > named(top))) {
      const tracks = await genreSongs(owner, genre.name);
      if (tracks.length) return { name: genre.name, kind: "genre", tracks };
    }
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
        const along = leaderOf(entity);
        const room = along ? along.room : state.rooms[entity];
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
          playing: !!(room?.active && room.playing && (!along || along.member.playing)),
          // Playing along with another room ("spiel hier auch"), or the room the others play along with.
          follows: along && !along.device ? along.leader : null,
          // ... or along with a computer or a phone, by its name.
          ...(along?.device ? { followsDevice: along.room.name || "Songsta" } : {}),
          with: !along && room?.active ? (room.with ?? []).map((m) => m.entity) : [],
          shuffle: room?.shuffle === true,
          repeat: room?.repeat ?? "off",
          queueId: room?.queueId ?? null,
          queueIndex: room?.index ?? 0,
          queueLength: room?.lead ? 0 : room?.tracks.length ?? 0,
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
          // (Apps up to 2.1.0 want a number: how loud it would begin now.)
          startVolume: p.startVolume ?? Math.min(finite(heard?.volume) ? heard.volume : p.maxVolume, p.maxVolume),
          ownVolume: p.startVolume === null,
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
              ...(mine || who.admin ? { areas: state.link.areas ?? [], base: base(), recent: [...(state.log ?? [])].reverse().slice(0, 10) } : {}) }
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
        state.lastOwner = owner;
        state.log = [];
        state.clients = Object.create(null); receipts.clear(); requests.clear(); missed.clear();
        for (const [entity, room] of Object.entries(state.rooms)) {
          clearTimeout(stuckTimers.get(entity));
          stuckTimers.delete(entity);
          retire(room.ticket);
        }
        state.rooms = Object.create(null);
        state.leads = Object.create(null);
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
      // A new highest volume takes the start volume shown along with it; where none was chosen, none is by that.
      const starts = "startVolume" in change && !(p.startVolume === null && finite(change.maxVolume) && change.startVolume === change.maxVolume);
      await inRoom(entity, async () => {
        const next = readPlayer({ ...p, ...("on" in change ? { on: change.on === true } : {}), ...(typeof change.name === "string" ? { label: change.name } : {}), ...(starts && finite(change.startVolume) ? { startVolume: change.startVolume, startChosen: true } : starts && change.startVolume === null ? { startVolume: null, startChosen: false } : {}), ...(finite(change.maxVolume) ? { maxVolume: change.maxVolume } : {}), ...(typeof change.format === "string" ? { format: change.format } : {}) });
        state.players[entity] = next;
        if (!next.on) {
          const along = leaderOf(entity);
          if (along && dropAlong(along.room, entity)) void inRoom(along.leader, () => say(along.leader, along.room)).catch(() => undefined);
          const room = state.rooms[entity];
          if(room)await countIfDue(room);
          stop(entity, room);
          if (room?.with) mirror(entity, room);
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
      const owner = before?.owner ?? state.lastOwner;
      delete state.lastOwner;
      if (owner && owner !== pending.owner) {
        state.rooms = Object.create(null);
        state.leads = Object.create(null);
        state.log = [];
        tickets.clear();live.clear();
        for(const timer of stuckTimers.values())clearTimeout(timer);stuckTimers.clear();
        for(const p of Object.values(state.players))p.on=false;
      }
      state.clients = Object.create(null); receipts.clear(); requests.clear(); missed.clear();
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
      const room = leaderOf(entity)?.room ?? state.rooms[entity];
      return send(res, 200, { entity, queue: room && !room.lead ? { id: room.queueId, index: room.index, tracks: structuredClone(room.tracks), shuffle: room.shuffle, repeat: room.repeat } : null });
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
        if (receipt.type === "resume") void inRoom(receipt.entity, () => {stillLinked();return sentAnew(receipt);}).catch(() => undefined);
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
      if (command.action === "timing" && !finite(command.aheadMs)) throw new HttpError(400, "aheadMs must be milliseconds");
      if (command.action === "repeat" && !["off", "all", "one"].includes(command.mode)) throw new HttpError(400, "Invalid repeat mode");
      if (["shuffle", "mixBranch"].includes(command.action) && typeof command.on !== "boolean") throw new HttpError(400, "on must be boolean");
      if (["cancelBranch", "mixBranch"].includes(command.action) && !text(command.name, 200)) throw new HttpError(400, "name is required");
      if (command.tracks !== undefined && (!Array.isArray(command.tracks) || command.tracks.length > MAX_TRACKS)) throw new HttpError(400, "Invalid tracks array");
      for (const field of ["listId", "snapshot"]) if (command[field] !== undefined && (typeof command[field] !== "string" || !/^[A-Za-z0-9._:-]{1,80}$/.test(command[field]))) throw new HttpError(400, `Invalid ${field}`);
      if (["playList", "enqueue", "branchOff", "setUpcoming"].includes(command.action) && !Array.isArray(command.tracks) && typeof command.listId !== "string") throw new HttpError(400, "tracks or listId is required");
      if (command.start !== undefined && (!Number.isSafeInteger(command.start) || command.start < 0)) throw new HttpError(400, "Invalid start index");
      if (command.action === "jump" && typeof (command.trackId ?? command.track?.id) !== "string") throw new HttpError(400, "trackId is required");
      if (command.to !== undefined && (typeof command.to !== "string" || command.to.length > 120)) throw new HttpError(400, "Invalid room to play along with");
      if (given.id !== undefined && (typeof given.id !== "string" || !/^[A-Za-z0-9._:-]{1,80}$/.test(given.id))) throw new HttpError(400, "Invalid request id");
      pruneReceipts();
      const requestId = given.id ?? randomBytes(8).toString("hex");
      const fingerprint = sha256(JSON.stringify({ entity, command }));
      const previous = requests.get(requestId);
      if (previous && previous.fingerprint !== fingerprint) throw new HttpError(409, "Request id already used for a different command");
      if (previous) { const result = await previous.promise; stillLinked(); return send(res, 200, result); }
      const promise = inRoom(entity, async () => {
        stillLinked();
        if (!there()) throw new HttpError(409, "Adapter is disconnected");
        const room = leaderOf(entity)?.room ?? state.rooms[entity];
        if (["seek", "jump", "enqueue", "branchOff", "cancelBranch", "mixBranch", "setUpcoming", "shuffle", "repeat"].includes(command.action) && !room) throw new HttpError(409, "Room has no queue");
        if (command.action === "jump" && !room.tracks.some(t => t.id === (command.trackId ?? command.track?.id))) throw new HttpError(404, "Track is not in this queue");
        const before = seq;
        const result = (await runCommand(link.owner, entity, { ...command, action: command.action === "stop" ? "yield" : command.action, outside: true }, stillLinked, given.via)) ?? "done";
        stillLinked();
        return { id: requestId, result, transportCommands: [...receipts.values()].filter(r => r.entity === entity && r.n > before).map(r => r.n), now: nowView().find(r => r.entity === entity) };
      });
      // Kept for a retry, where the caller named it. Of very many the oldest go: a volume turned by a knob or faded by an
      // automation mustn't lock out the "pause" after it.
      if (given.id !== undefined) {
        while (requests.size >= MAX_OUTBOX) requests.delete(requests.keys().next().value);
        requests.set(requestId, { at: Date.now(), fingerprint, promise });
      }
      try { const result = await promise; stillLinked(); tellNow(); return send(res, 200, result); }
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
        if (report) live.set(raw.entity, { ...(live.get(raw.entity) ?? {}), ...report, ...(finite(report.positionMs) ? { positionAt: Date.now() } : {}) });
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
        const along = leaderOf(entity);
        if (along) dropAlong(along.room, entity, true);
        if (room) await inRoom(entity, async()=>{stillLinked();await countIfDue(room);stillLinked();stop(entity, room);if(room.with)mirror(entity,room);});
        await forgetRooms(state.link.owner, [entity]).catch(() => undefined);
        stillLinked();
      }
      seenAt = Date.now();
      await save().catch(() => undefined);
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
      // Side by side, and not waited for without end: a room busy with a slow library would hold up the news of all others.
      const reports = (Array.isArray(given.players) ? given.players.slice(0, 100) : []).map(readReport).filter(Boolean);
      await within(PATIENCE_MS, Promise.all([endOldLeads(), ...reports.map((report) => inRoom(report.entity, async () => {stillLinked();await heard(report);await countingRooms.get(state.rooms[report.entity]);}))]));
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
      // (Asked for every ten minutes, day and night: that alone doesn't read the whole library anew.)
      const count = async (tracks) => {const songs=await onServer(link.owner,tracks,LISTS_LIBRARY_MS);stillLinked();return songs.filter(t=>cleanTrack(t)).length;};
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
      if (!q) return send(res, 200, { songs: [], albums: [], artists: [], genres: [] });
      const [items, genre] = await Promise.all([searchJellyfin(link.owner, q), findGenre(link.owner, q).catch(() => null)]);
      stillLinked();
      return send(res, 200, {
        songs: items.map(trackOfItem).filter(Boolean),
        albums: items.filter((i) => i.Type === "MusicAlbum").map((i) => ({ id: String(i.Id), name: text(i.Name, 300), artist: text(i.AlbumArtist, 300) })),
        artists: items.filter((i) => i.Type === "MusicArtist").map((i) => ({ id: String(i.Id), name: text(i.Name, 300) })),
        genres: genre ? [{ name: genre.name }] : [],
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
        const shuffle = given.shuffle === true || given.mischen === true || ((given.shuffle ?? given.mischen) === undefined && (list.kind === "liked" || list.kind === "artist" || list.kind === "genre"));
        const via = readVia(given.via) ?? { kind: "other" };
        const result = await inRoom(entity, () => {stillLinked();return startList(link.owner, entity, { tracks: list.tracks, start: 0, shuffle, context: list.name, by: given.via ? via.kind : "voice", via, alone: given.alone === true, authorized: stillLinked });});
        stillLinked();
        if (result !== "done") throw new HttpError(409, there() ? "None of those songs can play there" : "Adapter isn't connected");
        tellNow();
        return send(res, 200, { room: roomName(entity), what: list.name, kind: list.kind, songs: state.rooms[entity]?.tracks.length ?? 0 });
      }
      if (action === "volume" && !finite(given.level)) throw new HttpError(400, "A level from 0 to 1");
      const command = { action: { resume: "play", stop: "yield" }[action] ?? action, ...(action === "volume" ? { level: given.level } : {}) };
      await inRoom(entity, () => {stillLinked();return runCommand(link.owner, entity, command, stillLinked);});
      tellNow();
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
        // (Not waited for: a room busy with a slow library would keep all of them from the apps' lists.)
        for (const [entity, room] of Object.entries(state.rooms)) if (room.active && room.playing) void inRoom(entity, () => countIfDue(room, true)).catch(() => undefined);
        void endOldLeads().catch(() => undefined);
        await sayRooms().catch(() => undefined);
      })().catch((err) => console.error("[ha] tick:", err.message));
    }, PRESENCE_EVERY_MS);
    ticker.unref?.();
  }

  /** This service stops: where each room stands and what was heard of it, as of now. (While music plays that's kept once a minute.) */
  async function rest() {
    if (!state?.link) return;
    await Promise.all(Object.values(state.rooms).filter((room) => room.active && room.playing).map((room) => countIfDue(room, true).catch(() => undefined)));
    await save().catch(() => undefined);
  }

  function close() {
    clearInterval(ticker);
    ticker = null;
    clearTimeout(telling);
    telling = null;
    for (const timer of [...stuckTimers.values(), ...leadTimers.values()]) clearTimeout(timer);
    stuckTimers.clear();
    leadTimers.clear();
    for (const wake of [...waiters]) wake();
    for (const wake of [...eventWaiters]) wake();
  }

  start();
  return {
    handle,
    /** whether a device id is one of the rooms */
    isRoom: (id) => typeof id === "string" && id.startsWith(ROOM),
    commandsArrived: (owner, roomId) => commandsArrived(owner, roomId).catch((err) => console.error("[ha] commands:", err?.message ?? err)),
    /** a computer or a phone said where it stands: the rooms that play along with it follow */
    deviceSaid: (owner, device, doc) => deviceSaid(owner, device, doc).catch((err) => console.error("[ha] a device's music:", err?.message ?? err)),
    rest,
    close,
  };
}
