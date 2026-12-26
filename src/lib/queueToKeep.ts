/**
 * The queue saved as a playlist: the song playing and what comes next, each song once. What only follows by
 * itself (Autoplay's songs, drawn at random) isn't part of it, unless there's nothing else ahead: then the
 * queue is that, as in "Shuffle everything", and it's saved as it shows. Pure, for both apps.
 */
import { drawnFrom } from "./queueAhead";

export function queueToKeep<T extends { id: string }>(s: { queue: T[]; index: number; lineEnd: number; drawn: readonly string[] }): T[] {
  const drawnAt = drawnFrom(s, s.drawn);
  const songs = s.queue.slice(Math.max(0, s.index), drawnAt > s.index + 1 ? drawnAt : undefined);
  const seen = new Set<string>();
  return songs.filter((t) => !seen.has(t.id) && !!seen.add(t.id));
}
