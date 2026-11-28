/**
 * The genre graph as a way to look around (Codex's genre plan, milestone C; the user, 2026-11-27: "setze
 * dich an die Genre-Überarbeitung"): which of the library's genres sit under a genre, and which are close to
 * it. Discovery only: a song keeps its own genre, the graph never votes on what a song is (lib/genreProfile.ts).
 */
import graph from "./genre-graph.json";
import { genreTerm } from "./genreProfile";

type GenreNode = (typeof graph.genres)[number];

const byId = new Map<string, GenreNode>(graph.genres.map((n) => [n.id, n]));
const children = new Map<string, string[]>();
for (const n of graph.genres) {
  for (const p of n.parents) children.set(p, [...(children.get(p) ?? []), n.id]);
}

export interface GenreNear {
  /** the library genre's own name */
  name: string;
  /** how close: 1 is the same family line, less is further */
  weight: number;
}

/**
 * For a genre by name and the names of the library's genres: those under it (two steps down at most) and
 * those close to it (its related ones either way round, its parents, its siblings), the closest first.
 * Names the graph doesn't know have no neighbours.
 */
export function genreNeighbours(name: string, library: readonly string[]): { under: GenreNear[]; near: GenreNear[] } {
  const node = genreTerm(name);
  if (!node) return { under: [], near: [] };
  const own = new Map<string, string>(); // graph id → the library's name for it
  for (const n of library) {
    const t = genreTerm(n);
    if (t && !own.has(t.id)) own.set(t.id, n);
  }
  const under = new Map<string, number>();
  for (const c of children.get(node.id) ?? []) {
    under.set(c, 1);
    for (const g of children.get(c) ?? []) if (!under.has(g)) under.set(g, 0.8);
  }
  const near = new Map<string, number>();
  const offer = (id: string, weight: number): void => {
    if (id === node.id || under.has(id)) return;
    near.set(id, Math.max(near.get(id) ?? 0, weight));
  };
  for (const r of node.related) offer(r.id, r.weight);
  for (const other of graph.genres) for (const r of other.related) if (r.id === node.id) offer(other.id, r.weight);
  for (const p of node.parents) {
    offer(p, 0.7);
    for (const sib of children.get(p) ?? []) offer(sib, 0.5);
  }
  const named = (m: Map<string, number>): GenreNear[] =>
    [...m]
      .filter(([id]) => own.has(id) && byId.has(id))
      .map(([id, weight]) => ({ name: own.get(id) as string, weight }))
      .sort((x, y) => y.weight - x.weight || x.name.localeCompare(y.name));
  return { under: named(under), near: named(near) };
}
