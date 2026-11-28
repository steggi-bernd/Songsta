import { classifyGenre } from "../src/lib/genreProfile";

export interface GenreExample { id: string; artist: string; genre?: string; vector: number[] }
export interface AcousticGenre { id: string; name: string; examples: string[] }

/** An experimental local nearest-neighbor vote. Compare different artists so
 * an album with twelve copies of one production cannot win twelve votes. */
export function suggestGenre(target: GenreExample, library: GenreExample[]): AcousticGenre | null {
  const artistKey = (s: string) => s.trim().normalize("NFKC").toLowerCase();
  const nearest = new Map<string, { id: string; distance: number; labels: ReturnType<typeof classifyGenre>["ranked"] }>();
  const vocabulary = new Set<string>();
  for (const e of library) {
    const artist = artistKey(e.artist);
    if (!artist || artist === "unknown artist" || artist === "various artists" || artist === artistKey(target.artist) || e.id === target.id || !e.genre) continue;
    const labels = classifyGenre(e.genre).ranked;
    if (!labels.length) continue;
    labels.forEach(l => vocabulary.add(l.id));
    const distance = Math.sqrt(e.vector.reduce((sum, x, i) => sum + (x - target.vector[i]) ** 2, 0) / e.vector.length);
    if (distance < (nearest.get(artist)?.distance ?? Infinity)) nearest.set(artist, { id: e.id, labels, distance });
  }
  if (nearest.size < 5 || vocabulary.size < 2) return null;
  const five = [...nearest.values()].sort((a, b) => a.distance - b.distance).slice(0, 5);
  const votes = new Map<string, { name: string; examples: string[]; weight: number }>();
  let total = 0;
  for (const n of five) {
    if (n.distance > 0.12) continue;
    const w = 1 / (0.025 + n.distance);
    total += w;
    for (const label of n.labels) {
      const vote = votes.get(label.id) ?? { name: label.name, examples: [], weight: 0 };
      vote.examples.push(n.id);
      vote.weight += w / n.labels.length;
      votes.set(label.id, vote);
    }
  }
  const first = [...votes].sort((a, b) => b[1].weight - a[1].weight)[0];
  if (!first || first[1].examples.length < 3 || first[1].weight < total * 0.7) return null;
  return { id: first[0], name: first[1].name, examples: first[1].examples };
}
