/** Standalone service equivalent of the clients' measured Replay bucket format. */
const number = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0;
const pending = new WeakMap();
const object = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
function readBuckets(raw) {
    return raw.filter(b => /^\d{4}-(0[1-9]|1[0-2])$/.test(b?.month)).map(raw => {
        const b = { month: raw.month, tracks: {}, artists: {}, albums: {}, hours: Array.from({ length: 24 }, (_, i) => number(raw.hours?.[i])), days: {}, plays: number(raw.plays) };
        if (raw.estimatedMs !== undefined)
            b.estimatedMs = number(raw.estimatedMs);
        for (const field of ['tracks', 'artists', 'albums'])
            for (const [key, r] of Object.entries(object(raw[field]))) {
                const label = field === 'tracks' ? 'title' : 'name';
                if (typeof r?.[label] !== 'string')
                    continue;
                own(b[field], key, () => ({ ...r, ms: number(r.ms), plays: number(r.plays), ...(field === 'tracks' ? { lastAt: number(r.lastAt) } : {}) }));
            }
        for (const [key, value] of Object.entries(object(raw.days)))
            if (key.startsWith(b.month + '-') && /^\d{4}-\d{2}-\d{2}$/.test(key))
                b.days[key] = number(value);
        return b;
    });
}
const own = (map, key, make) => Object.hasOwn(map, key) ? map[key] : (Object.defineProperty(map, key, { value: make(), enumerable: true, writable: true, configurable: true }), map[key]);
function add(buckets, track, ms, plays, at) {
    const date = new Date(at), month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    let b = buckets.find(b => b.month === month);
    if (!b) {
        b = { month, tracks: {}, artists: {}, albums: {}, hours: Array(24).fill(0), days: {}, plays: 0 };
        buckets.push(b);
    }
    const row = own(b.tracks, track.id, () => ({ title: track.title, artist: track.artist, thumb: track.thumb ?? '', ms: 0, plays: 0, lastAt: 0 }));
    row.ms = number(row.ms) + ms;
    row.plays = number(row.plays) + plays;
    row.lastAt = Math.max(number(row.lastAt), at);
    if (track.thumb)
        row.thumb = track.thumb;
    const artist = track.artist || 'Unknown artist', key = artist.toLowerCase(), a = own(b.artists, key, () => ({ name: artist, ms: 0, plays: 0 }));
    a.ms = number(a.ms) + ms;
    a.plays = number(a.plays) + plays;
    if (track.album) {
        const album = own(b.albums, track.album.toLowerCase() + '|' + key, () => ({ name: track.album, artist: track.artist, thumb: track.thumb ?? '', ms: 0, plays: 0 }));
        album.ms = number(album.ms) + ms;
        album.plays = number(album.plays) + plays;
        if (track.thumb)
            album.thumb = track.thumb;
    }
    b.hours[date.getHours()] += ms;
    const day = month + '-' + String(date.getDate()).padStart(2, '0');
    b.days[day] = number(b.days[day]) + ms;
    b.plays = number(b.plays) + plays;
    return b;
}
function span(buckets, track, ms, at) {
    for (let cursor = at - ms; cursor < at;) {
        const date = new Date(cursor), next = cursor + (60 - date.getMinutes()) * 60000 - date.getSeconds() * 1000 - date.getMilliseconds() - (cursor - Math.trunc(cursor)), end = Math.min(next, at);
        add(buckets, track, end - cursor, 0, end === next ? end - 1 : end);
        cursor = end;
    }
}
function credit(buckets, listens, deviceId) {
    // The journal is durable and deduplicated. Maxima make retrying a credited
    // play idempotent even after an interrupted journal/snapshot publication.
    const counts = [];
    for (const l of listens)
        if (l.device === deviceId)
            add(counts, l, 0, 1, l.at);
    for (const counter of counts) {
        let b = buckets.find(b => b.month === counter.month);
        if (!b) {
            b = structuredClone(counter);
            buckets.push(b);
            continue;
        }
        b.plays = Math.max(number(b.plays), counter.plays);
        for (const field of ['tracks', 'artists', 'albums'])
            for (const [key, row] of Object.entries(counter[field])) {
                const target = own(b[field], key, () => ({ ...row, plays: 0 }));
                target.plays = Math.max(number(target.plays), row.plays);
            }
    }
}
/** CAS protects other devices' snapshots and concurrent rooms. No credentials enter Replay. */
export async function recordHaReplay(core, owner, track, ms, at, { play = false, device = { id: "ha", name: "Home Assistant" } } = {}) {
    if (!Number.isFinite(ms) || ms < 0 || ms > 7 * 86400000 || !Number.isFinite(at) || !Number.isFinite(new Date(at - ms).getTime()) || !Number.isFinite(new Date(at).getTime()) || !track?.id)
        throw Error('Invalid HA listening span');
    const user = await core.userState(owner);
    const task = (pending.get(user) ?? Promise.resolve()).catch(() => { }).then(() => publish(core, user, track, ms, at, play, device));
    pending.set(user, task);
    try {
        return await task;
    }
    finally {
        if (pending.get(user) === task)
            pending.delete(user);
    }
}
async function publish(core, user, track, ms, at, play, device) {
    for (let attempt = 0; attempt < 12; attempt++) {
        const current = user.docs.replay, devices = { ...(current?.doc?.devices ?? {}) }, old = devices[device.id];
        // A delayed pre-removal span cannot resurrect a removed publication.
        if (old?.removed && at <= number(old.at))
            return;
        const usable = old && !old.removed && Array.isArray(old.buckets);
        const buckets = usable ? readBuckets(old.buckets) : [];
        if (!old)
            for (const l of user.listens.items)
                if (l.device === device.id) {
                    const b = add(buckets, l, number(l.ms), 1, l.at);
                    b.estimatedMs = number(b.estimatedMs) + number(l.ms);
                }
        if (ms > 0)
            span(buckets, track, ms, at);
        if (play)
            credit(buckets, user.listens.items, device.id);
        const stamp = Math.max(Date.now(), number(old?.at) + 1), epoch = usable ? number(old.epoch) || stamp : Math.max(stamp, number(old?.epoch) + 1);
        const cutoff = new Date(at);
        cutoff.setMonth(cutoff.getMonth() - 36);
        const month = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}`;
        devices[device.id] = { ...(usable ? old : {}), at: stamp, epoch, name: device.name, buckets: buckets.filter(b => b.month >= month).sort((a, b) => a.month.localeCompare(b.month)), ...(old?.removed ? { removedBefore: Math.max(number(old.removedBefore), number(old.epoch)) } : {}) };
        if (!(await core.write(user, 'replay', current?.rev ?? 0, { devices })).conflict)
            return;
    }
    throw Error('HA Replay changed too often to save');
}
