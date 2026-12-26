# Plugins for Songsta

A plugin adds something Songsta itself doesn't do: tell another service what you hear, fetch a playlist, turn on a lamp when the music starts. This page is for whoever writes one. To use one, open **Settings → Extensions → Discover**.

Plugins run in the desktop app on Windows and Linux. The phone app doesn't run them.

- [Your first plugin](#your-first-plugin)
- [plugin.json](#pluginjson)
- [Rights](#rights)
- [What a plugin can use](#what-a-plugin-can-use)
- [Limits](#limits)
- [Sharing it](#sharing-it)

## Your first plugin

A plugin is a folder with two files. This one counts the songs you heard since you installed it.

`plugin.json`:

```json
{
  "api": 1,
  "id": "song-counter",
  "name": "Song counter",
  "version": "1.0.0",
  "author": "Your name",
  "description": "Counts the songs you hear",
  "rights": { "playing": true }
}
```

`main.js`:

```js
let heard = (await songsta.storage.get("heard")) ?? 0;
songsta.status(true, `${heard} songs so far`);

songsta.on("played", async ({ song }) => {
  heard += 1;
  await songsta.storage.set("heard", heard);
  songsta.status(true, `${heard} songs so far`);
  songsta.log(`Heard “${song.title}”`);
});
```

In Songsta: **Settings → Extensions → Discover → Choose a folder**, look at the page, install it. After a change in the folder, press **Load again** on the plugin's page. Errors show there and in the log, with the line in `main.js`.

[`listenbrainz/`](listenbrainz) is a complete one, with a token to fill in, a retry when the internet is away, an entry in a song's menu and its texts in nine languages.

## plugin.json

| Field | |
|---|---|
| `api` | `1`. The version of what a plugin can use, described on this page. |
| `id` | 3 to 40 small letters, digits or dashes. It never changes. |
| `name`, `author` | Up to 40 characters each. |
| `version` | Like `1.2.0`. A higher one is offered as an update. |
| `description` | One line for the lists, up to 140 characters. |
| `about` | What it does, for its page. Up to 1500 characters. |
| `source` | An `https` address where its code can be read. |
| `main` | The one JavaScript file, `main.js` if left out. Up to 1 MB. |
| `icon` | An `.svg` or `.png` file beside it, up to 128 KB. |
| `color` | Its colour, like `#fb923c`. |
| `rights` | See below. What isn't in here doesn't work. |
| `setup` | The steps of setting it up, in their order. See below. |
| `howto` | Lines for "Commands and good to know". |
| `menu` | Up to three entries for a song's menu: `[{ "key": "love", "label": "Love this song" }]`. Songsta puts the plugin's name in front. |
| `changes` | `[{ "version": "1.1.0", "text": "What's new" }]`, the newest first. |
| `texts` | Its own words in other languages: `{ "de": { "Love this song": "Song lieben" } }`. Every English text above is looked up here, and so is what you pass to `songsta.t`. |

A step of `setup` always has a `text`, and may have a `hint`, an `https` `link` to open, and one of these:

```json
{ "text": "Paste your token", "field": { "key": "token", "type": "secret", "label": "Token" } }
{ "text": "Your name there", "field": { "key": "name", "type": "text", "label": "Name", "placeholder": "ada" } }
{ "text": "Bright colours", "field": { "key": "bright", "type": "switch", "label": "Bright colours", "start": true } }
{ "text": "Colour", "field": { "key": "colour", "type": "choice", "label": "Colour", "options": [{ "value": "red", "label": "Red" }, { "value": "blue", "label": "Blue" }], "start": "blue" } }
{ "text": "Send older plays", "button": { "key": "older", "label": "Send", "plays": 30 } }
```

A `secret` is sealed by the system and never shown again. A button with `plays` hands the plugin that many days of plays once, when it's pressed; it needs no right to the whole history for that.

## Rights

People see these before they install, and again when a newer version wants more. Ask for as little as you need.

| In `rights` | What people read | What it opens |
|---|---|---|
| `"playing": true` | Sees what's playing | `playing` and `played` events, `player.now()` |
| `"control": true` | Controls playback | the rest of `player` |
| `"library": true` | Reads your library | `library` |
| `"playlists": true` | Changes your playlists and likes | `playlists`, `like` |
| `"history": true` | Reads your listening history | `history` |
| `"home": true` | Talks to devices in your home network | `fetch` to addresses at home |
| `"internet": ["api.example.org"]` | Talks to api.example.org | `fetch` to these names, `https` only. `*.example.org` covers all under it. |

A plugin never gets files, programs, logins, other plugins, this computer's own addresses, or code from anywhere but its own file.

## What a plugin can use

`main.js` is a JavaScript module in a worker of its own. There is no page, no `window` and no Node, and `fetch`, `WebSocket` and `import` lead nowhere. Everything goes through `songsta`, and everything it does returns a promise.

### Knowing what happens

```js
const stop = songsta.on("playing", (now) => { … });
```

| Event | Handed over |
|---|---|
| `playing` | `{ song, playing, position, at, device?, private? }` whenever the song changes, starts, stops or jumps; `null` when nothing is there. `position` is the second it was at, at the time `at`. With `private`, no plays are kept at the moment: don't pass this one on. |
| `played` | `{ at, song, device? }` when a song counts as a play, on this computer or, with `device`, on another one. `at` is when it began. |
| `menu` | `{ key, song }` when one of its menu entries was chosen. |
| `button` | `{ key, plays? }` when one of its buttons was pressed. |
| `settings` | All values again, when something was filled in or switched. |
| `language` | The language, when it changes. |

A `song` is `{ id, title, artist, album, albumArtist, duration, year?, genre? }`.

### Doing something

| Call | |
|---|---|
| `songsta.settings()` | What was filled in, by its keys. Secrets are text here. |
| `songsta.storage.get(key)`, `.set(key, value)` | Its own memory on this computer, anything JSON can hold. |
| `songsta.fetch(address, { method, headers, body, json })` | A request. Answers `{ ok, status, headers, text, json }`, all of them values, not functions. |
| `songsta.status(ok, text)` | The line under its name: signed in, or what's wrong. |
| `songsta.log(text, detail)` | A line in the log. |
| `songsta.toast(text)` | A short note on the screen. |
| `songsta.t(text, values)` | A text in the language in use, with `{name}` filled in from `values`. |
| `songsta.player.now()` | The same as the `playing` event. |
| `songsta.player.play()`, `.pause()`, `.next()`, `.previous()`, `.seek(seconds)`, `.volume(0…1)` | As if somebody pressed it. If this computer follows another device, that one obeys. |
| `songsta.player.playSongs(ids)`, `.queueSongs(ids)` | Songs of the library, by their ids. |
| `songsta.library.songs()`, `.playlists()`, `.liked()` | Songs; a playlist is `{ id, name, songs: [ids] }`. |
| `songsta.playlists.create(name, ids)`, `.add(playlistId, ids)` | Create answers the new playlist's id. |
| `songsta.like(songId, true or false)` | |
| `songsta.history.plays(since, until)` | Plays between two times in milliseconds, the oldest first, 5000 at most. |
| `songsta.language`, `.version`, `.api`, `.plugin` | |

`setTimeout`, `setInterval`, `URL`, `URLSearchParams`, `TextEncoder` and `crypto.subtle` are there as usual.

## Limits

- 1 MB of code and 1 MB of its own memory.
- 6 requests at a time, 300 in ten minutes, 30 seconds and 10 MB each. An address that leads on to a place it has no right to is refused there.
- 100 calls in a second; more of them wait for their turn.
- A plugin that doesn't take a message for 20 seconds is started again. After three crashes in ten minutes it's switched off.

Start Songsta with `--no-plugins` to have it run none of them.

## Sharing it

Put the folder on GitHub. Anyone can install it with the address of the repository, or of the folder in it: **Settings → Extensions → Discover → From elsewhere**. It is marked *not checked* until this version is in Songsta's own list.

To get it there, open a pull request that adds it to [`index.json`](index.json). We read the code of exactly that version; its checksum is in the list, so a changed file isn't *checked* any more. A plugin gets in when it does what it says, asks for no more than it needs, and has its source in the open.

`node scripts/plugin-index.mjs` writes the entries for the plugins in this folder, and `--check` tells whether they fit.
