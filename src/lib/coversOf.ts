/** What a song needs for its cover to count. */
interface Pictured {
  id?: string;
  title?: string;
  album?: string;
  albumArtist?: string;
  thumb?: string;
}

/**
 * The covers a list shows itself by, one of each album, the first songs first. By the album and not by the
 * picture's address alone: a song of this computer has its cover at an address of its own, so four songs of
 * one album would show the same picture four times.
 */
export function coversOf(tracks: readonly Pictured[], max = 4): string[] {
  const covers: string[] = [];
  const albums = new Set<string>();
  for (const t of tracks) {
    if (covers.length >= max) break;
    const album = (t.album ? `${t.album}|${t.albumArtist ?? ""}` : t.title || t.id || "").toLowerCase();
    if (!t.thumb || albums.has(album) || covers.includes(t.thumb)) continue;
    albums.add(album);
    covers.push(t.thumb);
  }
  return covers;
}
