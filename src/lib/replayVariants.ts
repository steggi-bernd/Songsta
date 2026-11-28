/**
 * More than one way to say a Replay card's headline, taking turns from period to period (Codex's concept,
 * docs/REPLAY-KONZEPT.md: "zwei bis drei Varianten der vorhandenen Karten und die stabile Auswahl"; the
 * user, 2026-11-27). The first of the existing cards is Codex's own headline (src/locales/replay.ts); the
 * new cards (a comeback, a new face) have their own. Every text in all nine languages: a switch of language
 * never mixes them, and the choice doesn't depend on the language at all.
 */
import { replayText } from "./replayCopy";
import { currentLanguage, textLocale, type Language } from "./i18n";
import { variantIndex } from "./replayStories";
import type { ReplayFlavor } from "../locales/replay";

type Values = Record<string, string | number>;
type Text = Record<Language, string>;

function fill(text: string, values: Values): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => {
    const value = values[key];
    return typeof value === "number" ? value.toLocaleString(textLocale()) : value ?? whole;
  });
}

const BASE = { intro: "introBalanced", topSongs: "topSongs", outro: "outro" } as const satisfies Record<string, ReplayFlavor>;

/** The existing cards' other headlines (after Codex's first one). */
const MORE: Record<keyof typeof BASE, Text[]> = {
  intro: [
    { en: "Here's how it sounded.", de: "So hat es geklungen.", es: "Así sonó.", fr: "Voilà comment ça a sonné.", it: "Ecco com'è suonato.", "pt-BR": "Foi assim que soou.", ru: "Вот как это звучало.", "zh-Hans": "听起来是这样的。", ja: "こんなふうに響いた。" },
    { en: "Your soundtrack, looking back.", de: "Dein Soundtrack im Rückblick.", es: "Tu banda sonora, en retrospectiva.", fr: "Ta bande-son, en rétrospective.", it: "La tua colonna sonora, in retrospettiva.", "pt-BR": "Sua trilha sonora, em retrospecto.", ru: "Твой саундтрек — оглядываясь назад.", "zh-Hans": "回顾你的配乐。", ja: "あなたのサウンドトラックを振り返る。" },
  ],
  topSongs: [
    { en: "These ran the most.", de: "Die liefen am meisten.", es: "Estas sonaron más.", fr: "Ceux-là ont tourné le plus.", it: "Questi hanno girato di più.", "pt-BR": "Estas tocaram mais.", ru: "Эти звучали чаще всего.", "zh-Hans": "这些播放得最多。", ja: "いちばん流れた曲たち。" },
    { en: "On repeat.", de: "In Dauerschleife.", es: "En bucle.", fr: "En boucle.", it: "In loop.", "pt-BR": "No repeat.", ru: "На повторе.", "zh-Hans": "单曲循环中。", ja: "ヘビーローテーション。" },
  ],
  outro: [
    { en: "The encore is yours.", de: "Die Zugabe gehört dir.", es: "El bis es tuyo.", fr: "Le rappel est à toi.", it: "Il bis è tuo.", "pt-BR": "O bis é seu.", ru: "Бис — за тобой.", "zh-Hans": "返场属于你。", ja: "アンコールはあなたのもの。" },
    { en: "To be continued.", de: "Fortsetzung folgt.", es: "Continuará.", fr: "À suivre.", it: "Continua.", "pt-BR": "Continua.", ru: "Продолжение следует.", "zh-Hans": "未完待续。", ja: "つづく。" },
  ],
};

/** The new cards' headlines. */
const NEW: Record<"comeback" | "newFace", Text[]> = {
  comeback: [
    { en: "Back after a long break.", de: "Lange nicht gehört, wieder dabei.", es: "De vuelta tras una larga pausa.", fr: "De retour après une longue pause.", it: "Di nuovo qui dopo una lunga pausa.", "pt-BR": "De volta depois de uma longa pausa.", ru: "Снова звучит после долгой паузы.", "zh-Hans": "久违之后，再次响起。", ja: "久しぶりに戻ってきた。" },
    { en: "Welcome back.", de: "Willkommen zurück.", es: "Bienvenida de vuelta.", fr: "Bon retour.", it: "Bentornata.", "pt-BR": "Bem-vinda de volta.", ru: "С возвращением.", "zh-Hans": "欢迎回来。", ja: "おかえり。" },
  ],
  newFace: [
    { en: "A new face: {artist}.", de: "Neu dabei: {artist}.", es: "Una cara nueva: {artist}.", fr: "Un nouveau visage : {artist}.", it: "Un volto nuovo: {artist}.", "pt-BR": "Um rosto novo: {artist}.", ru: "Новое имя: {artist}.", "zh-Hans": "新面孔：{artist}。", ja: "新しい顔ぶれ：{artist}。" },
    { en: "First time around: {artist}.", de: "Zum ersten Mal dabei: {artist}.", es: "Por primera vez: {artist}.", fr: "Pour la première fois : {artist}.", it: "Per la prima volta: {artist}.", "pt-BR": "Pela primeira vez: {artist}.", ru: "Впервые: {artist}.", "zh-Hans": "首次出现：{artist}。", ja: "初登場：{artist}。" },
  ],
};

export type HeadlineCategory = keyof typeof BASE | keyof typeof NEW;

/** The headline a card gets in this calendar period (`periodId` of lib/replayStories.ts). */
export function replayHeadline(category: HeadlineCategory, period: string, values: Values = {}): string {
  const lang = currentLanguage();
  if (category in BASE) {
    const base = category as keyof typeof BASE;
    const i = variantIndex(base, period, MORE[base].length + 1);
    return i === 0 ? replayText(BASE[base], values) : fill(MORE[base][i - 1][lang], values);
  }
  const list = NEW[category as keyof typeof NEW];
  return fill(list[variantIndex(category, period, list.length)][lang], values);
}
