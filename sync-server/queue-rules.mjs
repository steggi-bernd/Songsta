// Made by scripts/room-rules.mjs from src/lib/roomRules.ts: change the rules there, not here.
// src/lib/bringBack.ts
function marks(list, keyOf) {
  const seen = /* @__PURE__ */ new Map();
  return list.map((item) => {
    const key = keyOf(item);
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return `${n}:${key}`;
  });
}
function bringBack(now, before, keyOf) {
  const here = marks(now, keyOf);
  const has = new Set(here);
  const behind = /* @__PURE__ */ new Map();
  let anchor = null;
  marks(before, keyOf).forEach((mark, i) => {
    if (has.has(mark)) {
      anchor = mark;
      return;
    }
    const waiting = behind.get(anchor);
    if (waiting) waiting.push(before[i]);
    else behind.set(anchor, [before[i]]);
  });
  if (!behind.size) return [...now];
  const out = [...behind.get(null) ?? []];
  now.forEach((item, i) => {
    out.push(item, ...behind.get(here[i]) ?? []);
  });
  return out;
}

// src/lib/queueSections.ts
var handEnd = (length, index, lineEnd) => Math.min(length, Math.max(index + 1, lineEnd));
function branchOwners(branches, keyOf = (id) => id) {
  const owner = /* @__PURE__ */ new Map();
  for (const b of branches) for (const id of b.ids) if (!owner.has(keyOf(id))) owner.set(keyOf(id), b);
  return owner;
}
function branchPlaces(queue, index, lineEnd, branches, keyOf = (id) => id) {
  const places = /* @__PURE__ */ new Map();
  if (!branches.length) return places;
  const owners = branchOwners(branches, keyOf);
  const end = handEnd(queue.length, index, lineEnd);
  const further = /* @__PURE__ */ new Map();
  for (let i = index + 1; i < queue.length; i++) {
    const owner = owners.get(keyOf(queue[i].id));
    if (!owner) continue;
    const at = i < end ? places : further;
    const known = at.get(owner);
    if (known) known.push(i);
    else at.set(owner, [i]);
  }
  for (const [branch, at] of further) if (!places.has(branch)) places.set(branch, at);
  return places;
}
function tendedBranches(branches, queue, index) {
  if (!branches.length) return branches;
  const coming = queue.slice(index + 1).map((t) => t.id);
  const upcoming = new Set(coming);
  const current = queue[index]?.id;
  const ahead = (id) => id === current || upcoming.has(id);
  let changed = false;
  const next = [];
  for (const b of branches) {
    if (!b.ids.some(ahead)) {
      changed = true;
      continue;
    }
    let trackId = b.trackId;
    if (!trackId || !b.started && !ahead(trackId)) {
      const own = new Set(b.ids);
      trackId = (current !== void 0 && own.has(current) ? current : coming.find((id) => own.has(id))) ?? trackId;
    }
    const started = !upcoming.has(trackId);
    if (trackId !== b.trackId || started !== b.started) {
      changed = true;
      next.push({ ...b, trackId, started });
    } else {
      next.push(b);
    }
  }
  return changed ? next : branches;
}
function branchesHere(said, wires, songs) {
  if (!Array.isArray(said)) return [];
  const here = new Map(wires.map((w, i) => [w.id, songs[i]?.id ?? null]));
  const known = (id) => here.has(id) ? here.get(id) : id;
  return said.flatMap((b) => {
    if (typeof b?.name !== "string" || typeof b.trackId !== "string" || !Array.isArray(b.ids)) return [];
    const ids = b.ids.flatMap((id) => typeof id === "string" ? known(id) ?? [] : []);
    return ids.length ? [{ name: b.name, trackId: known(b.trackId) ?? "", started: b.started === true, ids, ...b.mixed === true ? { mixed: true } : {} }] : [];
  });
}
function withoutSongs(branches, songs) {
  let changed = false;
  const next = [];
  for (const b of branches) {
    if (!b.ids.some((id) => songs.has(id))) {
      next.push(b);
      continue;
    }
    changed = true;
    const ids = b.ids.filter((id) => !songs.has(id));
    if (ids.length) next.push({ ...b, ids, trackId: ids.includes(b.trackId) ? b.trackId : b.mixed ? "" : ids[0] });
  }
  return changed ? next : branches;
}
function putBack(before, now, taken, keyOf) {
  const here = new Set(now.map(keyOf));
  const behind = /* @__PURE__ */ new Map();
  let anchor = "";
  for (const song of before) {
    const key = keyOf(song);
    if (here.has(key)) {
      anchor = key;
    } else if (taken(song)) {
      const list = behind.get(anchor);
      if (list) list.push(song);
      else behind.set(anchor, [song]);
    }
  }
  const out = [...behind.get("") ?? []];
  for (const song of now) {
    out.push(song);
    const more = behind.get(keyOf(song));
    if (more) out.push(...more);
  }
  return out;
}
function placeOf(queue, id, index, by, keyOf = (song) => song.id) {
  if (by !== void 0 && queue[index + by] && keyOf(queue[index + by]) === id) return index + by;
  let best = -1;
  queue.forEach((song, i) => {
    if (keyOf(song) !== id) return;
    if (best < 0 || Math.abs(i - index) <= Math.abs(best - index)) best = i;
  });
  return best;
}
function listAround(list, id, behind, ahead) {
  const at = Math.max(0, list.findIndex((t) => t.id === id));
  return list.slice(Math.max(0, at - behind), at + ahead);
}
function orderUpTo(order, queue, index) {
  const at = order.findIndex((t) => t.id === queue[index]?.id);
  return at >= 0 ? order.slice(0, at + 1) : queue.slice(0, index + 1);
}
function orderWithout(order, left, coming, keyOf = (song) => song.id) {
  const stays = new Set(coming.map(keyOf));
  const gone = new Set(left.map(keyOf).filter((key) => !stays.has(key)));
  return gone.size ? order.filter((t) => !gone.has(keyOf(t))) : order;
}
function anchorPlace(queue, index, ahead, isIt, reach = ANCHOR_REACH) {
  const at = index + Math.max(1, ahead);
  if (at < queue.length && isIt(queue[at])) return at;
  for (let d = 1; d <= reach; d++) {
    if (at - d > index && at - d < queue.length && isIt(queue[at - d])) return at - d;
    if (at + d < queue.length && isIt(queue[at + d])) return at + d;
  }
  return -1;
}
var ANCHOR_REACH = 64;
function keptFrom(queue, index, keep, isAnchor, sent, keyOf) {
  const at = anchorPlace(queue, index, keep.ahead, isAnchor);
  if (at >= 0) return at + 1;
  const justSent = new Set(sent.slice(-ANCHOR_REACH).map(keyOf));
  let from = Math.min(queue.length, index + Math.max(1, keep.ahead));
  while (from < queue.length && justSent.has(keyOf(queue[from]))) from += 1;
  return from;
}

// src/lib/queueCore.ts
var sameId = (id) => id;
var clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function lineEndOf(s) {
  return clamp(s.lineEnd, s.index + 1, s.queue.length);
}
function intoOrder(order, current, skip, tracks) {
  const asked = new Set(tracks.map((t) => t.id));
  const from = order.findIndex((t) => t.id === current?.id) + 1 + skip;
  return [...order.slice(0, from).filter((t) => !asked.has(t.id)), ...tracks, ...order.slice(from).filter((t) => !asked.has(t.id))];
}
function clearComing(s, keepFrom = s.queue.length) {
  const kept = s.queue.slice(Math.max(s.index + 1, keepFrom));
  return { queue: [...s.queue.slice(0, s.index + 1), ...kept], lineEnd: 0, branches: [], unshuffled: s.unshuffled && [...orderUpTo(s.unshuffled, s.queue, s.index), ...kept] };
}
function takeBack(s, branch, undo, key = sameId) {
  const { queue, index, unshuffled, branches } = s;
  const ids = new Set(branch.ids.map(key));
  const brought = (t) => ids.has(key(t.id));
  const end = lineEndOf(s);
  const line = queue.slice(index + 1, end).filter((t) => !brought(t));
  const left = queue.slice(end).filter((t) => !brought(t));
  const heard = new Set(queue.slice(0, index + 1).map((t) => key(t.id)));
  const coming = undo ? putBack(undo.before, left, (t) => brought(t) && !heard.has(key(t.id)), (t) => key(t.id)) : left;
  const inOrder = new Set(undo?.unshuffled?.map((t) => key(t.id)));
  return {
    queue: [...queue.slice(0, index + 1), ...line, ...coming],
    lineEnd: index + 1 + line.length,
    unshuffled: undo?.unshuffled && unshuffled ? [...undo.unshuffled, ...unshuffled.filter((t) => !inOrder.has(key(t.id)) && !brought(t))] : unshuffled && unshuffled.filter((t) => !brought(t)),
    branches: branches.filter((b) => b.name !== branch.name)
  };
}
function enqueue(s, tracks, key = sameId) {
  const { queue, index, unshuffled, branches } = s;
  const at = lineEndOf(s);
  const waiting = new Set(queue.slice(index + 1, at).map((t) => key(t.id)));
  const fresh = tracks.filter((t) => !waiting.has(key(t.id)));
  const asked = new Set(fresh.map((t) => key(t.id)));
  return {
    at,
    fresh,
    state: {
      queue: [...queue.slice(0, at), ...fresh, ...queue.slice(at).filter((t) => !asked.has(key(t.id)))],
      lineEnd: at + fresh.length,
      unshuffled: unshuffled && intoOrder(unshuffled, queue[index], at - index - 1, fresh),
      branches: withoutSongs(branches, new Set(fresh.map((t) => t.id)))
    }
  };
}
function branchedOrder(order, current, before, next, key) {
  const inBranch = new Set(next.map((t) => key(t.id)));
  const at = current ? order.findIndex((t) => key(t.id) === key(current.id)) : -1;
  if (at < 0) return [...order.filter((t) => !inBranch.has(key(t.id))), ...next];
  const after = order.slice(at + 1).filter((t) => !inBranch.has(key(t.id)));
  return [...order.slice(0, at + 1), ...after.slice(0, before), ...next, ...after.slice(before)];
}
function stirred(songs, mix, before) {
  const next = mix(songs, before);
  return songs.length < 2 || next.some((t, i) => t !== songs[i]) ? next : [...next.slice(1), next[0]];
}
function branchOff(s, rest, name, key = sameId, pos, mix) {
  const { queue, index, unshuffled, branches } = s;
  const current = queue[index];
  const startsHere = !!current && key(rest[0].id) === key(current.id);
  const own = startsHere ? rest.slice(1) : rest;
  const next = !mix ? own : startsHere ? stirred(own, mix, current) : [own[0], ...stirred(own.slice(1), mix, own[0])];
  const end = lineEndOf(s);
  const at = clamp(pos === void 0 ? end : Math.round(pos), index + 1, queue.length);
  const keys = new Set(rest.map((t) => key(t.id)));
  const keep = (t) => !keys.has(key(t.id));
  const head = queue.slice(index + 1, at).filter(keep);
  const gone = queue.slice(index + 1, end).filter((t) => !keep(t)).length;
  return {
    undo: { before: queue.slice(end), unshuffled },
    startsHere,
    coming: next,
    state: {
      queue: [...queue.slice(0, index + 1), ...head, ...next, ...queue.slice(at).filter(keep)],
      lineEnd: end - gone + (at <= end ? next.length : 0),
      unshuffled: unshuffled && branchedOrder(unshuffled, current, head.length, own, key),
      branches: [...withoutSongs(branches, new Set(rest.map((t) => t.id))), { name, trackId: rest[0].id, started: startsHere, ids: rest.map((t) => t.id), ...mix ? { mixed: true } : {} }]
    }
  };
}
function inOwnOrder(songs, places) {
  if (!Array.isArray(places) || places.length !== songs.length || !places.every((at) => typeof at === "number" && Number.isFinite(at))) return [...songs];
  return songs.map((song, i) => ({ song, at: places[i] })).sort((a, b) => a.at - b.at).map(({ song }) => song);
}
function inOrderOf(songs, order, key) {
  const places = /* @__PURE__ */ new Map();
  order.forEach((id, i) => places.set(id, [...places.get(id) ?? [], i]));
  const left = /* @__PURE__ */ new Map();
  for (const t of songs) left.set(key(t.id), (left.get(key(t.id)) ?? 0) + 1);
  return songs.map((t) => {
    const copies = left.get(key(t.id)) ?? 1;
    left.set(key(t.id), copies - 1);
    const at = places.get(key(t.id)) ?? [];
    return { t, at: at[Math.max(0, at.length - copies)] ?? order.length };
  }).sort((a, b) => a.at - b.at).map(({ t }) => t);
}
var placesIn = (s, branches, key) => branchPlaces(s.queue, s.index, s.lineEnd, branches, key);
function arranged(queue, places, which, mix, key) {
  const out = queue.slice();
  for (const [branch, all] of places) {
    if (!which(branch)) continue;
    const chosen = mix && !branch.started ? all.find((i) => key(queue[i].id) === key(branch.trackId)) : void 0;
    const free = all.filter((i) => i !== chosen);
    if (free.length < 2) continue;
    const songs = free.map((i) => queue[i]);
    const next = mix ? stirred(songs, mix, queue[free[0] - 1]) : inOrderOf(songs, branch.ids.map(key), key);
    free.forEach((place, n) => out[place] = next[n]);
  }
  return out;
}
function marked(branches, which, mixed) {
  if (!branches.some((b) => which(b) && !!b.mixed !== mixed)) return branches;
  return branches.map((b) => {
    if (!which(b) || !!b.mixed === mixed) return b;
    const { mixed: _was, ...rest } = b;
    return mixed ? { ...rest, mixed: true } : rest;
  });
}
function mixBranch(s, name, mix, key = sameId) {
  const isIt = (b) => b.name === name;
  if (!s.branches.some(isIt)) return null;
  return { queue: arranged(s.queue, placesIn(s, s.branches, key), isIt, mix, key), branches: marked(s.branches, isIt, !!mix) };
}
function comesUp(s, at, key = sameId) {
  if (at <= s.index + 1) return false;
  for (const [branch, places] of placesIn(s, s.branches, key)) if (places.includes(at)) return !!branch.mixed;
  return true;
}
function tended(s, key = sameId) {
  const { queue, index, unshuffled } = s;
  const branches = tendedBranches(s.branches, queue, index);
  if (branches === s.branches) return null;
  const through = s.branches.filter((b) => !branches.some((kept) => kept.name === b.name));
  if (!unshuffled || !through.length) return { branches, unshuffled };
  const brought = new Set(through.flatMap((b) => b.ids.map(key)));
  const heard = queue.slice(0, index).filter((t) => brought.has(key(t.id)));
  return { branches, unshuffled: orderWithout(unshuffled, heard, queue.slice(index), (t) => key(t.id)) };
}
function moveEntry(s, from, to) {
  const { queue, index } = s;
  const end = lineEndOf(s);
  const next = [...queue];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  const marks2 = queue.map((_, i) => i > index && i < end);
  const [wasAsked] = marks2.splice(from, 1);
  const newIndex = from === index ? to : from > index && to <= index ? index + 1 : from < index && to >= index ? index - 1 : index;
  if (from === index) marks2.splice(to, 0, false);
  else {
    const playing = from < index ? index - 1 : index;
    let line = 0;
    while (marks2[playing + 1 + line]) line += 1;
    marks2.splice(to, 0, to > playing && to <= playing + line + (wasAsked ? 1 : 0));
  }
  let count = 0;
  while (marks2[newIndex + 1 + count]) count += 1;
  return { queue: next, index: newIndex, lineEnd: count ? newIndex + 1 + count : 0 };
}
function insertAt(s, tracks, at, key = sameId) {
  const { queue, index, unshuffled } = s;
  const pos = clamp(Math.round(at), index + 1, queue.length);
  const end = lineEndOf(s);
  const before = queue[pos - 1];
  const behind = unshuffled && before ? unshuffled.findIndex((t) => key(t.id) === key(before.id)) : -1;
  return {
    at: pos,
    state: {
      queue: [...queue.slice(0, pos), ...tracks, ...queue.slice(pos)],
      lineEnd: pos <= end ? end + tracks.length : s.lineEnd,
      unshuffled: unshuffled && [...unshuffled.slice(0, behind + 1), ...tracks, ...unshuffled.slice(behind + 1)]
    }
  };
}
function oneOfAKind(list, keep) {
  const out = list.slice();
  const seen = /* @__PURE__ */ new Set();
  if (out[keep]) seen.add(out[keep]);
  for (let i = 0; i < out.length; i++) {
    if (i === keep) continue;
    if (seen.has(out[i])) out[i] = { ...out[i] };
    seen.add(out[i]);
  }
  return out;
}
function roundAgain({ queue, lineEnd, branches }) {
  return lineEnd || branches.length ? { queue: [...queue], lineEnd: 0, branches: [] } : null;
}
function shuffleOn(s, mix, key = sameId, keepFrom = s.queue.length) {
  const branches = s.branches ?? [];
  const end = lineEndOf(s);
  const own = oneOfAKind(s.queue, s.index);
  const places = placesIn({ ...s, queue: own }, branches, key);
  const queue = arranged(own, places, () => true, mix, key);
  const taken = new Set([...places.values()].flat());
  const free = own.flatMap((_, i) => i >= end && i < keepFrom && !taken.has(i) ? [i] : []);
  const next = stirred(free.map((i) => own[i]), mix, queue[end - 1]);
  free.forEach((place, n) => queue[place] = next[n]);
  return { unshuffled: own, queue, branches: marked(branches, () => true, true) };
}
function shuffleOff(s, muted, key = sameId) {
  const { index, unshuffled, branches } = s;
  const queue = arranged(s.queue, placesIn(s, branches, key), (b) => !!b.mixed, null, key);
  const current = queue[index];
  const end = lineEndOf(s);
  const list = unshuffled ?? queue;
  let at = list.indexOf(current);
  if (at < 0 || list.indexOf(current, at + 1) >= 0) {
    const heard2 = queue.slice(0, index + 1).filter((t) => t.id === current.id).length;
    const copies = list.flatMap((t, i) => t.id === current.id ? [i] : []);
    at = copies.length ? copies[Math.min(Math.max(1, heard2), copies.length) - 1] : -1;
  }
  for (let i = index - 1; at < 0 && i >= 0; i--) at = list.findIndex((t) => t.id === queue[i].id);
  const line = new Set(queue.slice(index + 1, end).map((t) => t.id));
  const brought = branchOwners(branches);
  const heard = new Set(queue.slice(0, index + 1).flatMap((t) => brought.has(t.id) ? [t.id] : []));
  const upcoming = (at >= 0 ? list.slice(at + 1) : queue.slice(end)).filter((t) => !line.has(t.id) && !heard.has(t.id) && !muted(t.id));
  return { unshuffled: null, queue: [...queue.slice(0, end), ...upcoming], branches: marked(branches, () => true, false) };
}
function replaceComing(s, tracks, line, cut, key = sameId) {
  const { queue, index, unshuffled, branches } = s;
  const at = cut === void 0 ? queue.length : clamp(cut, index + 1, queue.length);
  const coming = [...tracks, ...queue.slice(at)];
  if (!coming.length) return { cleared: true, state: clearComing(s) };
  const left = queue.slice(index + 1, at);
  const stays = new Set(coming.map((t) => key(t.id)));
  return {
    cleared: false,
    state: {
      queue: [...queue.slice(0, index + 1), ...coming],
      lineEnd: line ? index + 1 + line : 0,
      // A song that's new here goes into the list's own order too, behind the one in front of it.
      unshuffled: unshuffled && bringBack(orderWithout(unshuffled, left, coming, (t) => key(t.id)), queue[index] ? [queue[index], ...coming] : coming, (t) => key(t.id)),
      branches: withoutSongs(branches, new Set(left.filter((t) => !stays.has(key(t.id))).map((t) => t.id)))
    }
  };
}

// src/lib/libraryCore.ts
var CREDIT_SPLIT = /\s*(?:,|;|\s\/\s| feat\.? | ft\.? | featuring )\s*/i;
var COMMA_NAMES = [
  "earth, wind & fire",
  "crosby, stills & nash",
  "crosby, stills, nash & young",
  "emerson, lake & palmer",
  "tyler, the creator",
  "peter, paul and mary",
  "blood, sweat & tears",
  "the good, the bad & the queen"
];
var KEPT_COMMA = "\0";
function protectNames(artist) {
  let out = artist;
  const lower = artist.toLowerCase();
  for (const name of COMMA_NAMES) {
    for (let at = lower.indexOf(name); at !== -1; at = lower.indexOf(name, at + name.length)) {
      out = out.slice(0, at) + out.slice(at, at + name.length).replace(/,/g, KEPT_COMMA) + out.slice(at + name.length);
    }
  }
  return out;
}
var restoreNames = (part) => part.split(KEPT_COMMA).join(",");
function splitCredits(artist) {
  return protectNames(artist).split(CREDIT_SPLIT).map((p) => restoreNames(p).trim()).filter(Boolean);
}
function leadArtist(artist) {
  return splitCredits(artist)[0] || artist.trim();
}
var PLACEHOLDER_ALBUM = "unknown album";
function albumKeyOf(t) {
  const album = (t.albumTag ?? t.album ?? "").trim();
  if (!album || album.toLowerCase() === PLACEHOLDER_ALBUM) return null;
  const owner = (t.albumArtist || leadArtist(t.artist)).trim().toLowerCase();
  return `${owner}|${album.toLowerCase()}`;
}

// src/lib/variety.ts
var artistOf = (t) => leadArtist(t.artist || "").toLowerCase();
var albumOf = (t) => albumKeyOf(t) ?? `song:${t.id}`;
function plainShuffle(items, random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function apart(items, groupOf) {
  const rest = [...items];
  const out = [];
  let last = null;
  while (rest.length) {
    const at = rest.findIndex((t) => groupOf(t) !== last);
    const [next] = rest.splice(at === -1 ? 0 : at, 1);
    out.push(next);
    last = groupOf(next);
  }
  return out;
}
function spreadShuffle(items, groupOf, subGroupOf, random = Math.random) {
  const groups = /* @__PURE__ */ new Map();
  for (const item of items) {
    const key = groupOf(item);
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  if (groups.size < 2 && !subGroupOf) return plainShuffle(items, random);
  const fewest = Math.max(1, Math.floor(items.length / 20));
  const lanes = [];
  const small = [];
  for (const list of groups.values()) {
    if (list.length <= fewest && groups.size > 1) small.push(...list);
    else lanes.push(subGroupOf && list.length > 2 ? spreadShuffle(list, subGroupOf, void 0, random) : plainShuffle(list, random));
  }
  if (small.length) lanes.push(apart(plainShuffle(small, random), groupOf));
  if (lanes.length < 2) return lanes[0] ?? [];
  const placed = [];
  for (const lane of lanes) {
    const n = lane.length;
    const start = random() / n;
    lane.forEach((item, k) => placed.push({ item, at: start + k / n }));
  }
  return placed.sort((a, b) => a.at - b.at).map((p) => p.item);
}
function spreadTracks(tracks, random = Math.random) {
  return spreadShuffle(tracks, artistOf, albumOf, random);
}
function shuffleAfter(first, rest, random = Math.random) {
  const out = spreadTracks(rest, random);
  if (first && out.length > 1 && artistOf(out[0]) === artistOf(first)) {
    const at = out.findIndex((t) => artistOf(t) !== artistOf(first));
    if (at > 0) out.unshift(...out.splice(at, 1));
  }
  return out;
}
export {
  branchOff,
  branchesHere,
  comesUp,
  enqueue,
  inOwnOrder,
  insertAt,
  keptFrom,
  lineEndOf,
  listAround,
  mixBranch,
  moveEntry,
  placeOf,
  replaceComing,
  roundAgain,
  shuffleAfter,
  shuffleOff,
  shuffleOn,
  takeBack,
  tended
};
