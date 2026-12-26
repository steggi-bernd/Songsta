/**
 * Home Assistant for Songsta's sync service (the user's pick of 2026-12-05, built from 2026-12-06): the speakers
 * Home Assistant knows become rooms here. Each one is a device of the person who linked Home Assistant, and it
 * plays from this service, so the music goes on with no app open. Songsta's own integration in Home Assistant
 * (custom_components/songsta) keeps a line open to it: it says what its speakers are doing and plays on them
 * what it's told. It never gets a Jellyfin login, and this service never gets a Home Assistant token.
 *
 * The apps show each room under Devices and follow and steer it like any other device (src/lib/homeSync.ts):
 * a room says where it stands with its presence and the shared queue and position documents, and it takes the
 * same commands. Its queue lives here, and it goes on to the next song when Home Assistant says the speaker
 * finished one.
 *
 * Rooms play together by the word { action: "join", to }: with another room (its name, its entity or its device
 * id), or with the computer or phone of that device id, whose songs they then play from this server in step
 * with it, as long as it says where it stands (PUT /v1/devices/:id). `now` names it in `followsDevice`. "leave"
 * ends it, "alone" keeps the music in this room only, { action: "timing", aheadMs } sets a speaker's timing by hand.
 *
 *   GET    /v1/ha                     the link as the apps show it (a login)
 *   POST   /v1/ha/pair                { jellyfinKey? } → { code, until }: a code the integration links with (a Jellyfin admin)
 *   DELETE /v1/ha/link                unlinked: the integration's key stops working and its rooms go (a Jellyfin admin)
 *   PUT    /v1/ha/players/:entity     { on?, name?, startVolume? (null: as loud as it is set itself), maxVolume?, format? }: a speaker given to Songsta, or taken back (a Jellyfin admin)
 *   POST   /v1/ha/link                { code, name? } → { key }: the integration links with the code
 *   POST   /v1/ha/link/hello          { base?, version?, players } → { players }: its speakers, and which of them Songsta may play on
 *   POST   /v1/ha/link/states         { players }: what they're doing now
 *   GET    /v1/ha/link/commands?since&wait   { seq, commands }: what to do, answered at once or within `wait` seconds
 *   POST   /v1/ha/play                { what, room, shuffle? } → { room, what, songs }: by name (or { type: "genre", name }), for automations, voices and other systems
 *   POST   /v1/ha/pause | resume | next | previous | stop   { room }
 *   POST   /v1/ha/volume              { room, level }
 *   GET    /v1/ha/now                 what each room plays
 *   GET    /v1/ha/lists               what one can ask for by name: playlists, mixes, liked songs
 *   GET    /v1/ha/search?q            songs, albums, artists and the nearest genre on the Jellyfin server
 *   GET    /v1/ha/stream/:ticket      one song, for a speaker; no login, the ticket is the key (for the song's length and an hour)
 *   GET    /v1/ha/cover/:ticket       its picture
 *
 * A speaker's state, in `states` and `hello`: { entity, state, volume?, position (s) or positionMs, error?,
 * foreign? }. The position is the speaker's own, in the stream it was given: a song played from its middle
 * comes as a stream that starts there (the play word's `positionMs`), and the speaker counts from 0 in it.
 * `foreign: true` when the speaker plays something the integration didn't give it.
 *
 * The integration's requests carry `Authorization: Bearer <key>`; `was`, `raum` and `mischen` work too, for
 * German automations. Songs a device names by its own id (a computer's local copy) play from the Jellyfin
 * server when it has the same recording. Nothing under /v1/ha answers from outside the home network: not through a tunnel, not
 * from a public address. A Jellyfin key, when the person linking gave one, stays in this service's data folder
 * and is never sent anywhere but to Jellyfin.
 */
import { createPlaybackCore } from "./playback.mjs";
export { plain, privateAddress, fromHomeNetwork, songIdentity, sameRecording } from "./playback.mjs";

/** Compatibility adapter: existing keys, room ids, streams and ha.json stay valid. */
export function createHaBridge(options) {
  return createPlaybackCore({ ...options, adapter: {
    id: "ha", name: "Home Assistant", route: "/v1/ha", roomPrefix: "ha.",
    playerPattern: /^media_player\.[a-z0-9_]{1,200}$/, stateFile: "ha.json",
  } });
}
