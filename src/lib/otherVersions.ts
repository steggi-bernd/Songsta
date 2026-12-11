/**
 * The same song found again (the user, 2026-12-04): a song that shares most of itself with this one, or
 * one by the same artist under the same name, isn't something it "sounds like". It's this song on another
 * album, EP or single, another take of it (live, a remix, an edit) or a cover. Klingt wie shows those on
 * their own (src/views/SoundsLikeView.tsx, the phone's screens/SoundsLikeScreen.tsx) and leaves them out
 * of the band, the "sounds like" cards, the matches and the player's "Sounds like … here".
 */
import type { Track } from "../types";
import type { Kinship } from "./songDna";
import { foldTag, titleKey } from "./duplicates";
import { splitCredits } from "./libraryCore";
import { T } from "./i18n";
import type { ReleaseKind } from "./releases";

/** release: the same recording put out again; take: another recording of it; cover: someone else's. */
export type OtherVersionKind = "release" | "take" | "cover";

type Named = Pick<Track, "title" | "artist">;

/**
 * Words in brackets or after a dash that say which take a title is, not what the song is called. Words
 * that also start names ("Take Me Home", "Cut to the Feeling", "Original") only count in a phrase that
 * has one of these anyway ("Album Version", "Original Mix", "Take 2"). A piano or a slowed take and the
 * song in another language are named in one word, often enough (counted in the user's library, 2026-12-11).
 */
const TAKE =
  /\b(?:live|remix(?:ed)?|rmx|mix|edit|version|ver|remaster(?:ed)?|acoustic|demo|instrumental|extended|mono|stereo|deluxe|bonus track|sessions?|rework|vip|dub|unplugged|orchestral|karaoke|reprise|cover|re-?recorded|explicit|clean|bootleg|alternate|a cappella|acapella|take \d+|slowed|sped[- ]?up|nightcore)\b|^(?:\d{4}|(?:solo )?piano|stripped(?: down)?|english|german|french|spanish|italian|japanese|korean|chinese)$/i;
/** Take words that still mean the same recording: a remaster, the album's or single's version, a year. */
const SAME_RECORDING =
  /^(?:(?:\d{4} )?remaster(?:ed)?(?: \d{4})?(?: version)?|remastered version|album version|single version|original version|original mix|explicit(?: version)?|clean(?: version)?|mono|stereo|deluxe(?: edition| version)?|bonus track|\d{4})$/;

const BRACKET = /\s*([([{])([^)\]}]*)[)\]}]/g;
const DASH = /\s+[-–—]\s+(.+)$/;

function parts(title: string): { name: string; takes: string[] } {
  const takes: string[] = [];
  let name = title.replace(BRACKET, (whole: string, _open: string, inner: string) => {
    if (TAKE.test(inner.trim())) {
      takes.push(inner.trim());
      return " ";
    }
    return whole;
  });
  const dash = DASH.exec(name);
  if (dash && TAKE.test(dash[1].trim())) {
    takes.push(dash[1].trim());
    name = name.slice(0, dash.index);
  }
  return { name: titleKey(name), takes };
}

/** What a song is called, without what its title says about the take or who's featured: "Song (Live) - 2011 Remaster" → "song". */
export function songName(title: string): string {
  return parts(title).name;
}

/** What a title says about its take, as written: "Song (Live at Wembley)" → ["Live at Wembley"]. */
export function takeWords(title: string): string[] {
  return parts(title).takes;
}

/** The take words that make another recording ("live", "extended mix"), folded and in order: "" for the plain recording. */
function recordingOf(title: string): string {
  return parts(title)
    .takes.map((w) => foldTag(w))
    .filter((w) => w && !SAME_RECORDING.test(w))
    .sort()
    .join("|");
}

const artistsOf = (artist: string): string[] => [artist, ...splitCredits(artist)].map((a) => foldTag(a)).filter(Boolean);

/** One credited name in common: "A feat. B" and "A" are the same artist here. */
export function sameArtist(a: Named, b: Named): boolean {
  const mine = artistsOf(a.artist);
  return artistsOf(b.artist).some((n) => mine.includes(n));
}

/**
 * What `other` is to `song` when it's the same song again, or null when it's a song of its own. `kinship`
 * is Song DNA's word for the two, where it compared them: "version" means they share most of each other.
 */
export function otherVersionKind(song: Named, other: Named, kinship?: Kinship): OtherVersionKind | null {
  const name = songName(song.title);
  const sameName = !!name && name === songName(other.title);
  if (!sameName && kinship !== "version") return null;
  if (!sameArtist(song, other)) return sameName ? "cover" : "take";
  if (!sameName) return "take";
  return recordingOf(song.title) === recordingOf(other.title) ? "release" : "take";
}

/** Lengths closer than this, the same name and artist: the same song on another release, compared or not. */
const SAME_LENGTH_SEC = 8;

/**
 * Songs of the library that are this one again by name alone, for where Song DNA hasn't compared them:
 * the same artist and name, and either a take word in a title ("Live", "Extended Mix") or about the same
 * length. Two different "Intro"s by one artist are rarely that close. `byName` is the library grouped by
 * songName (namesOf), `same` tells the song's own copies.
 */
export function namedVersions<T extends Named & Pick<Track, "id" | "duration">>(song: T, byName: ReadonlyMap<string, readonly T[]>, same: (a: T, b: T) => boolean): { track: T; kind: OtherVersionKind }[] {
  const name = songName(song.title);
  if (!name) return [];
  const out: { track: T; kind: OtherVersionKind }[] = [];
  for (const t of byName.get(name) ?? []) {
    if (same(t, song) || !sameArtist(song, t)) continue;
    const kind = otherVersionKind(song, t);
    const sameLength = song.duration > 0 && t.duration > 0 && Math.abs(song.duration - t.duration) <= SAME_LENGTH_SEC;
    if (kind === "take" || (kind === "release" && sameLength)) out.push({ track: t, kind });
  }
  return out;
}

/** The library grouped by songName, for namedVersions. */
export function namesOf<T extends Named>(tracks: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const t of tracks) {
    const name = songName(t.title);
    if (!name) continue;
    const list = out.get(name);
    if (list) list.push(t);
    else out.set(name, [t]);
  }
  return out;
}

/**
 * What another version of the song is, in the user's words (2026-12-04): on another album, EP or single
 * (the kind of the release it's on), another take (with what its title says about it), a cover, or the
 * original when it came out first.
 */
export function otherVersionLabel(kind: OtherVersionKind, other: Pick<Track, "title" | "year" | "originalYear">, song: Pick<Track, "year" | "originalYear">, release?: ReleaseKind): string {
  if (kind === "cover") return isOlder(other, song) ? T("Original") : T("Cover");
  if (kind === "take") {
    const words = takeWords(other.title);
    return words.length ? `${T("Another version")} · ${words.join(" · ")}` : T("Another version");
  }
  switch (release) {
    case "album":
      return T("On another album");
    case "ep":
      return T("On another EP");
    case "single":
      return T("As a single");
    case "compilation":
      return T("On a compilation");
    default:
      return T("On another release");
  }
}

/** Which of two versions came out first, by year: the other one is the original when it's older. */
export function isOlder(other: Pick<Track, "year" | "originalYear">, song: Pick<Track, "year" | "originalYear">): boolean {
  const yearOf = (t: Pick<Track, "year" | "originalYear">): number => Math.min(...[t.originalYear, t.year].filter((y): y is number => typeof y === "number" && y > 0), Infinity);
  const a = yearOf(other);
  const b = yearOf(song);
  return Number.isFinite(a) && Number.isFinite(b) && a < b;
}
