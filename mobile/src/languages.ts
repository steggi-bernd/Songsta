/** The languages' files for the phone, each read only when chosen (src/lib/i18n.ts): nine at once cost the start time. */
import { addTexts, type Language, type Texts } from '../../src/lib/i18n';

const FILES: Record<Language, () => Texts> = {
  en: () => (require('../../src/locales/en') as typeof import('../../src/locales/en')).en,
  de: () => (require('../../src/locales/de') as typeof import('../../src/locales/de')).de,
  es: () => (require('../../src/locales/es') as typeof import('../../src/locales/es')).es,
  fr: () => (require('../../src/locales/fr') as typeof import('../../src/locales/fr')).fr,
  it: () => (require('../../src/locales/it') as typeof import('../../src/locales/it')).it,
  ja: () => (require('../../src/locales/ja') as typeof import('../../src/locales/ja')).ja,
  'pt-BR': () => (require('../../src/locales/pt-BR') as typeof import('../../src/locales/pt-BR')).ptBR,
  ru: () => (require('../../src/locales/ru') as typeof import('../../src/locales/ru')).ru,
  'zh-Hans': () => (require('../../src/locales/zh') as typeof import('../../src/locales/zh')).zh,
};

/** Reads a language's texts, and the English ones beside them for what it doesn't have yet. */
export function readTexts(language: Language): void {
  addTexts('en', FILES.en());
  if (language !== 'en') addTexts(language, FILES[language]());
}
