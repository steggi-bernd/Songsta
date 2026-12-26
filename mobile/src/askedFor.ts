/**
 * What somebody means who says a name in the car: "Night Ferry", "das Album Glasshouse Summer", "Undertow by
 * Lumen Harbor". One thing comes out, a list or a song, or nothing.
 */
export type AskedKind = "liked" | "playlist" | "mix" | "artist" | "album" | "song";

export interface Nameable<T> {
  kind: AskedKind;
  name: string;
  /** an album's or a song's artist */
  by?: string;
  /** how often it played: of two songs called the same, the one heard more */
  plays?: number;
  it: T;
}

/** Small letters without accents and signs; "&" is a word. */
const fold = (s: string): string =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/['’`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Words around the name, in the languages voices are asked in; they go from the front one after another. */
const AROUND = /^(?:(?:spiele?|play|hoere?|hore|starte?|start|put on|listen to|mach|bitte|please|mir|me|die musik von|musik von|music by|songs? by|songs von|lieder von|etwas von|something by|some|den|die|das|the|mein|meine|my)\s+)+/;
const AFTER = /\s+(?:bitte|please|(?:auf|on|in|mit|with|using) songsta)$/;
/** A word that says what it is. */
const SAYS: [RegExp, AskedKind][] = [
  [/^(?:playlist|wiedergabeliste|liste)\s+/, "playlist"],
  [/\s+(?:playlist|wiedergabeliste)$/, "playlist"],
  [/^(?:album|platte)\s+/, "album"],
  [/\s+album$/, "album"],
  [/^(?:song|lied|titel|track)\s+/, "song"],
  [/^(?:kuenstler|kunstler|artist|band|interpret)\s+/, "artist"],
  [/^mix\s+/, "mix"],
];
const LIKED = /^(?:lieblingssongs|lieblingslieder|lieblingstitel|favoriten|liked|liked songs|favorites|favourites|favorite songs|favourite songs)$/;
const BY = /\s+(?:von|by|vom|de|di|от)\s+/;
/** With nothing between two hits, the wider one: an artist's name before an album of the same name. */
const WIDE: Record<AskedKind, number> = { liked: 6, playlist: 5, mix: 4, artist: 6, album: 3, song: 0 };

function closeness(name: string, asked: string): number {
  if (!name || !asked) return 0;
  if (name === asked) return 100;
  if (name.replace(/ /g, "") === asked.replace(/ /g, "")) return 95;
  if (name.startsWith(`${asked} `)) return 70;
  const words = asked.split(" ");
  const has = new Set(name.split(" "));
  if (words.every((w) => has.has(w))) return 50 + Math.round((20 * asked.length) / Math.max(asked.length, name.length));
  return 0;
}

export function whatWasAskedFor<T>(query: string, all: readonly Nameable<T>[]): Nameable<T> | null {
  const whole = fold(query);
  let asked = whole.replace(AFTER, "");
  const bare = asked.replace(AROUND, "");
  // "Die Ärzte": a name may begin with what usually stands around one.
  const readings = [...new Set([asked, bare])];
  let kind: AskedKind | null = null;
  for (const [word, says] of SAYS) {
    if (!word.test(bare)) continue;
    kind = says;
    asked = bare.replace(word, "").trim();
    readings.push(asked, asked.replace(AROUND, ""));
    break;
  }
  if (readings.some((r) => LIKED.test(r))) return all.find((n) => n.kind === "liked") ?? null;
  let best: { score: number; hit: Nameable<T> } | null = null;
  for (const n of all) {
    const name = fold(n.name);
    const by = n.by ? fold(n.by) : "";
    let close = 0;
    for (const reading of readings) {
      close = Math.max(close, closeness(name, reading));
      if (!by) continue;
      // "Undertow by Lumen Harbor", and as some say it, the artist just after or before.
      const [title, artist] = reading.split(BY);
      if (artist && closeness(by, artist.replace(AROUND, "")) >= 50) close = Math.max(close, closeness(name, title) + 8);
      if (closeness(`${name} ${by}`, reading) >= 95 || closeness(`${by} ${name}`, reading) >= 95) close = Math.max(close, 98);
    }
    if (!close) continue;
    const score = close + WIDE[n.kind] + (kind === n.kind ? 40 : 0) + Math.min(4, Math.log10(1 + (n.plays ?? 0)) * 2);
    if (!best || score > best.score) best = { score, hit: n };
  }
  return best?.hit ?? null;
}
