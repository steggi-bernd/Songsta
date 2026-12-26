# Playback and integration API v1

This describes the server-side foundation for output adapters and automation clients. Songsta now also includes a dedicated Home Assistant page and the companion integration in `custom_components/songsta`. Generic slots do not install a plugin loader, MQTT transport or Music Assistant connection: an output adapter still executes their commands and reports real player state. Songsta owns queues, track transitions, stream tickets, limits and listening history.

`playback.mjs` exports `createPlaybackCore({dataDir, jellyfinUrl, core, adapter})`. `core` supplies the sync store/authentication operations from `server.mjs`; `adapter` specifies the id, display name, API root, room prefix, player-id pattern and state filename. The engine returns `handle(req,res,url,pathname)`, `isRoom(id)`, `commandsArrived(owner,id)` and `close()`. `ha.mjs` is a compatibility adapter using the same engine, the original `/v1/ha` paths, `ha.json` and `ha.*` device ids. `integrations.mjs` routes explicitly configured independent adapter slots.

## Enable slots

For the standalone service, `SONGSTA_ADAPTERS=generic` is the default. Set a comma-separated list such as `generic,mqtt,music-assistant`, or an empty string to disable all additional slots. The names reserve protocol slots; they do not install those transports. At most 16 ids are allowed, matching `[a-z][a-z0-9-]{0,31}`; `ha` is reserved for the existing HA bridge. Configuration errors stop startup. Docker Compose passes `SONGSTA_ADAPTERS` and `SONGSTA_HA` from its environment or `.env`.

Embedded services use `createSyncServer({dataDir,jellyfinUrl,ha:true,adapters:["generic"]})`. `adapters` defaults to `[]` for library callers. Custom-authenticated desktop phone services do not expose either integration protocol.

`GET /health` advertises `integrations` when additional slots are enabled. `GET /v1/integrations`, with Jellyfin authentication, lists their API roots. There is no unauthenticated runtime registration or dynamic execution of adapter code.

All endpoints below are relative to `/v1/integrations/<adapter-id>` (or `/v1/ha` for the compatibility adapter). Except the authenticated root status, requests are limited to the home network, with the same forwarded-address/tunnel restrictions as the original bridge. Stream URLs must use an address reachable by the speaker, not the adapter's own loopback or container-only address.

## Pair an output adapter

1. A Jellyfin administrator sends `POST /pair` with `{"jellyfinKey":"..."}` using their Jellyfin authorization header. A server key is needed for server-side library access/streaming without a user token; it stays in the server data directory. Pairing returns `{code,until}`; the code expires after ten minutes.
2. The adapter sends `POST /link` with `{code,name?}` and receives `{key}` once. Use `Authorization: Bearer <key>` thereafter. Only a hash of this adapter key is saved. The key permits read/control plus the output transport endpoints. Wrong-code attempts are limited.
3. Send `POST /link/hello` with `{base,version?,starting?,away?,players:[...]}`. `base` is the LAN URL of the **Songsta sync server**, not the adapter. A player has `{entity,name,area?,features?,state,volume?}`. Generic ids match `[A-Za-z0-9][A-Za-z0-9._:-]{0,127}`; HA retains `media_player.*`. A hello is the adapter's complete inventory: missing players are marked gone and their music ends. Two exceptions keep a player and its room: `away:["<entity>",...]` names players the adapter still has but that can't say what they do or can right now (a receiver that is switched off); they count as unavailable. `starting:true` says the adapter's host is still starting, so nothing missing is taken as gone. At most 100 players are accepted.
4. An administrator explicitly enables each output via `PUT /players/<entity>` with `{on:true,startVolume?,maxVolume?,format?}`. `format` is `original` or `mp3`. Player discovery alone never authorizes playback.
5. Keep `GET /link/commands?since=<seq>&wait=30` open in a loop and report changes via `POST /link/states` with `{players:[...]}`. New slots count only transport calls as heartbeats. After 90 seconds without them, they are disconnected. The HA master key retains the old heartbeat behavior for compatibility.

Each slot has its own owner, key, player inventory, queue state, stream tickets and `integration-<id>.json`. Generic device ids are `smart.<adapter>.<entity>`, or a stable hash suffix if the complete id exceeds 80 characters. Room lookup accepts the returned device id, exact player id, or a spoken name. Prefer exact ids for automations. One slot currently has one owning Jellyfin profile; give different owners separate slots. Multiple clients can share a slot through scoped keys.

`DELETE /link` with Jellyfin administrator authentication revokes adapter/client keys, pending requests and tickets and removes its room presence. Re-pairing invalidates scoped clients. An owner change also discards queues, revokes old tickets and requires explicit speaker approval again. Another slot is unaffected. Buffered speaker audio cannot be recalled.

## Automation clients and permissions

The linked administrator creates clients via `POST /clients` with `{name,scopes:["read","control"]}` using Jellyfin authentication. Choose either or both scopes. The response is `{id,name,scopes,key}`; the secret is shown once and only its hash persists. Maximum 32 clients per slot. `GET /clients` lists public client metadata; `DELETE /clients/<id>` revokes one. Neither endpoint accepts a client key.

`read` permits the GET endpoints below; `control` permits the playback POST endpoints. Neither permits `/link/*`, including transport polling, acknowledgements or speaker-state reporting. Only the paired adapter key may use the transport. Read/control clients cannot configure speakers, create clients, pair or unlink. Revocation is rechecked after asynchronous catalog resolution and in waiting event requests.

## Read and control

| Method / path | Contract |
|---|---|
| `GET /` | Jellyfin-authenticated pairing status and approved player settings; not a bearer-client endpoint |
| `GET /capabilities` | API version, adapter id, supported actions, content types, queue owner and limits |
| `GET /now` | `{rooms:[...]}` with adapter/connection, player state, planned playing flag, current track, position/duration, shuffle, repeat, queue id/index/length, features, foreign playback, error and volume |
| `GET /queue?room=<id>` | `{entity,queue:{id,index,tracks,shuffle,repeat}}`; `queue:null` if no list has been started |
| `GET /lists` | Available playlist/mix ids and names, playable song counts and liked-song count |
| `GET /search?q=...` | Jellyfin songs, albums and artists; needs the paired server key |
| `GET /events?since=<revision>&wait=30` | Snapshot `{revision,connected,rooms,results}`. Returns immediately if the revision differs, otherwise waits up to 30 seconds. Feed revisions change across restarts. Coalesced snapshots, not a durable event log |
| `GET /results?room=<id>` | Recent transport command receipts, optionally filtered by room |
| `POST /play` | `{room,what,shuffle?}`; start content by name or stable reference |
| `POST /pause`, `/resume`, `/next`, `/previous`, `/stop` | `{room}` |
| `POST /volume` | `{room,level}` in the speaker's allowed range, 0..1 relative to its maximum |
| `POST /commands` | `{id?,room,command:{action,...}}`; full queue/control command API described below |

`what` accepts a spoken name or `{type:"playlist"|"mix",id:"..."}`, `{type:"liked"}`, or `{type:"song"|"album"|"artist",id:"<Jellyfin-id>"}`. Song ids may include `jf:`. Stable references do not fall back to another item if the id is missing. A song reference plays just that song; legacy name matching can continue with its album.

For `/commands`, `id` is an optional caller-generated retry id (1..80 ASCII letters, numbers, `.`, `_`, `:`, `-`). Identical commands using the same id share the result, including concurrent retries. Reusing an id with a different payload yields 409. This deduplication is bounded to 60 seconds and the current process/link; it does not promise exactly-once playback across crashes. At most 200 recent requests are retained; senders should reuse the same id when retrying a lost response.

| `command.action` | Fields / behavior |
|---|---|
| `playList` | `tracks` or `listId`, optional `listStore`, `start` (zero-based), `shuffle`, `context`, `keepOrder` |
| `play`, `pause`, `stop`, `next`, `previous` | Resume/control the current session; `stop` maps to the existing device `yield` operation |
| `seek` | `positionMs`, nonnegative milliseconds from the original song's start |
| `jump` | `trackId` of an entry already in the queue |
| `enqueue` | `tracks` or `listId`; `next:true` inserts after the current song, otherwise appends |
| `branchOff` | `tracks` or `listId`, `name`; inserts a side list after the current song. While shuffle is on, the songs behind its first one are mixed |
| `cancelBranch` | `name`; takes a side list back, and what it took out of the queue returns |
| `mixBranch` | `name`, `on:true|false`; mixes one side list or puts it in its own order, whatever shuffle does with the rest |
| `setUpcoming` | `tracks` or `listId`; replaces everything after the current song |
| `shuffle` | `on:true|false`; side lists stay next, each mixed within itself. Off restores the original order |
| `repeat` | `mode:"off"|"all"|"one"` |
| `volume` | `level` from 0 to 1, relative to `maxVolume` |
| `takeOver` | Optional `from` device id and `snapshot` list-store id; follows the existing Songsta handover contract |

Track lists use Songsta wire tracks `{id,title,artist,duration,source?,album?,...}`; duration is seconds. Up to 2,000 tracks per room. Jellyfin ids can stream directly. Local recordings can only play if matched to the same recording in Jellyfin. This core does not upload PC-only files. List references follow the existing `/v1/lists` and shared-queue document contracts.

Successful `/commands` responses contain `{id,result,transportCommands:[n,...],now}`. `result:"done"` means the server processed the queue operation, not that sound came out of a speaker. `declined` means playback could not be started. Some existing transport controls with no active session are idempotent no-ops; queue mutations/seek without a queue return 409. Invalid command data returns 400, missing content/queue tracks 404, missing scopes 403, revoked/invalid keys 401, and request-id conflicts 409.

## Output transport and execution feedback

Commands returned by `/link/commands` carry `{n,at,type,entity,...}`. Existing types include `play` (`url,cover,title,artist,album?,durationMs,positionMs,contentType`), `pause`, `resume`, `stop`, and `volume` (`level`, absolute device volume). Execute in order. Retain the sequence cursor only after handling the batch. New play/stop commands supersede older non-volume output commands for that player. Commands expire after 60 seconds; at most 200 pending output commands are kept. Do not have multiple workers compete for one slot's transport cursor. Deduplicate transport sequence numbers on the adapter side when retrying.

After execution send `POST /link/results` with `{results:[{n,state:"succeeded"|"failed",error?}]}`. Receipts start as `pending` and may become `succeeded`, `failed`, `superseded` or `expired`. Duplicate terminal acknowledgements do not overwrite a terminal result. An acknowledgement means the adapter accepted/executed the underlying call; actual `playing` must still come from player-state reports. A failed `play` stops the room at that song and keeps `error` as the player's `error` until it plays again; it does not advance the queue. A player that took a song but neither plays nor buffers it within 26 seconds stops the same way, without an error. Unknown/old receipt ids are ignored. Up to 400 recent receipts are retained in memory; they are not a durable audit trail and disappear on restart/unlink.

State reports use `{entity,state,volume?,position?|positionMs?,mediaId?,error?,foreign?}`. Volume is the physical device's absolute 0..1 value. `position` is seconds and `positionMs` milliseconds **within the supplied stream**. A seek can generate a transcoded stream starting at the requested original position; a speaker reports 0 for that stream's beginning. Report `foreign:true` when another source takes the player and `foreign:false` when Songsta takes it back. Report buffering, paused, idle, unavailable and real playback promptly; the engine uses these reports for transitions and measured listening time.

`/now.volume` retains the raw device value for HA compatibility; `/now.volumeLevel` is 0..1 relative to `maxVolume`, matching control input. These must not be interchanged. Configured limits constrain Songsta-issued output commands, not volume adjustments made independently on the physical device.

Speakers fetch `/stream/<ticket>` and `/cover/<ticket>` without a login. Tickets are time-limited, slot-local and revocable; they never contain a Jellyfin credential. Preserve stream query/path and range requests. The configured base URL is syntactically checked, not proof of actual speaker reachability.

## Adapter responsibilities and limits

Only advertise/control physical outputs that can consume the stream and implement the requested features. Do not rediscover Songsta's own virtual HA entities as physical outputs. Keep device ids stable. If two slots refer to the same physical output, coordinate ownership in the adapters; the core cannot identify that they are the same device.

Songsta owns this queue. A Music Assistant adapter must choose whether it acts as Songsta's output or owns a separately handed-over queue; two independent auto-advance loops must not run on the same session. Cross-device sample-accurate sync, announcements with snapshot/restore, arbitrary audio sources, dynamic provider installation and multi-owner sharing within one slot are not provided by this foundation.

Listening history and Replay use separate `smart.<adapter-id>` device contributions; old HA contributions remain `ha`. Persist the data directory and use a consistent process timezone for local-day/hour statistics. Queue and key state survive a restart, while live presence, event cursors, command retries and receipts do not. Speakers must reconnect/report state after restart; stale output commands are not blindly replayed. A room that was playing goes on: when its player reports that it stopped, the song is sent again from where it was, at the latest three minutes after the song would have ended. After a longer outage, and for an unavailable player, nothing starts by itself. The same three minutes apply to the next song of a list when only the adapter was away.

## Verify

```powershell
node --test tests/integrations.test.mjs tests/ha-*.test.mjs
```

Tests use isolated local HTTP servers and synthetic credentials. They do not connect to a real HA, MQTT or Music Assistant installation or prove compatibility with a physical speaker.
