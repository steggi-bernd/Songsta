/** All languages at once, for tests that switch between them; the apps only read in the one chosen (src/lib/languages.ts). */
import { addTexts } from "../src/lib/i18n";
import { de } from "../src/locales/de";
import { en } from "../src/locales/en";
import { es } from "../src/locales/es";
import { fr } from "../src/locales/fr";
import { it } from "../src/locales/it";
import { ja } from "../src/locales/ja";
import { ptBR } from "../src/locales/pt-BR";
import { ru } from "../src/locales/ru";
import { zh } from "../src/locales/zh";

export const dictionaries = { en, de, es, fr, it, ja, "pt-BR": ptBR, ru, "zh-Hans": zh } as const;
for (const [id, texts] of Object.entries(dictionaries)) addTexts(id as keyof typeof dictionaries, texts);
