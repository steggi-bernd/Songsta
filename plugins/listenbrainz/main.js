// ListenBrainz for Songsta: every song that counts as a play goes to your profile there.
// `songsta` is all a plugin has; plugins/README.md says what it can do.

const API = "https://api.listenbrainz.org/1";
/** How many plays go out in one request, and how many wait here at most while nothing can go out. */
const AT_ONCE = 100;
const WAITING_MAX = 3000;
/** After a failure it tries again: a minute later, then ever less often. */
const PAUSES = [60, 300, 900, 3600];

const { t } = songsta;
let settings = await songsta.settings();
let sending = false;
let failures = 0;
let again;

const ask = (path, options = {}) => songsta.fetch(API + path, { ...options, headers: { Authorization: `Token ${settings.token}` } });

/** A song the way ListenBrainz wants it. */
function songOf(song) {
  return {
    artist_name: song.artist,
    track_name: song.title,
    ...(song.album ? { release_name: song.album } : {}),
    additional_info: {
      media_player: "Songsta",
      submission_client: "Songsta",
      submission_client_version: songsta.version,
      ...(song.duration ? { duration_ms: Math.round(song.duration * 1000) } : {}),
    },
  };
}

/** Whose profile the token opens, shown on the plugin's page. */
async function signIn() {
  if (!settings.token) return songsta.status(false, "");
  try {
    const { json } = await ask("/validate-token");
    if (!json?.valid) return songsta.status(false, t("ListenBrainz doesn't accept this token"));
    songsta.status(true, t("Signed in as {name}", { name: json.user_name }));
    await sendWaiting();
  } catch {
    songsta.status(false, t("ListenBrainz can't be reached right now"));
    tryLater();
  }
}

/* ---------------------------------------------------------------- plays */

/** One after the other: two changes of the list at once would lose one of them. */
let change = Promise.resolve();
function changeWaiting(how) {
  change = change.catch(() => undefined).then(async () => songsta.storage.set("waiting", how((await songsta.storage.get("waiting")) ?? []).slice(-WAITING_MAX)));
  return change;
}

/** What's kept of a play until it's sent: no more than it takes. */
const kept = ({ at, song }) => ({ at, song: { artist: song.artist, title: song.title, album: song.album, duration: song.duration } });
const listenOf = (play) => ({ listened_at: Math.floor(play.at / 1000), track_metadata: songOf(play.song) });
const whole = (play) => !!play.song.artist && !!play.song.title;

function tryLater(seconds = PAUSES[Math.min(failures++, PAUSES.length - 1)]) {
  clearTimeout(again);
  again = setTimeout(signIn, seconds * 1000);
}

/** Sends what waits, the oldest first. What can't go out now stays and goes later. */
async function sendWaiting() {
  if (sending || !settings.token) return;
  sending = true;
  try {
    await change.catch(() => undefined);
    let batch = AT_ONCE;
    for (;;) {
      const some = ((await songsta.storage.get("waiting")) ?? []).slice(0, batch);
      if (!some.length) break;
      const res = await ask("/submit-listens", { json: { listen_type: some.length === 1 ? "single" : "import", payload: some.map(listenOf) } });
      if (res.status === 429) return tryLater(Number(res.headers["x-ratelimit-reset-in"]) || 60);
      if (res.status === 400) {
        // One of them is refused: ever smaller parts find it, and only that one is left out.
        if (some.length > 1) {
          batch = Math.ceil(some.length / 2);
          continue;
        }
        songsta.log(t("ListenBrainz refused “{title}”", { title: some[0].song.title }), res.json?.error ?? "");
      } else if (!res.ok) throw new Error(`ListenBrainz answered ${res.status}`);
      else songsta.log(some.length === 1 ? t("“{title}” sent", { title: some[0].song.title }) : t("{n} plays sent", { n: some.length }));
      // Taken out by what they are: more may have come in before or after them meanwhile.
      const done = new Set(some.map((play) => JSON.stringify(play)));
      await changeWaiting((list) => list.filter((play) => !done.has(JSON.stringify(play))));
      batch = Math.min(batch * 2, AT_ONCE);
      failures = 0;
    }
  } catch (err) {
    songsta.status(false, t("ListenBrainz can't be reached right now"));
    songsta.log(t("ListenBrainz can't be reached right now"), err.message);
    tryLater();
  } finally {
    sending = false;
  }
}

songsta.on("played", async (play) => {
  if (!whole(play) || (play.device && !settings.others)) return;
  await changeWaiting((list) => [...list, kept(play)]);
  await sendWaiting();
});

songsta.on("button", async ({ key, plays }) => {
  if (key !== "older") return;
  const older = plays.filter((play) => whole(play) && (settings.others || !play.device)).map(kept);
  await changeWaiting((list) => [...older, ...list]);
  songsta.toast(older.length ? t("{n} plays go to ListenBrainz", { n: older.length }) : t("There are no plays in the last 30 days"));
  await sendWaiting();
});

/* ---------------------------------------------------------------- what's playing right now */

let soon;
songsta.on("playing", (now) => {
  clearTimeout(soon);
  // Songsta keeps no plays at the moment (Settings → Network & privacy): then nobody hears of this one either.
  if (!now?.playing || now.private || !settings.now || !settings.token || !whole(now)) return;
  // A few seconds in: a song that's only skipped past isn't told.
  soon = setTimeout(() => {
    ask("/submit-listens", { json: { listen_type: "playing_now", payload: [{ track_metadata: songOf(now.song) }] } }).catch(() => undefined);
  }, 4000);
});

/* ---------------------------------------------------------------- love a song, from its menu */

songsta.on("menu", async ({ song }) => {
  if (!settings.token) return songsta.toast(t("Paste your token first: Settings → Extensions → ListenBrainz"));
  const { json } = await ask(`/metadata/lookup/?${new URLSearchParams({ artist_name: song.artist, recording_name: song.title })}`);
  if (!json?.recording_mbid) return songsta.toast(t("ListenBrainz doesn't know “{title}”", { title: song.title }));
  const { ok } = await ask("/feedback/recording-feedback", { json: { recording_mbid: json.recording_mbid, score: 1 } });
  songsta.toast(ok ? t("“{title}” is loved on ListenBrainz", { title: song.title }) : t("ListenBrainz can't be reached right now"));
});

/* ---------------------------------------------------------------- */

songsta.on("settings", (values) => {
  const other = values.token !== settings.token;
  settings = values;
  if (other) return signIn();
});
songsta.on("language", signIn);

signIn();
