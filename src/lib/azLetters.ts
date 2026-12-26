/**
 * What the A–Z rails go by, beside Explore's lists on the computer (components/AzRail.tsx)
 * and at the edge of the phone's (mobile/src/components/AzBar.tsx): the letter a name files
 * under, and where each letter begins in a list that runs by name.
 */
const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

/** These sort with a plain letter, but don't come apart into it and an accent as É does. */
const PLAIN: Record<string, string> = { Æ: "A", Ð: "D", Đ: "D", Ħ: "H", Ł: "L", Ø: "O", Œ: "O", Ŧ: "T" };

/** The letter a name files under: its first letter without accents, "#" for digits, signs and other scripts. */
export function azLetter(name: string): string {
  const first = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase().charAt(0);
  const plain = PLAIN[first] ?? first;
  return plain >= "A" && plain <= "Z" ? plain : "#";
}

export interface AzStop {
  letter: string;
  /** the first name filed under it, by its place in the list; null when nothing starts with it */
  at: number | null;
}

/**
 * A rail's letters in the order the list runs (backwards, Z comes first), each with where it begins.
 * "#" stands where the list has it: digits and signs sort before the letters, other scripts after
 * them; a list without either has none.
 */
export function azStops(names: readonly string[], desc = false): AzStop[] {
  const first = new Map<string, number>();
  let before: number | null = null;
  let after: number | null = null;
  names.forEach((name, i) => {
    const letter = azLetter(name);
    if (letter !== "#") {
      if (!first.has(letter)) first.set(letter, i);
      after = null;
    } else if (!first.size) before ??= i;
    else after ??= i;
  });
  const stops: AzStop[] = (desc ? [...LETTERS].reverse() : LETTERS).map((letter) => ({ letter, at: first.get(letter) ?? null }));
  if (before !== null) stops.unshift({ letter: "#", at: before });
  if (after !== null) stops.push({ letter: "#", at: after });
  return stops;
}

/** The letter with something under it that's nearest to the one at `i`, the earlier of two just as near; null when there's none. */
export function nearestStop(stops: readonly { at: number | null }[], i: number): number | null {
  for (let away = 0; away < stops.length; away++) {
    if (stops[i - away]?.at != null) return i - away;
    if (stops[i + away]?.at != null) return i + away;
  }
  return null;
}

/** The letter a list is at with `place` at its top: the last one that begins there or before it; null above the first. */
export function stopAt(stops: readonly { at: number | null }[], place: number): number | null {
  let found: number | null = null;
  stops.forEach((stop, i) => {
    if (stop.at !== null && stop.at <= place && (found === null || stop.at >= (stops[found].at as number))) found = i;
  });
  return found;
}
