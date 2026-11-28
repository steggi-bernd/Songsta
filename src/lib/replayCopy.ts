import { pluralCategory } from "./counts";
import { REPLAY_HEADLINES, type ReplayFlavor } from "../locales/replay";
import { currentLanguage, textLocale, type Language } from "./i18n";

type Values = Record<string, string | number>;
function interpolate(text: string, values: Values): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => {
    const value = values[key];
    return typeof value === "number" ? value.toLocaleString(textLocale()) : value ?? whole;
  });
}

/** One complete localized message; layout never determines word order. */
export function replayText(flavor: ReplayFlavor, values: Values = {}): string {
  return interpolate(REPLAY_HEADLINES[currentLanguage()][flavor], values);
}

type PluralMessage = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
export const FIRST_HEARD: Record<Language, PluralMessage> = {
  en: { one: "{count} song first heard here.", other: "{count} songs first heard here." },
  de: { one: "{count} Song erstmals hier gehört.", other: "{count} Songs erstmals hier gehört." },
  es: { one: "{count} canción escuchada aquí por primera vez.", other: "{count} canciones escuchadas aquí por primera vez." },
  fr: { one: "{count} titre écouté ici pour la première fois.", other: "{count} titres écoutés ici pour la première fois." },
  it: { one: "{count} brano ascoltato qui per la prima volta.", other: "{count} brani ascoltati qui per la prima volta." },
  "pt-BR": { one: "{count} música ouvida aqui pela primeira vez.", other: "{count} músicas ouvidas aqui pela primeira vez." },
  ru: { one: "{count} трек впервые в истории прослушиваний.", few: "{count} трека впервые в истории прослушиваний.", many: "{count} треков впервые в истории прослушиваний.", other: "{count} трека впервые в истории прослушиваний." },
  "zh-Hans": { other: "{count} 首首次在这里收听的歌曲。" },
  ja: { other: "ここで初めて聴いた{count}曲。" },
};

/** First occurrence in Songsta's retained history, never a claim of a lifetime discovery. */
export function replayFirstHeard(count: number): string {
  const forms = FIRST_HEARD[currentLanguage()];
  return interpolate(forms[pluralCategory(count)] ?? forms.other, { count });
}

/** CJK wraps between characters; other scripts need space for their longest word. */
export function replayWordLength(text: string): number {
  return Math.max(1, ...text.split(/[\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u).map((word) => [...word].length));
}

/** Approximate em width: CJK glyphs occupy a full em, unlike Latin letters. */
export function replayTextUnits(text: string): number {
  return Math.max(1, [...text].reduce((width, char) => width + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u.test(char) ? 1 : 0.6), 0));
}

/** CJK fallback fonts need their full vertical metrics on multiline headlines. */
export function replayLineHeight(compact = 0.96): number {
  return currentLanguage() === "ja" || currentLanguage() === "zh-Hans" ? 1.15 : compact;
}
