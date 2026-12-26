/**
 * What the open databases and Genius say about an artist and a song comes in English and is kept for months
 * (electron/artist-facts.ts, genius.ts): said here in the interface's language, where it's shown.
 */
import { dateText } from "./formats";
import { T, textLocale } from "./i18n";

const KINDS = ["Artist", "Band", "Orchestra", "Choir", "Character"];
/** Where most artists come from, as MusicBrainz names it; anywhere else keeps its name. */
const COUNTRIES = (
  "United States|United Kingdom|England|Scotland|Wales|Germany|France|Japan|Canada|Australia|Sweden|Norway|Finland|Denmark|Netherlands|Belgium|Italy|Spain|Brazil|Ireland|" +
  "Austria|Switzerland|South Korea|Russia|Poland|Iceland|New Zealand|Mexico|Jamaica|China|Taiwan|Portugal|Greece|Turkey|Türkiye|Ukraine|Czechia|Czech Republic|Hungary|Romania|" +
  "Israel|South Africa|Nigeria|Argentina|Chile|Colombia|Cuba|India|Indonesia|Philippines|Egypt|Morocco|Senegal|Mali|Iran|Croatia|Serbia|Slovenia|Slovakia|Bulgaria|Estonia|Latvia|Lithuania|Luxembourg"
).split("|");

/** Who an artist is: "Band · Germany · since 1994". */
export function factsText(facts: string | null | undefined): string | null {
  if (!facts) return null;
  const parts = facts.split(" · ");
  return parts
    .map((part) => {
      const since = /^since (\d{4})$/.exec(part)?.[1];
      // A person's "since" is the year they were born; only a band's is the year it began.
      if (since) return parts[0] === "Artist" ? T("born {year}", { year: since }) : T("since {year}", { year: since });
      return KINDS.includes(part) || COUNTRIES.includes(part) ? T(part) : part;
    })
    .join(" · ");
}

/** The roles Genius names most; a rarer one stays as it is. */
const ROLES = (
  "Written by|Produced by|Vocals|Lead Vocals|Background Vocals|Additional Vocals|Guitar|Acoustic Guitar|Electric Guitar|Bass Guitar|Drums|Percussion|" +
  "Piano|Keyboards|Synthesizer|Organ|Strings|Violin|Cello|Saxophone|Trumpet|Programming|Additional Production|Executive Producer|Mixing Engineer|" +
  "Mastering Engineer|Recording Engineer|Engineer|Label|Distributor|Publisher|Arranger|Composer|Lyricist|Artwork|Video Director"
).split("|");

export const creditText = (label: string): string => (ROLES.includes(label) ? T(label) : label);

const MONTHS = "January February March April May June July August September October November December".split(" ");

/** The day a song came out: "March 8, 2024", "March 2024", or a year alone. */
export function releasedText(said: string | null | undefined): string | null {
  if (!said) return null;
  const m = /^([A-Z][a-z]+)(?: (\d{1,2}),)? (\d{4})$/.exec(said.trim());
  const month = m ? MONTHS.indexOf(m[1]) : -1;
  if (!m || month < 0 || textLocale().startsWith("en")) return said;
  return dateText(new Date(Number(m[3]), month, Number(m[2] ?? 1), 12), { year: "numeric", month: "long", ...(m[2] ? { day: "numeric" } : {}) });
}
