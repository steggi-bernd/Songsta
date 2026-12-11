/**
 * One genre of the library as a page: every song tagged with it (not the
 * home page's 50-song mix), its albums newest first, play and shuffle. The songs stand in a varied order that
 * holds through the day — artists spread out, an artist's albums taking turns — so Play doesn't go album by
 * album (the user, 2026-12-05: "keine wände des gleichen albums"); the album column's head orders them by album.
 * Opened from Explore's genre list. Below the header, the library's genres under this one and close to it
 * in the genre graph (lib/genreGraph.ts), and the closest ones' albums, each under its own genre's name:
 * related isn't the same, and no song is given a genre it doesn't have (2026-11-27).
 */
import { useMemo } from "react";
import { Tags } from "lucide-react";
import { AlbumTile, CollectionHeader } from "../components/LibraryCards";
import { TrackList } from "../components/TrackList";
import { EmptyState, ShelfScroller } from "../components/primitives";
import { newestFirst, useLibraryGenres, useLibraryIndex } from "../lib/catalogIndex";
import { genreKey } from "../lib/genres";
import { genresOfTrack } from "../lib/albumGenres";
import { plural } from "../lib/format";
import { T } from "../lib/i18n";
import { genreNeighbours } from "../lib/genreGraph";
import { seededRandom, spreadTracks } from "../lib/variety";
import { useUI } from "../stores/ui";
import type { LibGenre } from "../lib/catalogBuild";

export function GenreView({ param }: { param: string }) {
  const { albums, loaded } = useLibraryIndex();
  const genres = useLibraryGenres();
  const key = useMemo(() => {
    try {
      return decodeURIComponent(param);
    } catch {
      return param;
    }
  }, [param]);
  const genre = useMemo(() => genres.find((g) => g.key === key) ?? null, [genres, key]);
  const own = useMemo(
    () => (genre ? albums.filter((a) => a.tracks.some((t) => genresOfTrack(t).some((g) => genreKey(g) === genreKey(genre.name)))).sort(newestFirst) : []),
    [albums, genre]
  );
  // The albums' songs and the loose ones, varied: the same order all day, another tomorrow.
  const songs = useMemo(() => {
    if (!genre) return [];
    const inGenre = new Set(genre.tracks.map((t) => t.id));
    const listed = own.flatMap((a) => a.tracks.filter((t) => inGenre.has(t.id)));
    const seen = new Set(listed.map((t) => t.id));
    const d = new Date();
    return spreadTracks([...listed, ...genre.tracks.filter((t) => !seen.has(t.id))], seededRandom(`genre:${genre.key}|${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`));
  }, [genre, own]);

  // The graph's neighbours that the library has, as its own genres (their pages, their counts).
  const around = useMemo(() => {
    if (!genre) return { under: [] as LibGenre[], near: [] as LibGenre[] };
    const byName = new Map(genres.map((g) => [g.name, g]));
    const { under, near } = genreNeighbours(genre.name, genres.map((g) => g.name));
    const pick = (list: { name: string }[]): LibGenre[] => list.map((n) => byName.get(n.name)).filter((g): g is LibGenre => !!g && g.key !== genre.key);
    return { under: pick(under).slice(0, 12), near: pick(near).slice(0, 12) };
  }, [genre, genres]);
  // The two closest genres' albums that aren't on this page already.
  const shelves = useMemo(() => {
    if (!genre) return [];
    const here = new Set(own.map((a) => a.key));
    return around.near.slice(0, 2).flatMap((g) => {
      const list = albums.filter((a) => !here.has(a.key) && a.tracks.some((t) => genresOfTrack(t).some((x) => genreKey(x) === genreKey(g.name)))).sort(newestFirst).slice(0, 12);
      return list.length ? [{ genre: g, albums: list }] : [];
    });
  }, [genre, around, albums, own]);
  const navigate = useUI((st) => st.navigate);

  if (!loaded) return null;
  if (!genre) return <EmptyState icon={Tags} title={T("No songs in this genre")} body={T("None of the songs in your library carry this genre anymore.")} />;

  return (
    <div className="space-y-7">
      <CollectionHeader
        label={T("Genre")}
        title={genre.name}
        subtitle={`${plural(genre.artistCount, T("artist"), T("artists"))} · ${plural(own.length, T("album"), T("albums"))}`}
        tracks={songs}
      />
      {(around.under.length > 0 || around.near.length > 0) && (
        <div className="space-y-2.5">
          {[
            { label: T("Sub-genres"), list: around.under },
            { label: T("Related genres"), list: around.near },
          ]
            .filter((row) => row.list.length > 0)
            .map((row) => (
              <div key={row.label} className="flex flex-wrap items-center gap-2">
                <span className="mr-1 text-[12px] font-extrabold uppercase tracking-[0.1em] text-ink-hi/45">{row.label}</span>
                {row.list.map((g) => (
                  <button
                    key={g.key}
                    onClick={() => navigate({ name: "genre", param: g.route })}
                    className="rounded-full bg-ink-hi/[0.07] px-3 py-1.5 text-[13px] font-semibold text-ink-hi/90 hover:bg-ink-hi/[0.14] transition-colors"
                  >
                    {g.name} <span className="text-ink-hi/45 tabular-nums">{g.tracks.length}</span>
                  </button>
                ))}
              </div>
            ))}
        </div>
      )}
      {own.length > 1 && (
        <section>
          <h2 className="text-[22px] font-bold tracking-[-0.4px] text-ink-hi mb-3">{T("Albums")}</h2>
          <ShelfScroller>
            {own.map((a) => (
              <AlbumTile key={a.key} album={a} />
            ))}
          </ShelfScroller>
        </section>
      )}
      <TrackList tracks={songs} showAlbum sourceName={genre.name} emptyLabel={T("No songs.")} />
      {shelves.length > 0 && (
        <div className="space-y-5">
          <p className="text-[13px] text-ink-dim">{T("Close to {genre}, not the same: these albums keep their own genre.", { genre: genre.name })}</p>
          {shelves.map(({ genre: g, albums: list }) => (
            <section key={g.key}>
              <button onClick={() => navigate({ name: "genre", param: g.route })} className="mb-3 text-left text-[22px] font-bold tracking-[-0.4px] text-ink-hi hover:underline">
                {T("From {genre}", { genre: g.name })}
              </button>
              <ShelfScroller>
                {list.map((a) => (
                  <AlbumTile key={a.key} album={a} />
                ))}
              </ShelfScroller>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
