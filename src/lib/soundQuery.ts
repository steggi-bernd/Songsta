/**
 * Searching by what the sound analysis measured: "120–130 bpm", "124 bpm", "8A", "a-Moll", "F# minor",
 * and any of them beside words ("rock 8A"). One reading of it for the search page, a list's own search
 * and the phone's.
 *
 * Text stays text: a song whose title says what was typed is found as before, and the measured ones come
 * on top of that. Only a number that says "bpm" is a tempo ("99" is a song), and only a key with its
 * "minor" or "Moll" is a key ("am" is a word), or a place on the Camelot wheel.
 */
import type { SoundFacts } from "../../electron/sound-analysis";
import { camelotLabel, camelotOf, keyLabel, keyOfCamelot } from "./soundMatch";

export interface AskedKey {
  /** pitch class, 0 = C */
  key: number;
  minor: boolean;
}

export interface SoundQuery {
  /** whole beats per minute, as lists show them, both ends in; `to` may be Infinity */
  bpm: { from: number; to: number } | null;
  /** any of these */
  keys: AskedKey[];
  /** what's left to look for in the text */
  words: string;
}

const NUMBER = "(\\d{2,3}(?:[.,]\\d+)?)";
/** "120-130", and the same in words: bis, to, à, a, до, から, 到, 至. */
const TO = "\\s*(?:-|bis|to|à|a|до|から|到|至)\\s*";
const AT_LEAST = "(?:>=?|≥|ab|über|from|over|above)";
const AT_MOST = "(?:<=?|≤|bis|unter|up to|under|below)";
const whole = (pattern: string): RegExp => new RegExp(`(?<=\\s)(?:${pattern})(?=\\s)`, "g");

const RANGE = whole(`bpm:?\\s*${NUMBER}${TO}${NUMBER}|${NUMBER}${TO}${NUMBER}\\s*bpm`);
const FROM = whole(`(?:bpm\\s*)?${AT_LEAST}\\s*${NUMBER}\\s*bpm|bpm\\s*${AT_LEAST}\\s*${NUMBER}|${NUMBER}\\s*\\+\\s*bpm|${NUMBER}\\s*bpm\\s*\\+`);
const UP_TO = whole(`(?:bpm\\s*)?${AT_MOST}\\s*${NUMBER}\\s*bpm|bpm\\s*${AT_MOST}\\s*${NUMBER}`);
const EXACT = whole(`${NUMBER}\\s*bpm|bpm:?\\s*${NUMBER}`);

const CAMELOT = whole("0?([1-9]|1[0-2])([ab])");
const ENGLISH = whole("([a-g])(#|♯|b|♭|[\\s-]sharp|[\\s-]flat)?[\\s-]?(major|minor|maj|min)");
const GERMAN = whole("(ces|cis|des|dis|eis|es|fes|fis|ges|gis|as|ais|his|[a-h])[\\s-]?(dur|moll)");

const NOTE: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
/** As German says them: H is English B, and B is B♭. */
const GERMAN_NOTE: Record<string, number> = {
  c: 0, his: 0, cis: 1, des: 1, d: 2, dis: 3, es: 3, e: 4, fes: 4, f: 5, eis: 5, fis: 6, ges: 6, g: 7, gis: 8, as: 8, a: 9, ais: 10, b: 10, h: 11, ces: 11,
};
/** Words that only join the parts of a search. */
const JOINS = new Set(["in", "und", "and"]);

const numberOf = (s: string): number => Math.round(Number(s.replace(",", ".")));

/** What a search asks of the sound, or null when it's all text. */
export function soundQuery(query: string): SoundQuery | null {
  let rest = ` ${query.normalize("NFKC").toLowerCase().replace(/[‐-―−~〜]/g, "-").replace(/[,;]\s/g, " ")} `.replace(/\s+/g, " ");
  let bpm: SoundQuery["bpm"] = null;
  const keys: AskedKey[] = [];
  const add = (key: AskedKey): void => {
    if (!keys.some((k) => k.key === key.key && k.minor === key.minor)) keys.push(key);
  };
  /** Takes every match out of what's left; the groups that matched go to `read`. */
  const take = (pattern: RegExp, read: (groups: string[]) => void): void => {
    rest = rest.replace(pattern, (...found: unknown[]) => {
      read(found.slice(1).filter((g): g is string => typeof g === "string").slice(0, -1));
      return " ";
    });
  };
  const tempo = (from: number, to: number): void => {
    bpm = { from: Math.min(from, to), to: Math.max(from, to) };
  };
  take(RANGE, ([a, b]) => tempo(numberOf(a), numberOf(b)));
  if (!bpm) take(FROM, ([a]) => tempo(numberOf(a), Infinity));
  if (!bpm) take(UP_TO, ([a]) => tempo(0, numberOf(a)));
  if (!bpm) take(EXACT, ([a]) => tempo(numberOf(a), numberOf(a)));
  take(CAMELOT, ([n, ring]) => add(keyOfCamelot({ n: Number(n), ring: ring === "a" ? "A" : "B" })));
  take(GERMAN, ([note, mode]) => add({ key: GERMAN_NOTE[note], minor: mode === "moll" }));
  take(ENGLISH, (g) => {
    const mode = g[g.length - 1];
    const sign = g.length > 2 ? g[1].trim().replace("-", "") : "";
    const step = !sign ? 0 : sign === "#" || sign === "♯" || sign === "sharp" ? 1 : -1;
    add({ key: (NOTE[g[0]] + step + 12) % 12, minor: mode.startsWith("min") });
  });
  if (!bpm && !keys.length) return null;
  const words = rest.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w) && !JOINS.has(w)).join(" ");
  return { bpm, keys, words };
}

/** Whether a song measures up to it; one that wasn't measured never does. */
export function soundFits(facts: SoundFacts | undefined, asked: SoundQuery): boolean {
  if (!facts) return false;
  if (asked.bpm) {
    const bpm = Math.round(facts.bpm);
    if (!(bpm > 0) || bpm < asked.bpm.from || bpm > asked.bpm.to) return false;
  }
  return !asked.keys.length || asked.keys.some((k) => k.key === facts.key && k.minor === facts.minor);
}

export interface SongSearch<T> {
  factsOf(song: T): SoundFacts | undefined;
  /** every word of the text somewhere in what the song says of itself */
  textFits(song: T, text: string): boolean;
}

/** A test for one song, for a list that keeps its own order. */
export function songFilter<T>(query: string, o: SongSearch<T>): (song: T) => boolean {
  const asked = soundQuery(query);
  if (!asked) return (song) => o.textFits(song, query);
  return (song) => o.textFits(song, query) || (soundFits(o.factsOf(song), asked) && (!asked.words || o.textFits(song, asked.words)));
}

/** The songs found, for a page of results: those that say it in so many words first, then the measured ones, the slower before the faster. */
export function searchSongs<T>(songs: readonly T[], query: string, o: SongSearch<T>): T[] {
  const byText = songs.filter((s) => o.textFits(s, query));
  const asked = soundQuery(query);
  if (!asked) return byText;
  const had = new Set(byText);
  const measured = songs.filter((s) => !had.has(s) && soundFits(o.factsOf(s), asked) && (!asked.words || o.textFits(s, asked.words)));
  if (asked.bpm) measured.sort((a, b) => Math.round(o.factsOf(a)?.bpm ?? 0) - Math.round(o.factsOf(b)?.bpm ?? 0));
  return [...byText, ...measured];
}

/** How the search was read, to say so above the results: "120–130 BPM · 8A a-Moll". */
export function askedText(asked: SoundQuery): string {
  const parts: string[] = [];
  if (asked.bpm) {
    const { from, to } = asked.bpm;
    parts.push(to === Infinity ? `≥ ${from} BPM` : from === 0 ? `≤ ${to} BPM` : from === to ? `${from} BPM` : `${from}–${to} BPM`);
  }
  for (const { key, minor } of asked.keys) parts.push(`${camelotLabel(camelotOf(key, minor)!)} ${keyLabel(key, minor)}`);
  return parts.join(" · ");
}

/** A song's tempo and key in a line: "124 BPM · 8A"; "" for one not measured. */
export function soundLine(facts: SoundFacts | undefined): string {
  if (!facts) return "";
  const place = camelotOf(facts.key, facts.minor);
  return [facts.bpm > 0 ? `${Math.round(facts.bpm)} BPM` : "", place ? camelotLabel(place) : ""].filter(Boolean).join(" · ");
}
