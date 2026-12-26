/** What the phone takes from the desktop app's library logic: pure code, one copy for both. */
export type { Track } from "../../src/types";
export { jellyfinStreamPlan } from "../../electron/jellyfin-stream";
export { sameSong, songIdentity } from "../../src/lib/duplicates";
export { artistFromOpenData, OPEN_DATA_AGENT, type ArtistMeta } from "../../electron/artist-facts";
export { creditText, factsText, releasedText } from "../../src/lib/aboutTexts";
export { coversOf } from "../../src/lib/coversOf";
export { errorWords } from "../../src/lib/errorWords";
export { GENIUS_HEADERS, geniusFindWith, songFromGenius, songIsBy, type SongInfo } from "../../electron/genius";
export { primaryArtist, queryTitle } from "../../electron/song-names";
export { albumKeyOf as libraryAlbumKey, albumRoute, leadArtist, matchesQuery, splitCredits } from "../../src/lib/libraryCore";
export { hasCyrillic, toLatin } from "../../src/lib/transliterate";
export { lrcRows, sungLines, unfoldStamps } from "../../src/lib/lrc";
export { describePlayback, formatLine } from "../../src/lib/playbackFormat";
export { jellyfinItemToTrack, jellyfinToTrack } from "../../src/lib/jellyfinItem";
export { PLAY_AHEAD_MAX_MS, PLAY_AHEAD_STEP_MS } from "../../src/lib/groupSync";
export { planRooms, ROOM_AHEAD_MAX_MS, ROOM_AHEAD_STEP_MS, ROOM_GROUPS, roomsWith, type RoomStep } from "../../src/lib/roomGroups";
export {
  albumOfTrack,
  artistAlbums,
  artistTracks,
  buildAlbums,
  buildArtists,
  buildGenres,
  byPlays,
  likedAmong,
  newestFirst,
  type LibAlbum,
  type LibArtist,
  type LibGenre,
  type PlayCounts,
} from "../../src/lib/catalogBuild";
export {
  addedLabel,
  albumOrders,
  albumRowsOf,
  artistOrders,
  artistRowsOf,
  albumFormat,
  dayLabel,
  DEFAULT_EXPLORE_SORTS,
  genreOrders,
  genreRowsOf,
  groupFiling,
  nextSort,
  playlistOrders,
  playlistRowsOf,
  sortRows,
  type AlbumRow,
  type ArtistRow,
  type ExploreOrder,
  type ExploreSort,
  type ExploreTab,
  type GenreRow,
  type PlaylistEntry,
  type PlaylistRow,
} from "../../src/lib/exploreRows";
export { azLetter, azStops, nearestStop, stopAt } from "../../src/lib/azLetters";
export { allMixes, type Mix } from "../../src/lib/mixes";
export { shuffleAfter } from "../../src/lib/variety";
export { AHEAD, drawAtRandom, drawFromRun, drawnFrom, drawnSince, goesOn, putAhead, readRun, runsLow, SENT_AHEAD, shuffleList, takeAhead, type LibraryRun } from "../../src/lib/queueAhead";
export { familyOf, type GenreFamily } from "../../src/lib/genres";
export { applyChosenGenres, buildGenreProfiles, classifyGenre, profileNames } from "../../src/lib/genreProfile";
export { flowOrder } from "../../src/lib/flowOrder";
export { camelotLabel, camelotOf, DEFAULT_MATCH, keyLabel, keyOfCamelot, keyStep, matchSong, mixRules, songsInKey, type Camelot, type MatchMode, type MatchOptions, type MatchResult } from "../../src/lib/soundMatch";
export { ringSlice } from "../../src/lib/ringSlice";
export { bringBack } from "../../src/lib/bringBack";
export { recordDeletionChanges, type DeletionChange } from "../../src/lib/deletion-sync";
export { likedInOrder, mergePlaylistDocs, oneCopyEach, otherFileId, sameIdFits, songFinder, toPlaylistDoc, toWireTrack, withOwnLikes, type PlaylistDoc, type WirePlaylist, type WireTrack } from "../../src/lib/playlistSync";
export { createSyncEngine, defaultSyncAddress, DEVICE_ONLINE_MS, keptFrom, type DeviceCommand, type DevicePresence, type KeepAfter, type PlaybackNote, type QueueDoc, type RemoteDevice, type SyncEngine, type SyncStatus } from "../../src/lib/syncEngine";
export { castPlayer, EndWatch, mimeOf, upnpPlayer, type DevicePlayer } from "../../electron/device-player";
export { describe as describeRenderer, isLanUrl, parseSsdp, type Renderer } from "../../electron/upnp-control";
export {
  bringToInput,
  canSwitchOff,
  inputCode,
  inputName,
  isNetworkInput,
  linksToFollow,
  looksLikeTv as looksLikeATv,
  OWN_INPUT,
  readPower,
  RECEIVER_INPUTS,
  receiverInUse,
  sendToReceiver,
  switchOffAt,
  SwitchOffs,
  wentOffToo,
  type DeviceLink,
  type LeavingDevice,
} from "../../src/lib/devicePower";
export { TV_PAIRING_PORT, TV_REMOTE_PORT, TvCodeRefused, TvPairing, tvSecret, tvState, tvSwitchOff } from "../../src/lib/tvRemote";
export { albumListKey, completeLists, KEPT_LISTS_LOOK_EVERY_MS, LIKED_LIST, missingFromLists, playlistListKey } from "../../src/lib/keptLists";
export {
  arrangeGroups,
  artistGroupKey,
  filedByName,
  genreGroupKey,
  groupOf,
  newGroupId,
  newGroupName,
  NO_EXPLORE_GROUPS,
  readExploreGroups,
  readGroups,
  withGroupNamed,
  withItemIn,
  withItemMoved,
  withItemOut,
  withNewGroup,
  withGroupBack,
  withoutGroup,
  type Arranged,
  type ExploreGroups,
  type Filing,
  type Group,
} from "../../src/lib/libraryGroups";
export { utf8Bytes, utf8Text, type CastSocket } from "../../src/lib/castV2";
export { devicesFromMdns, MDNS_ADDRESS, MDNS_PORT, mdnsQuery, readMdns, SSDP_ADDRESS, SSDP_PORT, SSDP_SEARCH, type MdnsService, type NetDevice } from "../../src/lib/netScan";
export { Zone, type ZoneDriver, type ZoneMember, type ZonePlayState, type ZoneSong } from "../../src/lib/zoneEngine";
export { playCreditSeconds } from "../../src/lib/favoriteSync";
export { fmtLength, fmtMinutes, fmtTime, plural } from "../../src/lib/format";
export { RELEASE_LABEL } from "../../src/lib/releases";
export { isNewerVersion, latestApk, latestVersion, lookForNewVersion, NEW_VERSION_FIRST_LOOK_MS, NEW_VERSION_LOOK_EVERY_MS, NO_VERSION_MEMORY, RELEASE_PAGE, type NewVersionMemory, type ReleaseApk } from "../../src/lib/newVersion";
export { branchesHere, handRows, jumpTarget, lineInList, listAround, listRows, nextRows, orderUpTo, orderWithout, placeOf, putBack, songsBeforeBranch, withoutSongs, type BranchRow, type HandRow, type QueueBranch } from "../../src/lib/queueSections";
// The queue's rules, the same as on the computer.
import * as rules from "../../src/lib/queueCore";
export { rules };
// A queue's entries by id, edited by entry from another device (part 3 of the protocol rework).
export { applyEdits, createEntryBook, editsBetween, editsFromList, randomId, readOps, type EditPlayer, type QueueOp } from "../../src/lib/queueEntries";
export { currentLanguage, languageOf, LANGUAGES, setLanguage, T, textLocale, type Language, type LanguageChoice } from "../../src/lib/i18n";
// How the library is organised, the same as on the computer: album edits, and the documents they travel in.
export {
  applyAlbumLooks,
  applyAlbumMerges,
  applyArtistAliases,
  applySongEdits,
  baseTitle,
  creditLine,
  isLoose,
  resolveAlbumKey,
  withAlias,
  withMerge,
  withSplit,
  type AlbumEdits,
  type SongEdit,
} from "../../src/lib/albumEdits";
export { foldTag } from "../../src/lib/duplicates";
export { orderRows } from "../../src/lib/libraryOrder";
export {
  albumEditsDoc,
  albumEditsFrom,
  canonical,
  EDIT_FIELDS,
  kindOfKey,
  latestMoment,
  LIBRARY_SORTS,
  LIKED_KEY,
  OLD_ON_PHONE,
  restamp,
  stampClock,
  withOwnPins,
  type AlbumEditsDoc,
  type AlbumPicturesDoc,
  type EditStamps,
  type EditValues,
  type GroupsDoc,
  type LibraryDocName,
  type LibrarySort,
  type OrderDoc,
  type StampedMap,
} from "../../src/lib/librarySync";
export type { LibraryDocHost, ListenHost } from "../../src/lib/syncEngine";
export { fromWireSound, soundKeyOf, soundKeysOf, type KeysDoc, type SoundsDoc } from "../../src/lib/soundShare";
export { DNA_COLORS, readDnaDoc, sharedRelativesOf, type DnaDoc, type SharedRelative } from "../../src/lib/dnaShare";
export type { Kinship } from "../../src/lib/songDna";
export { namedVersions, namesOf, otherVersionKind, otherVersionLabel, type OtherVersionKind } from "../../src/lib/otherVersions";
export type { SoundFacts } from "../../electron/sound-analysis";
export { queueToKeep } from "../../src/lib/queueToKeep";
export { askedText, searchSongs, songFilter, soundLine, soundQuery } from "../../src/lib/soundQuery";
export { LISTEN_BATCH, listenKey, readListenPage, sharesListens, wireListen, type ListenDevice, type ListenPage, type SharedListen, type WireListen } from "../../src/lib/listenSync";
export { hostsOf, judgeRequest, NET_SERVICES, type NetService } from "../../src/lib/netServices";
export { problemKey, serviceProblem, SYNC_UPDATE_COMMAND, type SyncServiceInfo, type SyncServiceProblem } from "../../src/lib/syncService";
