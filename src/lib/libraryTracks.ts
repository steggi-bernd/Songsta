/**
 * The player's whole catalogue: local files plus the connected servers
 * (Jellyfin, Navidrome/Subsonic), as playable Tracks. Search, AutoPlay, the
 * album/artist pages, home mixes and smart playlists all read through here,
 * so every source looks the same everywhere.
 *
 * Library tracks carry route keys instead of catalogue ids: `albumId` opens
 * the library album page, `artistId` the library artist page.
 */
import type { JellyfinLibrary, JellyfinTrack } from "../../electron/jellyfin";
import type { LocalTrack } from "../../electron/local-library";
import type { SubsonicLibrary, SubsonicTrack } from "../../electron/subsonic";
import type { Track } from "../types";
import { jellyfinToTrack } from "./jellyfinItem";
import { withRoutes } from "./libraryCore";
import { onlySongs } from "./savedState";

export * from "./libraryCore";
export { jellyfinToTrack };

/* ------------------------------------------------------------- sources */

export function localToTrack(t: LocalTrack): Track {
  return withRoutes({
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    duration: t.duration,
    thumb: t.art ?? "",
    localPath: t.path,
    source: "local",
    year: t.year,
    genre: t.genre,
    albumArtist: t.albumArtist,
    trackNo: t.trackNo,
    discNo: t.discNo,
    trackTotal: t.trackTotal,
    releaseType: t.releaseType,
    originalYear: t.originalYear,
    date: t.date,
    originalDate: t.originalDate,
    addedAt: t.addedAt ?? t.mtime,
    rg: t.rg,
    codec: t.codec,
    sampleRate: t.sampleRate,
    bitsPerSample: t.bitsPerSample,
    bitrate: t.bitrate,
    lossless: t.lossless,
  });
}

export function subsonicToTrack(t: SubsonicTrack): Track {
  return withRoutes({
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    duration: t.duration,
    thumb: t.art ?? "",
    source: "subsonic",
    year: t.year,
    genre: t.genre,
    albumArtist: t.albumArtist,
    trackNo: t.trackNo,
    discNo: t.discNo,
    trackTotal: t.trackTotal,
    releaseType: t.releaseType,
    originalYear: t.originalYear,
    date: t.date,
    originalDate: t.originalDate,
    addedAt: t.addedAt,
    rg: t.rg,
    container: t.suffix,
    codec: t.codec,
    sampleRate: t.sampleRate,
    bitsPerSample: t.bitsPerSample,
    bitrate: t.bitrate,
  });
}

/** Local files and server items all play through library:trackurl. */
export function isLibraryTrack(track: Track): boolean {
  return (
    !!track.localPath ||
    track.id.startsWith("local:") ||
    track.id.startsWith("jf:") ||
    track.id.startsWith("ss:")
  );
}

/** The music folders as the local library was last read, null while it couldn't be (lib/relinkSongs.ts asks). */
let readFolders: string[] | null = null;
export const localFoldersRead = (): string[] | null => readFolders;

export async function loadLocalTracks(): Promise<Track[]> {
  const lib = (await window.bytune?.localLibrary().catch(() => null)) as { tracks?: LocalTrack[]; folders?: { path?: string }[] } | null;
  readFolders = lib ? (lib.folders ?? []).map((f) => f?.path ?? "").filter(Boolean) : null;
  return onlySongs(lib?.tracks).map((t) => localToTrack(t as unknown as LocalTrack));
}

export async function loadJellyfinTracks(): Promise<Track[]> {
  const lib = (await window.bytune?.jellyfinLibrary().catch(() => null)) as JellyfinLibrary | null;
  return onlySongs(lib?.tracks).map((t) => jellyfinToTrack(t as unknown as JellyfinTrack));
}

export async function loadSubsonicTracks(): Promise<Track[]> {
  const lib = (await window.bytune?.subsonicLibrary().catch(() => null)) as SubsonicLibrary | null;
  return onlySongs(lib?.tracks).map((t) => subsonicToTrack(t as unknown as SubsonicTrack));
}

export async function loadAllLibraryTracks(): Promise<Track[]> {
  const [local, jf, ss] = await Promise.all([loadLocalTracks(), loadJellyfinTracks(), loadSubsonicTracks()]);
  return [...local, ...jf, ...ss];
}
