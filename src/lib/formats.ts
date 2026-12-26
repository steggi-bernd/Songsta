/**
 * Dates, numbers and plurals the interface's way. Making one of Intl's formatters is slow (about 0.1 ms on a
 * computer, more on a phone), and toLocaleDateString with options makes a new one each time: a table of a few
 * thousand albums took half a second for its dates alone. So each kind is made once per language.
 */
import { textLocale } from "./i18n";

const kinds = new Map<string, unknown>();
function kind<T>(name: string, make: () => T): T {
  let made = kinds.get(name) as T | undefined;
  if (made === undefined) kinds.set(name, (made = make()));
  return made;
}

/** A date's words, as toLocaleDateString and toLocaleTimeString write it. The options name the parts to show. */
export function dateText(at: Date | number, options: Intl.DateTimeFormatOptions): string {
  const locale = textLocale();
  const date = typeof at === "number" ? new Date(at) : at;
  if (Number.isNaN(date.getTime())) return "Invalid Date";
  return kind(`date|${locale}|${JSON.stringify(options)}`, () => new Intl.DateTimeFormat(locale, options)).format(date);
}

/** A number, as toLocaleString writes it. */
export function numberText(n: number, options: Intl.NumberFormatOptions = {}): string {
  const locale = textLocale();
  return kind(`number|${locale}|${JSON.stringify(options)}`, () => new Intl.NumberFormat(locale, options)).format(n);
}

/** What Intl's plural rules say for `n`; null where the engine has none, or none for this language. */
export function pluralRule(n: number): Intl.LDMLPluralRule | null {
  const locale = textLocale();
  const rules = kind<Intl.PluralRules | null>(`plural|${locale}`, () => {
    if (typeof Intl === "undefined" || typeof Intl.PluralRules !== "function") return null;
    try {
      return new Intl.PluralRules(locale);
    } catch {
      return null;
    }
  });
  return rules ? rules.select(n) : null;
}
