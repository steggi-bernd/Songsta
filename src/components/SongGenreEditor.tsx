/**
 * A song's genres by hand (the user, 2026-12-05: "songs sollen individuell eingestuft werden können"), from a
 * song's menu, an album's editor (every song of it at once) and Klingt wie: the genres it has now, a search over
 * every genre Songsta knows (the genre graph) and the library's own names, suggestions — its tags, its album's
 * other songs, the genres close to its own, and what similar-sounding songs by other artists carry — and the way
 * back to the genres found for it. Changes apply at once and go to the other devices with the album edits
 * (lib/genreProfile.ts chosenProfile): genre pages, mixes and Klingt wie follow at once.
 */
import { useEffect, useMemo, useState } from "react";
import { Plus, RotateCcw, Search, Sparkles, Tags, X } from "lucide-react";
import type { AcousticGenre } from "../../electron/acoustic-genre";
import graph from "../lib/genre-graph.json";
import { genreProfileOf, useAlbumGenres } from "../lib/albumGenres";
import { useLibraryGenres, useLibraryIndex } from "../lib/catalogIndex";
import { genreNeighbours } from "../lib/genreGraph";
import { genreTerm, type GenreProfile } from "../lib/genreProfile";
import { genreKey, genreName, splitGenres } from "../lib/genres";
import { T } from "../lib/i18n";
import { albumKeyOf } from "../lib/libraryCore";
import { useAlbumEdits } from "../stores/albumEdits";
import { versionsOf } from "../stores/catalog";
import { useGenreEditor } from "../stores/genreEditor";
import { useUI } from "../stores/ui";
import type { Track } from "../types";
import { Btn, IconBtn } from "./primitives";

/** At most this many genres for a song, as the genres found for it. */
const MOST = 5;

/** Mounted once (App): the editor while one is asked for. */
export function GenreEditorHost() {
  const request = useGenreEditor((s) => s.request);
  if (!request) return null;
  return <SongGenreEditor key={request.songs.map((t) => t.id).join("|")} songs={request.songs} title={request.title} onClose={() => useGenreEditor.setState({ request: null })} />;
}

/** A genre as the editor handles it: `key` the profile's id, `store` what the album edits keep (a graph id, or a name of the user's own). */
interface Chip {
  key: string;
  name: string;
  store: string;
}

const ownChip = (raw: string): Chip => {
  const name = genreName(raw);
  return { key: `own:${genreKey(name)}`, name, store: name };
};

/** A name as the editor's genre: the graph's where it knows it, else the user's own. */
function chipOf(raw: string): Chip {
  const node = genreTerm(raw);
  return node ? { key: node.id, name: node.name, store: node.id } : ownChip(raw);
}

/** What a song has now, as the library shows it: the ranked genres and its tags' labels the graph doesn't know. */
function chipsOf(p: GenreProfile): Chip[] {
  const out: Chip[] = p.ranked.map((g) => ({ key: g.id, name: g.name, store: g.id.startsWith("own:") ? g.name : g.id }));
  for (const raw of p.unmapped) {
    const chip = ownChip(raw);
    if (!out.some((c) => c.key === chip.key)) out.push(chip);
  }
  return out;
}

const ORIGIN = { user: "Your choice", track: "Track metadata", siblings: "Other tracks on this album", musicbrainz: "MusicBrainz", wikidata: "Wikidata" } as const;

/** The genre graph's names and spellings, folded once for the search. */
const SEARCHABLE = graph.genres.map((n) => ({ chip: { key: n.id, name: n.name, store: n.id } as Chip, keys: [n.name, ...n.aliases].map(genreKey) }));

function SongGenreEditor({ songs, title, onClose }: { songs: Track[]; title: string; onClose: () => void }) {
  const profiles = useAlbumGenres((s) => s.profiles);
  const chosen = useAlbumEdits((s) => s.genres);
  const library = useLibraryGenres();
  const { albums } = useLibraryIndex();
  const toast = useUI((s) => s.toast);
  const one = songs.length === 1 ? songs[0] : null;
  const [query, setQuery] = useState("");
  const [heard, setHeard] = useState<AcousticGenre | null | undefined>(undefined);
  const [listening, setListening] = useState(false);

  const copies = useMemo(() => [...new Set(songs.flatMap((t) => versionsOf(t).map((v) => v.id)))], [songs]);
  const manual = useMemo(() => copies.some((id) => Array.isArray(chosen?.[id])), [copies, chosen]);
  const now = useMemo(() => songs.map((t) => chipsOf(genreProfileOf(t, profiles))), [songs, profiles]);
  // The genres all the songs share, in the first one's order: what a choice starts from.
  const current = useMemo(() => (now[0] ?? []).filter((c) => now.every((list) => list.some((x) => x.key === c.key))), [now]);
  const differ = songs.length > 1 && now.some((list) => list.length !== current.length);
  const counts = useMemo(() => new Map(library.map((g) => [genreKey(g.name), g.tracks.length])), [library]);
  const countOf = (c: Chip): number => counts.get(genreKey(c.name)) ?? 0;
  const has = (c: Chip): boolean => current.some((x) => x.key === c.key);

  // Esc closes this one only, also over an album's editor.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const save = (list: Chip[] | null): void => {
    useAlbumEdits.getState().setGenres(copies, list?.length ? list.map((c) => c.store) : null);
  };
  const add = (c: Chip): void => {
    if (has(c)) return;
    if (current.length >= MOST) {
      toast(T("At most {count} genres for a song", { count: MOST }));
      return;
    }
    save([...current, c]);
    setQuery("");
  };
  const remove = (c: Chip): void => {
    const rest = current.filter((x) => x.key !== c.key);
    save(rest);
    if (!rest.length) toast(T("Back to the genres Songsta found"));
  };

  // The search: every genre the graph knows and the library's own names, closest spelling first, the library's most played-with first.
  const results = useMemo(() => {
    const q = genreKey(query.trim());
    if (!q) return [];
    const pool: { chip: Chip; keys: string[] }[] = [...SEARCHABLE];
    for (const g of library) if (!genreTerm(g.name)) pool.push({ chip: ownChip(g.name), keys: [genreKey(g.name)] });
    return pool
      .map((p) => ({ chip: p.chip, rank: p.keys.some((k) => k === q) ? 0 : p.keys.some((k) => k.startsWith(q)) ? 1 : p.keys.some((k) => k.includes(q)) ? 2 : 3 }))
      .filter((r) => r.rank < 3)
      .sort((a, b) => a.rank - b.rank || countOf(b.chip) - countOf(a.chip) || a.chip.name.localeCompare(b.chip.name))
      .slice(0, 8)
      .map((r) => r.chip);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, library, counts]);
  const exact = results.some((c) => genreKey(c.name) === genreKey(query.trim()));

  // Suggestions, each group without what's chosen already.
  const suggestions = useMemo(() => {
    const fresh = (list: Chip[]): Chip[] => {
      const seen = new Set(current.map((c) => c.key));
      return list.filter((c) => !seen.has(c.key) && !!seen.add(c.key));
    };
    const fromTags = fresh(songs.flatMap((t) => splitGenres(t.genre)).map(chipOf));
    // The album's other songs, by how many carry each genre.
    const tally = new Map<string, { chip: Chip; n: number }>();
    if (one) {
      const key = albumKeyOf(one);
      const album = key ? albums.find((a) => a.key === key) : undefined;
      for (const t of album?.tracks ?? []) {
        if (t.id === one.id) continue;
        for (const c of chipsOf(genreProfileOf(t, profiles))) tally.set(c.key, { chip: c, n: (tally.get(c.key)?.n ?? 0) + 1 });
      }
    }
    const fromAlbum = fresh([...tally.values()].sort((a, b) => b.n - a.n).map((x) => x.chip)).slice(0, 4);
    const first = current[0];
    const near: ReturnType<typeof genreNeighbours> = first ? genreNeighbours(first.name, library.map((g) => g.name)) : { under: [], near: [] };
    const close = fresh([...near.under, ...near.near.filter((g) => g.weight >= 0.6)].map((g) => chipOf(g.name))).slice(0, 6);
    return [
      { label: T("From its tags"), list: fromTags.slice(0, 4) },
      { label: T("From the album"), list: fromAlbum },
      { label: T("Close to {genre}", { genre: first?.name ?? "" }), list: close },
    ].filter((g) => g.list.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songs, current, albums, profiles, library, one]);

  const listen = async (): Promise<void> => {
    if (!one || !window.bytune) return;
    setListening(true);
    try {
      setHeard(await window.bytune.acousticGenre(one.id));
    } catch {
      setHeard(null);
      toast(T("Could not compare this song."), "error");
    } finally {
      setListening(false);
    }
  };
  const heardChip = heard ? chipOf(heard.name) : null;
  const sources = one && !manual ? [...new Set(genreProfileOf(one, profiles).ranked.flatMap((g) => g.evidence.map((e) => T(ORIGIN[e.source]))))] : [];

  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-black/60 animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-label={T("Edit genres")} className="w-[min(560px,94vw)] max-h-[86vh] flex flex-col rounded-2xl glass-strong-solid shadow-float">
        <div className="flex items-start gap-3 p-5 pb-2">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{T("Edit genres")}</div>
            <div className="text-[18px] font-bold text-ink-hi truncate">{title}</div>
            {songs.length > 1 && <div className="text-[12.5px] text-ink-dim">{T("For all {count} songs", { count: songs.length })}</div>}
          </div>
          <IconBtn icon={X} title={T("Close")} onClick={onClose} className="rounded-full" />
        </div>

        <div className="overflow-y-auto min-h-0 px-5 pb-5 space-y-5">
          <section>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-[14px] font-bold text-ink-hi">{manual ? T("Chosen by you") : T("Found for it")}</h3>
              {manual && (
                <button onClick={() => save(null)} className="inline-flex items-center gap-1 text-[12.5px] text-ink-dim hover:text-ink-hi">
                  <RotateCcw className="w-3.5 h-3.5" /> {T("Use automatic genres")}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2 mt-3 min-h-[34px]">
              {current.map((c) => (
                <span key={c.key} className="inline-flex items-center gap-1 h-8 pl-3.5 pr-1.5 rounded-full bg-accent/[0.16] text-[13px] font-semibold text-ink-hi">
                  {c.name}
                  <button onClick={() => remove(c)} title={T("Remove {name}", { name: c.name })} aria-label={T("Remove {name}", { name: c.name })} className="w-6 h-6 grid place-items-center rounded-full text-ink-hi/60 hover:text-ink-hi hover:bg-ink-hi/[0.12]">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
              {!current.length && <span className="text-[13px] text-ink-dim self-center">{differ ? T("These songs have different genres. What you choose here applies to all of them.") : T("Genre uncertain")}</span>}
            </div>
            {sources.length > 0 && <p className="mt-2 text-[12.5px] text-ink-dim">{T("Found in: {sources}", { sources: sources.join(" · ") })}</p>}
          </section>

          <section>
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-hi/45" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  const pick = results[0] ?? (query.trim() ? ownChip(query.trim()) : null);
                  if (pick) add(pick);
                }}
                autoFocus
                aria-label={T("Search genres")}
                placeholder={T("Search genres")}
                className="w-full h-9 pl-10 pr-4 rounded-full bg-ink-hi/[0.07] text-[13.5px] text-ink-hi placeholder:text-ink-hi/45 outline-none focus:bg-ink-hi/[0.1]"
              />
            </div>
            {query.trim() && (
              <div className="mt-2 flex flex-col">
                {results.map((c) => (
                  <button key={c.key} onClick={() => add(c)} disabled={has(c)} className="flex items-center gap-3 px-3 py-2 rounded-lg text-left hover:bg-ink-hi/[0.06] disabled:opacity-45">
                    <Tags className="w-4 h-4 text-ink-hi/50 shrink-0" />
                    <span className="flex-1 min-w-0 truncate text-[13.5px] font-semibold text-ink-hi">{c.name}</span>
                    {countOf(c) > 0 && <span className="text-[12px] text-ink-dim tabular-nums">{T("{count} songs", { count: countOf(c) })}</span>}
                  </button>
                ))}
                {!exact && (
                  <button onClick={() => add(ownChip(query.trim()))} className="flex items-center gap-3 px-3 py-2 rounded-lg text-left hover:bg-ink-hi/[0.06]">
                    <Plus className="w-4 h-4 text-ink-hi/50 shrink-0" />
                    <span className="flex-1 min-w-0 truncate text-[13.5px] text-ink-hi">{T("Add “{name}” as a genre of your own", { name: genreName(query.trim()) })}</span>
                  </button>
                )}
              </div>
            )}
          </section>

          {(suggestions.length > 0 || one) && (
            <section className="space-y-2.5">
              <h3 className="text-[14px] font-bold text-ink-hi">{T("Suggestions")}</h3>
              {suggestions.map((g) => (
                <div key={g.label} className="flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-[11.5px] font-extrabold uppercase tracking-[0.1em] text-ink-hi/45">{g.label}</span>
                  {g.list.map((c) => (
                    <button key={c.key} onClick={() => add(c)} className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-ink-hi/[0.07] text-[12.5px] font-semibold text-ink-hi/90 hover:bg-ink-hi/[0.14]">
                      <Plus className="w-3 h-3" />
                      {c.name}
                    </button>
                  ))}
                </div>
              ))}
              {one && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-[11.5px] font-extrabold uppercase tracking-[0.1em] text-ink-hi/45">{T("From the sound")}</span>
                  {heardChip ? (
                    <button onClick={() => add(heardChip)} disabled={has(heardChip)} className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-ink-hi/[0.07] text-[12.5px] font-semibold text-ink-hi/90 hover:bg-ink-hi/[0.14] disabled:opacity-45">
                      <Plus className="w-3 h-3" />
                      {heardChip.name}
                    </button>
                  ) : heard === null ? (
                    <span className="text-[12.5px] text-ink-dim">{T("Too little agreement among indexed recordings by different artists.")}</span>
                  ) : (
                    <button onClick={() => void listen()} disabled={listening} className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-ink-hi/[0.07] text-[12.5px] font-semibold text-ink-hi/90 hover:bg-ink-hi/[0.14] disabled:opacity-60">
                      <Sparkles className="w-3.5 h-3.5" />
                      {listening ? T("Comparing recordings…") : T("Suggest genre from audio")}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          <div className="flex items-end justify-between gap-4">
            <p className="text-[12.5px] leading-snug text-ink-dim">{T("Your genres count everywhere in Songsta, on genre pages, in mixes and in Sounds like, and go to your other devices.")}</p>
            <Btn variant="white" size="md" onClick={onClose}>
              {T("Done")}
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
