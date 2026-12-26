import graph from "./genre-graph.json";
import { genreKey, genreName, splitGenres } from "./genres";
import { albumKeyOf } from "./libraryCore";
import type { Track } from "../types";

// Snapshot of design/replay-personality-genre-graph-v1/design/genre-graph.json.
// Neighbors and crossover parents are discovery links, never classification votes.
const terms = new Map<string, (typeof graph.genres)[number]>();
for (const node of graph.genres) {
  for (const name of [node.id, node.name, ...node.aliases]) terms.set(genreKey(name), node);
}
export function genreTerm(raw: string) {
  return terms.get(genreKey(raw)) ?? terms.get(genreKey(genreName(raw))) ?? terms.get(genreKey(raw.replace(/ music$/i, "")));
}
export type GenreOrigin = "user" | "track" | "siblings" | "musicbrainz" | "wikidata";
export interface GenreEvidence { source: GenreOrigin; raw: string; weight: number; at?: number }
export interface GenreAssignment { id: string; name: string; score: number; evidence: GenreEvidence[] }
export interface GenreProfile { ranked: GenreAssignment[]; unmapped: string[] }
interface AlbumEvidence { mb?: { name: string; count: number }[]; wikidata?: string[]; at?: number }

function rawGenres(tag?: string): string[] {
  return (tag ?? "").split(/[;,]/).flatMap(raw => {
    const text = raw.trim();
    if (!text) return [];
    if (genreTerm(text) || splitGenres(text).length === 1) return [text];
    return text.split("/").map(s => s.trim()).filter(Boolean);
  });
}

/** Weights express evidence priority, not calibrated probabilities. One vote per source. */
export function classifyGenre(tag?: string, album?: AlbumEvidence, siblings: readonly string[] = []): GenreProfile {
  const claims = new Map<string, GenreAssignment>();
  const unmapped = new Set<string>();
  const add = (raw: string, source: GenreOrigin, weight: number, at?: number) => {
    const node = genreTerm(raw);
    if (!node) {
      if (source === "track") unmapped.add(raw);
      return;
    }
    const row = claims.get(node.id) ?? { id: node.id, name: node.name, score: 0, evidence: [] as GenreEvidence[] };
    const existing = row.evidence.find(e => e.source === source);
    if (existing && existing.weight >= weight) return;
    if (existing) row.evidence.splice(row.evidence.indexOf(existing), 1);
    row.evidence.push({ source, raw, weight, at });
    row.score = 1 - row.evidence.reduce((remaining, e) => remaining * (1 - e.weight), 1);
    claims.set(row.id, row);
  };
  for (const raw of rawGenres(tag)) add(raw, "track", 0.93);
  const trackIds = new Set(claims.keys());
  const allow = (raw: string) => !trackIds.size || trackIds.has(genreTerm(raw)?.id ?? "");
  for (const raw of siblings) if (allow(raw)) add(raw, "siblings", 0.54);
  const votes = album?.mb ?? [];
  const max = Math.max(1, ...votes.map(v => v.count));
  for (const v of votes) if (v.count > 0 && allow(v.name)) add(v.name, "musicbrainz", 0.36 + 0.32 * v.count / max, album?.at);
  for (const raw of album?.wikidata ?? []) if (allow(raw)) add(raw, "wikidata", 0.55, album?.at);
  const ranked = [...claims.values()].filter(g => g.score >= 0.5).sort((a, b) => b.score - a.score).slice(0, 5);
  return { ranked, unmapped: [...unmapped] };
}

/** Build on catalog/metadata changes. A mixed-artist compilation never lends its genres to a track. */
export function buildGenreProfiles(tracks: Track[], known: Record<string, AlbumEvidence> = {}): Map<string, GenreProfile> {
  const albums = new Map<string, Track[]>();
  const profiles = new Map<string, GenreProfile>();
  const byTag = new Map<string | undefined, GenreProfile>();
  for (const t of tracks) {
    const key = albumKeyOf(t);
    if (!key) { profiles.set(t.id, classifyGenre(t.genre)); continue; }
    const songs = albums.get(key) ?? [];
    songs.push(t);
    albums.set(key, songs);
  }
  for (const [key, songs] of albums) {
    const mixed = new Set(songs.map(t => t.artist.trim().toLowerCase())).size > 1 ||
      songs.some(t => /\bcompilation\b/i.test(t.releaseType ?? "") || /^(various artists|various|va|verschiedene interpreten)$/i.test(t.albumArtist?.trim() ?? ""));
    const counts = new Map<string, number>();
    if (!mixed) for (const t of songs) {
      const ids = new Set(rawGenres(t.genre).map(s => genreTerm(s)?.id).filter((id): id is string => !!id));
      for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    // A majority of the other tracks must agree. A lone tagged track in a box set is insufficient.
    const fallback = [...counts].filter(([, n]) => n > (songs.length - 1) / 2).map(([id]) => id);
    // The songs of an album mostly carry the same tag, and so do many albums: each tag is judged once.
    const album = mixed ? undefined : known[key];
    const here = album ? new Map<string | undefined, GenreProfile>() : byTag;
    for (const t of songs) {
      const lent = t.genre?.trim() ? [] : fallback;
      let profile = lent.length ? undefined : here.get(t.genre);
      if (!profile) {
        profile = classifyGenre(t.genre, album, lent);
        if (!lent.length) here.set(t.genre, profile);
      }
      profiles.set(t.id, profile);
    }
  }
  return profiles;
}
/**
 * A song's genres chosen by hand (the user, 2026-12-05: "songs sollen individuell eingestuft werden können"): just
 * those, in the order chosen — the graph's genre where it knows the name, else the name as given, a genre of the
 * user's own. Its tags' other labels go: the choice is the song's genre now. Null for no usable choice.
 */
export function chosenProfile(chosen: readonly unknown[]): GenreProfile | null {
  const ranked: GenreAssignment[] = [];
  for (const raw of chosen) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const node = genreTerm(raw);
    const id = node ? node.id : `own:${genreKey(raw)}`;
    if (ranked.some((g) => g.id === id)) continue;
    const name = node ? node.name : genreName(raw);
    ranked.push({ id, name, score: 1, evidence: [{ source: "user", raw: name, weight: 1 }] });
  }
  return ranked.length ? { ranked, unmapped: [] } : null;
}

/** The chosen genres (the album edits' `genres`, kept under every id of a song) laid over the profiles found. */
export function applyChosenGenres(
  profiles: Map<string, GenreProfile>,
  tracks: readonly Track[],
  chosen: Record<string, string[]> | undefined,
  copiesOf: (t: Track) => readonly Track[] = (t) => [t]
): Map<string, GenreProfile> {
  if (!chosen || !Object.keys(chosen).length) return profiles;
  for (const t of tracks) {
    const names = chosen[t.id] ?? copiesOf(t).map((c) => chosen[c.id]).find((v) => Array.isArray(v));
    if (!Array.isArray(names)) continue;
    const profile = chosenProfile(names);
    if (profile) profiles.set(t.id, profile);
  }
  return profiles;
}

/** Unknown user-supplied labels stay available in the library and visible in the evidence view. */
export function profileNames(p: GenreProfile): string[] {
  return [...new Set([...p.ranked.map(g => g.name), ...p.unmapped.map(genreName)])];
}
export function creditGenres(totals: Map<string, number>, profile: GenreProfile, ms: number): void {
  const credible = profile.ranked.filter(g => g.score >= 0.75);
  for (const g of credible) totals.set(g.name, (totals.get(g.name) ?? 0) + ms / credible.length);
}
/** Only headline a genre distribution when at least half the listening time has credible evidence. */
export const enoughGenreCoverage = (credited: number, total: number) => total > 0 && credited >= total * 0.5;

/** Descriptive tags from measured properties or the release year. */
export function soundTags(year: number | undefined, facts?: { bpm: number; energy: number; loudness: number }): string[] {
  const tags: string[] = [];
  if (year && year >= 1900 && year <= new Date().getFullYear()) tags.push(Math.floor(year / 10) * 10 + "s");
  if (facts && facts.loudness > -70) {
    tags.push(facts.energy < 0.35 ? "Low energy" : facts.energy > 0.65 ? "High energy" : "Medium energy");
    if (facts.bpm > 0) tags.push(Math.round(facts.bpm) + " BPM");
  }
  return tags;
}
