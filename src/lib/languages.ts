/** The languages' files for the computer's windows, each in a file of its own that is only read when chosen (i18n.ts). */
import { addTexts, type Language, type Texts } from "./i18n";

const FILES: Record<Language, () => Promise<Texts>> = {
  en: async () => (await import("../locales/en")).en,
  de: async () => (await import("../locales/de")).de,
  es: async () => (await import("../locales/es")).es,
  fr: async () => (await import("../locales/fr")).fr,
  it: async () => (await import("../locales/it")).it,
  ja: async () => (await import("../locales/ja")).ja,
  "pt-BR": async () => (await import("../locales/pt-BR")).ptBR,
  ru: async () => (await import("../locales/ru")).ru,
  "zh-Hans": async () => (await import("../locales/zh")).zh,
};

/** Reads a language's texts, and the English ones beside them for what it doesn't have yet. */
export async function readTexts(language: Language): Promise<void> {
  const read = async (id: Language): Promise<void> => addTexts(id, await FILES[id]());
  await Promise.all(language === "en" ? [read("en")] : [read("en"), read(language)]);
}
