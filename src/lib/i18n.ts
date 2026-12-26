/**
 * The interface's languages, for the computer and the phone. The English text is
 * the key: `T("Add to queue")`, with `{placeholders}` for what's in it. What a
 * language doesn't have yet shows in English. Another language is another file
 * in src/locales, a line in LANGUAGES and one where its file is read (languages.ts for the
 * computer, mobile/src/languages.ts for the phone): only English and the language chosen ever
 * are, since all nine take 6 MB. Changing the language takes a reload: texts are also read when
 * modules load.
 */
export type Language = "en" | "de" | "es" | "fr" | "it" | "ja" | "pt-BR" | "ru" | "zh-Hans";
/** What can be chosen: "auto" follows the system. */
export type LanguageChoice = Language | "auto";

export const LANGUAGES: { id: Language; name: string }[] = [
  { id: "en", name: "English" },
  { id: "de", name: "Deutsch" },
  { id: "es", name: "Español" },
  { id: "fr", name: "Français" },
  { id: "it", name: "Italiano" },
  { id: "ja", name: "日本語" },
  { id: "pt-BR", name: "Português (Brasil)" },
  { id: "ru", name: "Русский" },
  { id: "zh-Hans", name: "中文（简体）" },
];

/** A language's texts by the English ones. */
export type Texts = Record<string, string>;
const tables: Partial<Record<Language, Texts>> = {};

export const isLanguage = (value: unknown): value is Language => LANGUAGES.some((language) => language.id === value);

let table: Texts = {};
let english: Texts = {};
let current: Language = "en";

export const currentLanguage = (): Language => current;

/**
 * The locale for dates and numbers inside the interface's sentences: the system's when it speaks the
 * interface's language (the region keeps its own formats), else the interface's language itself, so a
 * German interface on an English system says "Sonntag war dein Tag", not "Sunday war dein Tag".
 */
export function textLocale(): string {
  const system = typeof navigator !== "undefined" ? navigator.language || "" : "";
  const normalized = system.replace(/_/g, "-");
  const base = current.split("-")[0];
  return normalized.toLowerCase().split("-")[0] === base && languageOf(normalized) === current
    ? normalized
    : current;
}

/** A label inside a sentence: "Sorted by title"; German keeps its nouns' capitals. */
export const inSentence = (label: string): string => (current === "de" ? label : label.toLowerCase());

/** The language a system's locale means, English if we don't have it. */
export function languageOf(locale: string | null | undefined): Language {
  const parts = (locale ?? "").replace(/_/g, "-").toLowerCase().split("-");
  const [code] = parts;
  // Only Brazilian Portuguese is translated. An unspecified Portuguese locale uses this variant.
  if (code === "pt") return parts.length === 1 || parts[1] === "br" ? "pt-BR" : "en";
  // A Traditional Chinese system must not silently receive Simplified Chinese.
  if (code === "zh") {
    if (parts.includes("hant")) return "en";
    return parts.includes("hans") || parts.includes("cn") || parts.includes("sg") ? "zh-Hans" : "en";
  }
  return isLanguage(code) ? code : "en";
}

/** Hands over a language's texts, read from its file. */
export function addTexts(language: Language, texts: Texts): void {
  tables[language] = texts;
  if (language === "en") english = texts;
  if (language === current) table = texts;
}

export function setLanguage(language: Language): void {
  current = isLanguage(language) ? language : "en";
  table = tables[current] ?? english;
  if (typeof document !== "undefined") document.documentElement.lang = current;
}

/** A text of the interface in the language chosen. */
export function T(text: string, values?: Record<string, string | number | null | undefined>): string {
  const found = table[text] ?? english[text] ?? text;
  if (!values) return found;
  return found.replace(/\{(\w+)\}/g, (all, name: string) => {
    const value = values[name];
    return value === undefined || value === null ? all : String(value);
  });
}

/* ------------------------------------------------------------- on the computer: known before anything else loads */

const STORED = "songsta.language";

export function storedLanguageChoice(): LanguageChoice {
  try {
    const value = localStorage.getItem(STORED);
    return isLanguage(value) ? value : "auto";
  } catch {
    return "auto";
  }
}

export function storeLanguageChoice(choice: LanguageChoice): void {
  try {
    if (choice === "auto") localStorage.removeItem(STORED);
    else localStorage.setItem(STORED, choice);
  } catch {
    /* it stays as it is */
  }
}

// In a browser window. A phone says which language with setLanguage before its screens load; tests stay in English.
if (typeof document !== "undefined" && typeof localStorage !== "undefined" && typeof navigator !== "undefined") {
  const choice = storedLanguageChoice();
  setLanguage(choice === "auto" ? languageOf(navigator.language) : choice);
}
