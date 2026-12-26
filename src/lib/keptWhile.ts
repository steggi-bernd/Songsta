/**
 * A result kept while what it's made from stays the same, one for the whole app: for work several places of a page
 * ask for (React's useMemo keeps one for each of them). Only the last result is kept.
 */
export function keptWhile<T>(): (from: readonly unknown[], make: () => T) => T {
  let last: { from: readonly unknown[]; value: T } | null = null;
  return (from, make) => {
    if (!last || last.from.length !== from.length || last.from.some((v, i) => !Object.is(v, from[i]))) last = { from, value: make() };
    return last.value;
  };
}
