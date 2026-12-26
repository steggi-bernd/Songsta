/**
 * Import from Spotify: read a Liked Songs export, see which songs are already
 * in the library, add those to Liked Songs in Spotify's order, and keep a
 * list of the rest to buy.
 *
 * The matching (lib/spotifyImport.ts) runs live on the catalogue: buy a song,
 * add it to a folder or to Jellyfin, and it moves from "Missing" to "In your
 * library" on its own. Uncertain matches wait for the user's word: "Same
 * song" makes them a match, "Different" puts them on the shopping list, and
 * "Choose…" (or "I have it…" on a missing song) picks the library song by
 * hand. Decided songs leave the check list; "Your decisions" undoes them.
 *
 * With the param "playlist" (the + menu) or "playlist:<id>" (an empty
 * playlist) it recovers a Spotify playlist the same way: its export —
 * Exportify's CSV, or Playlist1.json with every playlist to pick from — is
 * matched, and the songs found go into a ByTune playlist in Spotify's order.
 * The decisions are the Liked import's: a song settled once is settled.
 *
 * Several come over at once: files picked or dropped together, Exportify's
 * "Export All" ZIP or Spotify's own data download (lib/spotifyFiles.ts) are
 * ticked in a list and brought over in one go, each into a playlist of its own
 * (or the one of its name, as chosen); an overview then shows how far each got
 * and keeps one shopping list for all of them.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronDown, ChevronRight, Copy, ExternalLink, FileDown, FileUp, Heart, ListMusic, ListPlus, PackageOpen, RotateCcw, Search, ShoppingBag, Undo2, X } from "lucide-react";
import { importPurchase } from "../lib/archiveImport";
import { bringOverPlaylists, useBroughtOver } from "../lib/playlistRecovery";
import { exportTexts, isZip } from "../lib/spotifyFiles";
import { storeLinks } from "../lib/storeLinks";
import { useSettings } from "../stores/settings";
import { TrackList } from "../components/TrackList";
import { Artwork, Btn, IconBtn, SearchClear } from "../components/primitives";
import { fmtTime } from "../lib/format";
import { matchesQuery } from "../lib/libraryTracks";
import {
  applyDecisions,
  entryKey,
  freshPlaylistName,
  importOrder,
  matchEntries,
  mergeImportedPlaylist,
  playlistNamed,
  readExportFiles,
  shoppingListCsv,
  shoppingListText,
  spotifyLink,
  type FilePlaylist,
  type ImportRow,
  type SpotifyEntry,
} from "../lib/spotifyImport";
import { songKey, useCatalog } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { useSpotifyImport } from "../stores/spotifyImport";
import { useUI } from "../stores/ui";
import type { Track } from "../types";
import { T, textLocale } from "../lib/i18n";

type Tab = "have" | "check" | "missing";

const REASON: Record<NonNullable<ImportRow["reason"]>, string> = {
  title: T("The title differs"),
  length: T("The length differs"),
  artist: T("The artist is spelled differently"),
};

const DECIDED: Record<NonNullable<ImportRow["decided"]>, string> = {
  same: T("Same song"),
  different: T("Marked different"),
  picked: T("Chosen by you"),
};

const likedOn = (ms: number | undefined): string =>
  ms ? new Date(ms).toLocaleDateString(textLocale(), { year: "numeric", month: "short", day: "numeric" }) : "";

const describe = (e: SpotifyEntry): string =>
  `${e.artists.join(", ")}${e.album ? ` · ${e.album}` : ""}${e.durationMs ? ` · ${fmtTime(e.durationMs / 1000)}` : ""}`;

function Stat({ label, value, tone, active, onClick }: { label: string; value: number; tone: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`flex-1 min-w-[160px] rounded-2xl p-4 text-left transition-colors ${
        active ? "bg-ink-hi/[0.12] ring-1 ring-inset ring-ink-hi/20" : "bg-ink-hi/[0.05] hover:bg-ink-hi/[0.08]"
      }`}
    >
      <div className={`text-[30px] font-extrabold leading-none tabular-nums ${tone}`}>{value}</div>
      <div className="text-[13px] text-ink-dim mt-2">{label}</div>
    </button>
  );
}

/** How to get the export — shown until a file is loaded. */
function HowToExport({ onPick, error, playlist = false }: { onPick: () => void; error: string | null; playlist?: boolean }) {
  return (
    <div className="space-y-4 max-w-[760px]">
      <div className="rounded-2xl bg-ink-hi/[0.04] p-6 space-y-4">
        <h2 className="text-[17px] font-bold text-ink-hi">1 · {playlist ? T("Export the playlist") : T("Export your Liked Songs")}</h2>
        <div className="text-[14px] text-ink-hi/85 leading-relaxed space-y-3">
          <p>
            <span className="font-semibold text-ink-hi">{T("Exportify")}</span>{" "}{T("(recommended): open")}{" "}
            <button onClick={() => window.open("https://exportify.net", "_blank", "noopener,noreferrer")} className="font-semibold text-ink-hi underline">{T("exportify.net")}</button>
            {playlist ? T(", sign in with Spotify and click Export next to the playlist. The CSV keeps the playlist's order.") : T(", sign in with Spotify and click Export next to “Liked Songs”. The CSV says when you liked each song, so the order comes over exactly.")}
          </p>
          {playlist && <p>{T("Several playlists? Exportify's “Export All” puts every one of them in one ZIP.")}</p>}
          <p>
            <span className="font-semibold text-ink-hi">{T("Spotify's own data download")}</span>{T(": Spotify account → Privacy settings → “Download your data” → Account data. The ZIP arrives within a few days; use the")}{" "}
            {playlist ? (
              <>
                <code className="text-[13px]">{T("Playlist1.json")}</code>{" "}{T("inside, or the whole ZIP as it is. It holds all your playlists; you tick the ones to bring over next.")}</>
            ) : (
              <>
                <code className="text-[13px]">{T("YourLibrary.json")}</code>{" "}{T("inside. It has no like dates, so the file's order is used.")}</>
            )}
          </p>
        </div>
      </div>
      <div className="rounded-2xl bg-ink-hi/[0.04] p-6 space-y-4">
        <h2 className="text-[17px] font-bold text-ink-hi">{playlist ? T("2 · Choose the files") : T("2 · Choose the file")}</h2>
        <Btn variant="white" icon={FileUp} onClick={onPick}>{playlist ? T("Choose export files") : T("Choose export file")}</Btn>
        <p className="text-[13px] text-ink-dim">
          {playlist ? T("Several at once, or a whole ZIP. You can also drop them anywhere on Songsta, or onto a playlist to fill that one.") : T("You can also drop it anywhere on Songsta, Spotify's ZIP as well.")}
        </p>
        {error && <p className="text-[13px] text-red-400">{error}</p>}
      </div>
    </div>
  );
}

/** Pick the library song a Spotify song is, by searching the library. */
function TrackPicker({ entry, onPick, onClose }: { entry: SpotifyEntry; onPick: (t: Track) => void; onClose: () => void }) {
  const tracks = useCatalog((s) => s.tracks);
  const [query, setQuery] = useState(() => `${entry.title.replace(/\s+-\s+.*$/, "").replace(/\s*[([][^)\]]*[)\]]/g, "")} ${entry.artists[0] ?? ""}`.trim());
  const results = useMemo(() => {
    const q = query.trim();
    return q ? tracks.filter((t) => matchesQuery(t, q)).slice(0, 60) : [];
  }, [tracks, query]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-label={T("Choose the song")} className="w-[min(640px,92vw)] max-h-[80vh] flex flex-col rounded-2xl glass-strong-solid shadow-float p-5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{T("Which song in your library is")}</div>
            <div className="text-[17px] font-bold text-ink-hi truncate mt-1">{entry.title}</div>
            <div className="text-[13px] text-ink-dim truncate">{describe(entry)}</div>
          </div>
          <IconBtn icon={X} title={T("Close")} onClick={onClose} className="rounded-full" />
        </div>
        <div className="relative mt-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-hi/50 pointer-events-none" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={T("Search your library")}
            className="w-full h-10 pl-9 pr-9 rounded-full bg-ink-hi/[0.07] text-[14px] text-ink-hi placeholder:text-ink-hi/45 outline-none focus:bg-ink-hi/[0.1]"
          />
          <SearchClear value={query} onClear={() => setQuery("")} />
        </div>
        <div className="mt-3 overflow-y-auto min-h-0 flex-1 space-y-0.5">
          {results.length === 0 ? (
            <p className="text-[13px] text-ink-dim px-2 py-6 text-center">{T("No songs match — try fewer words.")}</p>
          ) : (
            results.map((t) => (
              <button
                key={t.id}
                onClick={() => onPick(t)}
                className="w-full flex items-center gap-3 p-2 rounded-lg text-left hover:bg-ink-hi/[0.07] transition-colors"
              >
                <Artwork src={t.thumb} className="w-10 h-10 rounded-md shrink-0" iconClassName="w-4 h-4" alt="" />
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-ink-hi truncate">{t.title}</div>
                  <div className="text-[12.5px] text-ink-dim truncate">
                    {t.artist}
                    {t.album ? ` · ${t.album}` : ""}
                  </div>
                </div>
                <span className="text-[12px] text-ink-faint tabular-nums">{t.duration ? fmtTime(t.duration) : ""}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

const chip = (on: boolean, onTone: string): string =>
  `h-8 px-3 rounded-full text-[12.5px] font-semibold transition-colors ${
    on ? onTone : "bg-ink-hi/[0.08] text-ink-hi hover:bg-ink-hi/[0.14]"
  }`;

/** A tick box in the app's own look. */
function Tick({ on, mixed = false }: { on: boolean; mixed?: boolean }) {
  return (
    <span
      className={`w-[18px] h-[18px] rounded-[5px] grid place-items-center shrink-0 border-2 transition-colors ${
        on || mixed ? "border-accent bg-accent text-on-primary" : "border-ink-hi/35"
      }`}
    >
      {on ? <Check className="w-3 h-3" strokeWidth={3} /> : mixed ? <span className="w-2 h-0.5 rounded bg-current" /> : null}
    </span>
  );
}

/** One of the playlists ticked: where it goes. */
export interface BringPick {
  index: number;
  /** the playlist of its name it goes into */
  into?: string;
  /** the name a new playlist gets */
  name: string;
}

/**
 * The playlists of several files or a data download: tick the ones to bring
 * over — files picked together start ticked, a data download's many start
 * open — with a search when there are many. One sharing its name with a
 * playlist here goes into it or beside it, as chosen: into it when that one
 * came from Spotify before. With `into` (a drop on a playlist, its own page)
 * one is picked, to go into that one.
 */
function PlaylistChooser({
  lists,
  into,
  onChoose,
  onBringOver,
}: {
  lists: FilePlaylist[];
  into?: string;
  onChoose: (index: number) => void;
  onBringOver: (picks: BringPick[]) => void;
}) {
  const playlists = useLibrary((s) => s.playlists);
  const recovered = useSpotifyImport((s) => s.recovered);
  const fromFiles = new Set(lists.map((l) => l.fileName)).size > 1;
  const [query, setQuery] = useState("");
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set(fromFiles ? lists.map((_, i) => i) : []));
  const [modes, setModes] = useState<Record<number, "into" | "new">>({});
  const q = query.trim().toLowerCase();
  const shown = lists.map((l, i) => ({ l, i })).filter(({ l }) => !q || l.name.toLowerCase().includes(q));
  const namesake = (l: FilePlaylist) => playlistNamed(l.name, playlists);
  const modeOf = (i: number, l: FilePlaylist): "into" | "new" => modes[i] ?? (recovered[namesake(l)?.id ?? ""] ? "into" : "new");
  const toggle = (i: number): void =>
    setTicked((cur) => {
      const next = new Set(cur);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  const count = ticked.size;
  const allOn = count === lists.length;
  const bring = (): void => {
    const taken = playlists.map((p) => p.name);
    onBringOver(
      [...ticked]
        .sort((a, b) => a - b)
        .map((i): BringPick => {
          const l = lists[i];
          const same = namesake(l);
          if (same && modeOf(i, l) === "into") return { index: i, into: same.id, name: same.name };
          const name = freshPlaylistName(l.name, taken);
          taken.push(name);
          return { index: i, name };
        })
    );
  };
  const bringButton = (
    <Btn variant="white" icon={ListPlus} onClick={bring} disabled={!count}>
      {count === 0 ? T("Bring over playlists") : count === 1 ? T("Bring over 1 playlist") : T("Bring over {count} playlists", { count })}
    </Btn>
  );
  return (
    <div className="space-y-3 max-w-[820px]">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[17px] font-bold text-ink-hi mr-auto">{into ? T("Which playlist?") : T("Which playlists?")}</h2>
        {lists.length > 8 && (
          <div className="relative w-64 max-w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-hi/50 pointer-events-none" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={T("Search {count} playlists", { count: lists.length })}
              className="w-full h-9 pl-9 pr-9 rounded-full bg-ink-hi/[0.07] text-[13.5px] text-ink-hi placeholder:text-ink-hi/45 outline-none focus:bg-ink-hi/[0.1]"
            />
            <SearchClear value={query} onClear={() => setQuery("")} />
          </div>
        )}
      </div>
      {!into && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-ink-hi/[0.04] p-3">
          <button
            role="checkbox"
            aria-checked={allOn ? true : count ? "mixed" : false}
            onClick={() => setTicked(allOn ? new Set() : new Set(lists.map((_, i) => i)))}
            className="h-9 px-2 flex items-center gap-2.5 rounded-lg text-[13.5px] font-semibold text-ink-hi hover:bg-ink-hi/[0.06] transition-colors"
          >
            <Tick on={allOn} mixed={!allOn && count > 0} />
            {T("All ({count})", { count: lists.length })}
          </button>
          {bringButton}
          <p className="text-[12.5px] text-ink-dim flex-1 min-w-[220px]">{T("Each becomes a playlist with the songs you have, in Spotify's order. The rest join by themselves once you get them.")}</p>
        </div>
      )}
      <div className="space-y-0.5">
        {shown.map(({ l, i }) => {
          const meta = (
            <>
              <span className="w-10 h-10 rounded-md bg-ink-hi/[0.06] grid place-items-center shrink-0">
                <ListMusic className="w-4 h-4 text-ink-hi/55" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-ink-hi truncate">{l.name}</span>
                <span className="block text-[12.5px] text-ink-dim truncate">
                  {l.entries.length} {l.entries.length === 1 ? T("song") : T("songs")}
                  {fromFiles ? ` · ${l.fileName}` : ""}
                </span>
              </span>
            </>
          );
          if (into) {
            return (
              <button key={i} onClick={() => onChoose(i)} className="w-full flex items-center gap-3 p-2 rounded-lg text-left hover:bg-ink-hi/[0.07] transition-colors">
                {meta}
              </button>
            );
          }
          const on = ticked.has(i);
          const same = on ? namesake(l) : undefined;
          const mode = same ? modeOf(i, l) : "new";
          return (
            <div key={i} className="flex flex-wrap items-center gap-x-3 rounded-lg hover:bg-ink-hi/[0.05] transition-colors">
              <button role="checkbox" aria-checked={on} onClick={() => toggle(i)} className="flex-1 min-w-[220px] flex items-center gap-3 p-2 text-left">
                <Tick on={on} />
                {meta}
              </button>
              {same && (
                <div role="radiogroup" aria-label={T("“{name}” is here already", { name: same.name })} className="ml-auto flex items-center gap-1.5 px-2 pb-2 pt-0.5">
                  <span className="text-[12px] text-ink-faint mr-1">{T("Already here:")}</span>
                  <button role="radio" aria-checked={mode === "into"} onClick={() => setModes((m) => ({ ...m, [i]: "into" }))} className={chip(mode === "into", "bg-accent/25 text-ink-hi")}>
                    {T("Add to it")}
                  </button>
                  <button role="radio" aria-checked={mode === "new"} onClick={() => setModes((m) => ({ ...m, [i]: "new" }))} className={chip(mode === "new", "bg-accent/25 text-ink-hi")}>
                    {T("New playlist")}
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {!shown.length && <p className="text-[13px] text-ink-dim px-2 py-4">{T("No playlist by that name.")}</p>}
      </div>
      {!into && shown.length > 12 && <div className="pt-1">{bringButton}</div>}
    </div>
  );
}

/** The playlists brought over together: how far each got, and one shopping list for all of them. */
function BatchOverview({ ids, onMore, onDone }: { ids: string[]; onMore: () => void; onDone: () => void }) {
  const { lists, missing } = useBroughtOver(ids);
  const navigate = useUI((s) => s.navigate);
  const toast = useUI((s) => s.toast);
  const entries = useMemo(() => missing.map((m) => m.entry), [missing]);
  const wantedBy = useMemo(() => new Map(missing.map((m) => [entryKey(m.entry), m.lists])), [missing]);
  const save = async (): Promise<void> => {
    try {
      const saved = await window.bytune?.saveTextFile("Spotify playlists — songs to buy.csv", shoppingListCsv(entries, (e) => wantedBy.get(entryKey(e)) ?? []));
      if (saved) toast(T("Saved the list of {count} songs", { count: entries.length }), "success");
    } catch {
      toast(T("Couldn't save the list"), "error");
    }
  };
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(shoppingListText(entries));
      toast(T("Copied {count} {value}", { count: entries.length, value: entries.length === 1 ? T("song") : T("songs") }));
    } catch {
      toast(T("Couldn't copy the list"), "error");
    }
  };
  return (
    <div className="space-y-4 max-w-[920px]">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[17px] font-bold text-ink-hi mr-auto">
          {lists.length === 1 ? T("1 playlist brought over") : T("{count} playlists brought over", { count: lists.length })}
        </h2>
        <Btn variant="glass" size="sm" icon={FileUp} onClick={onMore}>{T("Bring over more")}</Btn>
        <Btn variant="glass" size="sm" icon={Check} onClick={onDone}>{T("Done")}</Btn>
      </div>
      <p className="text-[13px] text-ink-dim">{T("Each has the songs you have, in Spotify's order. Songs you get later join them by themselves, in their place.")}</p>
      <div className="space-y-0.5">
        {lists.map((l) => (
          <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-2 rounded-lg hover:bg-ink-hi/[0.05] transition-colors">
            <button onClick={() => navigate({ name: "playlist", param: l.id })} className="flex-1 min-w-[200px] flex items-center gap-3 text-left">
              <Artwork src={l.thumb} className="w-10 h-10 rounded-md shrink-0" iconClassName="w-4 h-4" alt="" />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-ink-hi truncate">{l.name}</span>
                <span className="block text-[12.5px] text-ink-dim truncate">
                  {l.songs} {l.songs === 1 ? T("song") : T("songs")}
                  {l.check > 0 && <span className="text-amber-300/90">{` · ${T("{count} to check", { count: l.check })}`}</span>}
                  {l.missing > 0 && ` · ${T("{count} missing", { count: l.missing })}`}
                </span>
              </span>
            </button>
            {l.check > 0 && (
              <Btn variant="glass" size="sm" className="ml-auto" onClick={() => navigate({ name: "spotify", param: `playlist:${l.id}` })}>
                {T("Check")}
              </Btn>
            )}
          </div>
        ))}
        {!lists.length && <p className="text-[13px] text-ink-dim px-2 py-4">{T("These playlists are gone.")}</p>}
      </div>
      {entries.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-ink-hi/[0.04] p-4">
          <p className="flex items-start gap-3 text-[13px] text-ink-dim flex-1 min-w-[200px]">
            <ShoppingBag className="w-4 h-4 text-ink-hi/70 shrink-0 mt-0.5" />
            <span>{T("Missing from these playlists: {count} {value}. The list has each once, with the playlists that want it.", { count: entries.length, value: entries.length === 1 ? T("song") : T("songs") })}</span>
          </p>
          <Btn variant="white" size="sm" icon={FileDown} onClick={() => void save()}>{T("Save as list…")}</Btn>
          <Btn variant="glass" size="sm" icon={Copy} onClick={() => void copy()}>{T("Copy")}</Btn>
        </div>
      )}
    </div>
  );
}

/** Files are being dragged over the window: the page shows where they'd go. */
function useFileDrag(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let depth = 0;
    const files = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent): void => {
      if (!files(e)) return;
      depth++;
      setOn(true);
    };
    const leave = (e: DragEvent): void => {
      if (!files(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOn(false);
    };
    const end = (): void => {
      depth = 0;
      setOn(false);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", end);
    window.addEventListener("dragend", end);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", end);
      window.removeEventListener("dragend", end);
    };
  }, []);
  return on;
}

const NO_ENTRIES: SpotifyEntry[] = [];
const NO_TRACKS: Track[] = [];

/** A playlist named as ByTune names a new one — taken over by the Spotify playlist's name. */
const DEFAULT_NAME = /^(my playlist #\d+|new playlist)$/i;

export function SpotifyImportView({ param }: { param?: string }) {
  const imp = useSpotifyImport();
  const { verdicts, picks, likedIds, setVerdict, setVerdicts, pick, noteLiked } = imp;
  // "playlist" recovers a Spotify playlist into a new one; "playlist:<id>" into that one.
  const playlistMode = !!param?.startsWith("playlist");
  const into = param?.startsWith("playlist:") ? param.slice("playlist:".length) : undefined;
  const recovering = playlistMode && imp.playlist && (!into || imp.playlist.playlistId === into) ? imp.playlist : null;
  const choices = playlistMode && imp.playlistChoices && imp.playlistChoices.into === into ? imp.playlistChoices : null;
  const fileName = playlistMode ? (recovering?.fileName ?? null) : imp.fileName;
  const entries = playlistMode ? (recovering?.entries ?? NO_ENTRIES) : imp.entries;
  const dated = playlistMode ? false : imp.dated;
  const error = playlistMode ? imp.playlistError : imp.error;
  const load = (file: File): Promise<void> => (playlistMode ? imp.loadPlaylist(file, into) : imp.load(file));
  const reset = playlistMode
    ? (): void => {
        const id = imp.playlist?.playlistId;
        imp.resetPlaylist();
        if (id) imp.forgetRecovered(id);
      }
    : imp.reset;
  // Coming from a recovered playlist's page: what it remembers.
  useEffect(() => {
    if (into && imp.recovered[into] && imp.playlist?.playlistId !== into) imp.openRecovered(into);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [into]);
  const playlists = useLibrary((s) => s.playlists);
  const target = playlistMode ? (playlists.find((p) => p.id === (recovering?.playlistId ?? into)) ?? null) : null;
  const tracks = useCatalog((s) => s.tracks);
  const byId = useCatalog((s) => s.byId);
  const versions = useCatalog((s) => s.versions);
  const liked = useLibrary((s) => s.liked);
  const showStores = useSettings((s) => s.storeLinks);
  const setStoreLinks = useSettings((s) => s.setStoreLinks);
  const navigate = useUI((s) => s.navigate);
  const toast = useUI((s) => s.toast);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<Tab>("have");
  const [picking, setPicking] = useState<SpotifyEntry | null>(null);
  const [showDecided, setShowDecided] = useState(false);

  const matched = useMemo(() => matchEntries(entries, tracks), [entries, tracks]);
  const rows = useMemo(() => {
    // A hand-picked id may be a copy the catalogue merged into another song: play the merged song.
    const findSong = (id: string): Track | undefined => {
      const group = versions.get(id);
      const primary = group?.[0]?.id ?? id;
      return tracks.find((t) => t.id === primary) ?? byId.get(id);
    };
    return applyDecisions(matched, { verdicts, picks }, findSong);
  }, [matched, verdicts, picks, tracks, byId, versions]);

  const have = rows.filter((r) => r.kind === "match");
  const check = rows.filter((r) => r.kind === "check");
  const missing = rows.filter((r) => r.kind === "missing");
  const decided = rows.filter((r) => r.decided);
  // One per song: two Spotify entries can lead to the same song here (a remaster and the original, a pick).
  const songs = new Set<string>();
  const toLike = have.map((r) => r.track!).filter((t) => !songs.has(songKey(t.id)) && !!songs.add(songKey(t.id)));
  // What the button lays out: the matches, and liked songs still to check in their Spotify place.
  // The songs the target already holds: Liked Songs, or the playlist being recovered into.
  const held = playlistMode ? (target?.tracks ?? NO_TRACKS) : liked;
  const likedSongs = useMemo(() => new Set(held.map((t) => songKey(t.id))), [held, versions]);
  const order = importOrder(rows, likedSongs, songKey);
  const missingEntries = missing.map((r) => r.entry);

  const pickFile = (): void => fileInput.current?.click();
  const dragging = useFileDrag();
  // After several came over: their overview, also when one of them is open from it.
  const overview = playlistMode && !into && imp.batch.length > 0 && (!imp.playlist || imp.batch.includes(imp.playlist.playlistId ?? ""));
  // Several playlists on the page — to tick, or brought over: the title says so.
  const several = playlistMode && !into && ((!!choices && choices.lists.length > 1 && !entries.length) || (overview && !choices));

  /** Files from the picker: one CSV or JSON as before; several, or a ZIP, read together (lib/spotifyFiles.ts). */
  const pickFiles = async (files: File[]): Promise<void> => {
    setTab("have");
    if (files.length === 1 && !isZip(files[0].name)) {
      void load(files[0]);
      return;
    }
    const texts = await exportTexts(files);
    if (!texts.length) {
      toast(T("No Spotify export in that ZIP"), "error");
      return;
    }
    if (playlistMode) {
      imp.loadPlaylistFiles(texts, into);
      return;
    }
    const { liked: likedFile } = readExportFiles(texts, true);
    if (likedFile) imp.loadText(likedFile.text, likedFile.name);
    else toast(T("No Liked Songs in that ZIP: use YourLibrary.json or Exportify's liked_songs.csv"), "error");
  };

  /** The ticked playlists come over, each into its own (or the one of its name); the overview shows how far each got. */
  const bringOver = (chosen: BringPick[]): void => {
    if (!choices) return;
    const { ids, added } = bringOverPlaylists(chosen.map((p) => ({ list: choices.lists[p.index], into: p.into, name: p.name })));
    imp.resetPlaylist();
    imp.setBatch(ids);
    const value = added === 1 ? T("song") : T("songs");
    const name = useLibrary.getState().getPlaylist(ids[0] ?? "")?.name ?? "";
    toast(ids.length === 1 ? T("Brought over “{name}” with {added} {value}", { name, added, value }) : T("Brought over {count} playlists with {added} {value}", { count: ids.length, added, value }), "success");
  };

  const doneOverview = (): void => {
    const open = imp.playlist?.playlistId;
    if (open && imp.batch.includes(open)) imp.resetPlaylist();
    imp.setBatch([]);
  };
  const undo = (row: ImportRow): void => {
    const key = entryKey(row.entry);
    setVerdict(key, null);
    pick(key, null);
  };

  const addToLiked = (): void => {
    const added = useLibrary.getState().importLikes(order, likedIds);
    noteLiked(order.map((t) => t.id));
    toast(
      added > 0 ? T("Added {added} {value} to Liked Songs, in Spotify's order", { added, value: added === 1 ? T("song") : T("songs") }) : T("Your Liked Songs now follow Spotify's order"),
      "success"
    );
  };

  /** The songs found go into the playlist, in Spotify's order; songs added to it here stay, after them. */
  const addToPlaylist = (): void => {
    if (!recovering) return;
    const lib = useLibrary.getState();
    let playlist = target;
    if (!playlist) {
      playlist = lib.createPlaylist(recovering.name);
      imp.notePlaylist(playlist.id);
    } else if (!playlist.tracks.length && DEFAULT_NAME.test(playlist.name.trim())) {
      lib.renamePlaylist(playlist.id, recovering.name);
    }
    const before = new Set(playlist.tracks.map((t) => songKey(t.id)));
    lib.setPlaylistTracks(playlist.id, mergeImportedPlaylist(playlist.tracks, order, songKey));
    // From here on it finishes itself (lib/playlistRecovery.ts).
    imp.rememberRecovered(playlist.id, {
      name: recovering.name,
      fileName: recovering.fileName,
      entries: recovering.entries,
      added: rows.filter((r) => r.kind === "match").map((r) => entryKey(r.entry)),
    });
    const added = order.filter((t) => !before.has(songKey(t.id))).length;
    const name = lib.getPlaylist(playlist.id)?.name ?? recovering.name;
    toast(
      added > 0 ? T("Added {added} {value} to “{name}”, in Spotify's order", { added, value: added === 1 ? T("song") : T("songs"), name }) : T("“{name}” now follows Spotify's order", { name }),
      "success"
    );
  };

  const saveList = async (): Promise<void> => {
    try {
      const listName = playlistMode && recovering ? `${recovering.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Spotify playlist"} — songs to buy.csv` : "Spotify songs to buy.csv";
      const saved = await window.bytune?.saveTextFile(listName, shoppingListCsv(missingEntries));
      if (saved) toast(T("Saved the list of {count} songs", { count: missingEntries.length }), "success");
    } catch {
      toast(T("Couldn't save the list"), "error");
    }
  };

  const copyList = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(shoppingListText(missingEntries));
      toast(T("Copied {count} {value}", { count: missingEntries.length, value: missingEntries.length === 1 ? T("song") : T("songs") }));
    } catch {
      toast(T("Couldn't copy the list"), "error");
    }
  };

  return (
    <div className="relative space-y-6 pb-14">
      <input
        ref={fileInput}
        type="file"
        accept=".csv,.json,.zip,text/csv,application/json,application/zip"
        multiple={playlistMode}
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) void pickFiles(files);
        }}
      />
      {dragging && (
        <div className="pointer-events-none absolute -inset-4 z-30 rounded-3xl border-2 border-dashed border-accent/70 bg-black/55 grid justify-center items-start pt-40">
          <span className="rounded-full glass-strong-solid shadow-float px-4 py-2 text-[13.5px] font-semibold text-ink-hi">
            {playlistMode ? T("Drop the exports to bring them over") : T("Drop the export to bring it over")}
          </span>
        </div>
      )}
      {picking && (
        <TrackPicker
          entry={picking}
          onClose={() => setPicking(null)}
          onPick={(t) => {
            pick(entryKey(picking), t.id);
            setPicking(null);
            toast(T("“{title}” is “{title2}” in your library", { title: picking.title, title2: t.title }), "success");
          }}
        />
      )}
      <header className="pt-2">
        <h1 className="font-display text-[34px] font-extrabold tracking-[-0.03em] text-ink-hi">
          {several ? T("Bring Spotify playlists over") : playlistMode ? T("Recover a Spotify playlist") : T("Import from Spotify")}
        </h1>
        <p className="text-[14px] text-ink-dim mt-2 max-w-[760px]">
          {several ? T("Several at once: each playlist gets the songs you already have, and one list keeps the ones still to buy for all of them.") : playlistMode ? T("Bring a Spotify playlist over: see which of its songs you already have, put them in {value} in Spotify's order, and keep a list of the ones you still want to buy. Songs you get later join the playlist by themselves.", { value: target ? T("“{text}”", { text: target.name }) : T("a playlist") }) : T("Bring your Spotify Liked Songs over: see which songs you already have, add them to your Liked Songs in Spotify's order, and keep a list of the ones you still want to buy. The import stays here until you start over, so you can come back after buying songs and add again.")}
        </p>
      </header>

      {choices && !entries.length ? (
        <>
          {choices.liked && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-ink-hi/[0.04] p-4 max-w-[820px]">
              <p className="flex items-center gap-3 text-[13px] text-ink-dim flex-1 min-w-[200px]">
                <Heart className="w-4 h-4 text-ink-hi/70 shrink-0" />
                {T("Your Liked Songs came along as well.")}
              </p>
              <Btn
                variant="glass"
                size="sm"
                onClick={() => {
                  imp.takeLiked();
                  navigate({ name: "spotify" });
                }}
              >
                {T("Bring them over")}
              </Btn>
            </div>
          )}
          <PlaylistChooser
            key={choices.lists.map((l) => `${l.fileName}:${l.name}:${l.entries.length}`).join("|")}
            lists={choices.lists}
            into={choices.into}
            onChoose={(i) => imp.choosePlaylist(i)}
            onBringOver={bringOver}
          />
          {!!choices.skipped?.length && (
            <p className="text-[12.5px] text-ink-faint max-w-[820px]">
              {T("Passed over, no playlist songs in them: {names}", { names: choices.skipped.slice(0, 4).join(", ") + (choices.skipped.length > 4 ? " …" : "") })}
            </p>
          )}
          <Btn variant="glass" size="sm" icon={FileUp} onClick={pickFile}>{T("Choose another file")}</Btn>
        </>
      ) : overview ? (
        <BatchOverview ids={imp.batch} onMore={pickFile} onDone={doneOverview} />
      ) : !entries.length ? (
        <HowToExport onPick={pickFile} error={error} playlist={playlistMode} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 text-[13px] text-ink-dim">
            <span className="text-ink-hi font-semibold">{playlistMode && recovering ? recovering.name : fileName}</span>
            <span>
              · {entries.length} {entries.length === 1 ? T("song") : T("songs")} ·{" "}
              {playlistMode ? T("in the playlist's order") : dated ? T("in the order you liked them") : T("in the file's order (no like dates)")}
            </span>
            <div className="ml-auto flex flex-wrap gap-2">
              {playlistMode && target && imp.batch.includes(target.id) && (
                <Btn variant="glass" size="sm" icon={ArrowLeft} onClick={() => navigate({ name: "spotify", param: "playlist" })}>
                  {T("Back to the overview")}
                </Btn>
              )}
              <Btn variant="glass" size="sm" icon={FileUp} onClick={pickFile}>{T("Choose another file")}</Btn>
              <Btn variant="glass" size="sm" icon={RotateCcw} onClick={reset} title={T("Forget the file — your decisions stay for the next export")}>{T("Start over")}</Btn>
            </div>
          </div>
          {error && <p className="text-[13px] text-red-400">{error}</p>}

          <div className="flex flex-wrap gap-3">
            <Stat label={T("In your library")} value={have.length} tone="text-emerald-400" active={tab === "have"} onClick={() => setTab("have")} />
            <Stat label={T("To check")} value={check.length} tone="text-amber-300" active={tab === "check"} onClick={() => setTab("check")} />
            <Stat label={T("Missing — to buy")} value={missing.length} tone="text-ink-hi" active={tab === "missing"} onClick={() => setTab("missing")} />
          </div>

          {playlistMode && recovering ? (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-ink-hi/[0.04] p-4">
              <Btn variant="white" icon={ListPlus} onClick={addToPlaylist} disabled={!toLike.length}>
                {target ? T("Add {count} to “{name}”", { count: toLike.length, name: target.name }) : T("Make “{name}” with {count} {value}", { name: recovering.name, count: toLike.length, value: toLike.length === 1 ? T("song") : T("songs") })}
              </Btn>
              <p className="text-[13px] text-ink-dim flex-1 min-w-[240px]">{T("In the playlist's order. Songs you get later join it by themselves, in their place. Songs you added to it in Songsta stay, after them{value}.", { value: check.length ? T("; the {count} still to check aren't added until you decide", { count: check.length }) : "" })}</p>
              {target && (
                <Btn variant="glass" size="sm" onClick={() => navigate({ name: "playlist", param: target.id })}>{T("Open playlist")}</Btn>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-ink-hi/[0.04] p-4">
              <Btn variant="white" icon={Heart} onClick={addToLiked} disabled={!toLike.length}>{T("Add {count} to Liked Songs", { count: toLike.length })}</Btn>
              <p className="text-[13px] text-ink-dim flex-1 min-w-[240px]">{T("In Spotify's order, newest first — adding again later puts newly found songs in their place. Songs you liked only in Songsta stay on top{value}.", { value: check.length ? T("; the {count} still to check aren't added until you decide", { count: check.length }) : "" })}</p>
              <Btn variant="glass" size="sm" onClick={() => navigate({ name: "library", param: "liked" })}>{T("Open Liked Songs")}</Btn>
            </div>
          )}

          {tab === "have" && (
            <TrackList
              tracks={toLike}
              showAlbum
              emptyTitle={T("None of these songs are in your library yet")}
              emptyLabel={T("Add music folders or connect your server — songs you add show up here by themselves.")}
            />
          )}

          {tab === "check" && (
            <section className="space-y-3">
              {check.length === 0 ? (
                <p className="text-[14px] text-ink-dim">{T("Nothing left to check.")}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] text-ink-dim mr-auto">{T("These look like songs you have, but something differs. Same song → {value}; different → the shopping list; or choose the right song yourself.", { value: playlistMode ? T("the playlist") : T("Liked Songs") })}</p>
                    <Btn variant="glass" size="sm" icon={Check} onClick={() => setVerdicts(check.map((r) => entryKey(r.entry)), "same")}>{T("All the same")}</Btn>
                    <Btn variant="glass" size="sm" icon={X} onClick={() => setVerdicts(check.map((r) => entryKey(r.entry)), "different")}>{T("All different")}</Btn>
                  </div>
                  {check.map((row) => {
                    const key = entryKey(row.entry);
                    const t = row.track!;
                    return (
                      <div key={key} className="flex flex-wrap items-center gap-4 rounded-xl p-3 bg-ink-hi/[0.05]">
                        <div className="flex-1 min-w-[280px] grid grid-cols-2 gap-4">
                          <div className="min-w-0">
                            <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{T("Spotify")}</div>
                            <div className="text-[14px] font-semibold text-ink-hi truncate">{row.entry.title}</div>
                            <div className="text-[12.5px] text-ink-dim truncate">{describe(row.entry)}</div>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{T("Your library")}</div>
                            <div className="text-[14px] font-semibold text-ink-hi truncate">{t.title}</div>
                            <div className="text-[12.5px] text-ink-dim truncate">
                              {t.artist}
                              {t.album ? ` · ${t.album}` : ""}
                              {t.duration ? ` · ${fmtTime(t.duration)}` : ""}
                            </div>
                          </div>
                        </div>
                        <div className="w-44 text-[12px] text-amber-300/90">{row.reason ? REASON[row.reason] : ""}</div>
                        <div className="flex gap-1.5">
                          <button onClick={() => setVerdict(key, "same")} className={chip(false, "")}>{T("Same song")}</button>
                          <button onClick={() => setVerdict(key, "different")} className={chip(false, "")}>{T("Different")}</button>
                          <button onClick={() => setPicking(row.entry)} className={chip(false, "")}>{T("Choose…")}</button>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}

              {decided.length > 0 && (
                <div className="pt-2">
                  <button
                    onClick={() => setShowDecided((v) => !v)}
                    className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-dim hover:text-ink-hi transition-colors"
                  >
                    {showDecided ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}{T("Your decisions ({count})", { count: decided.length })}</button>
                  {showDecided && (
                    <div className="mt-2 space-y-0.5">
                      {decided.map((row) => (
                        <div key={entryKey(row.entry)} className="flex items-center gap-3 h-[52px] px-3 rounded-lg hover:bg-ink-hi/[0.05]">
                          <div className="flex-1 min-w-0">
                            <div className="text-[14px] font-semibold text-ink-hi truncate">{row.entry.title}</div>
                            <div className="text-[12.5px] text-ink-dim truncate">
                              {row.decided === "different" || !row.track
                                ? describe(row.entry)
                                : `→ ${row.track.title} · ${row.track.artist}${row.track.album ? ` · ${row.track.album}` : ""}`}
                            </div>
                          </div>
                          <span className={`text-[12px] font-semibold ${row.decided === "different" ? "text-ink-dim" : "text-emerald-400"}`}>
                            {DECIDED[row.decided!]}
                          </span>
                          <Btn variant="ghost" size="sm" icon={Undo2} onClick={() => undo(row)}>{T("Undo")}</Btn>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {tab === "missing" && (
            <section className="space-y-3">
              {missing.length === 0 ? (
                <p className="text-[14px] text-ink-dim">{T("You have every one of these songs.")}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] text-ink-dim mr-auto">{T("Songs not in your library{value}. The list saves as a spreadsheet that opens in Excel. Have one under another name? Use “I have it…”. Bought one? Drop the store's ZIP anywhere on Songsta.", { value: dated ? T(", newest like first") : playlistMode ? T(", in the playlist's order") : "" })}</p>
                    <Btn variant="white" size="sm" icon={FileDown} onClick={() => void saveList()}>{T("Save as list…")}</Btn>
                    <Btn variant="glass" size="sm" icon={Copy} onClick={() => void copyList()}>{T("Copy")}</Btn>
                    <Btn variant="glass" size="sm" icon={PackageOpen} onClick={() => void importPurchase()}>{T("Import ZIP…")}</Btn>
                    <button
                      onClick={() => setStoreLinks(!showStores)}
                      role="switch"
                      aria-checked={showStores}
                      title={T("Search links to Qobuz, Bandcamp, 7digital and Amazon")}
                      className={`h-8 px-3 rounded-full text-[12.5px] font-semibold transition-colors ${
                        showStores ? "bg-accent/20 text-ink-hi" : "bg-ink-hi/[0.06] text-ink-dim hover:text-ink-hi"
                      }`}
                    >{showStores ? T("Shop links on") : T("Shop links off")}
                    </button>
                  </div>
                  <div className="by-width">
                    <div className="flex items-center gap-3 px-3 pb-2.5 mb-1 border-b border-ink-hi/[0.06] text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ink-ghost">
                      <div className="w-8 shrink-0">#</div>
                      <div className="flex-1 min-w-0">{T("Title")}</div>
                      <div className="w-56 from-860">{T("Album")}</div>
                      <div className="w-28 from-560">{playlistMode ? T("Added") : T("Liked")}</div>
                      <div className={`from-560 ${showStores ? "w-[210px]" : "w-[150px]"}`} />
                    </div>
                    {missing.map((row, n) => {
                      const link = spotifyLink(row.entry.uri);
                      return (
                        <div key={entryKey(row.entry)} className="group flex flex-wrap items-center gap-x-3 gap-y-1 min-h-[52px] py-1 px-3 rounded-lg hover:bg-ink-hi/[0.05]">
                          <div className="w-8 shrink-0 text-[13px] text-ink-faint tabular-nums">{n + 1}</div>
                          {/* Its buttons go under it before they leave the title no room. */}
                          <div className="flex-[1_1_140px] min-w-0">
                            <div className="text-[14.5px] font-semibold text-ink-hi truncate">{row.entry.title}</div>
                            <div className="text-[13px] text-ink-dim truncate">
                              {row.entry.artists.join(", ")}
                              {row.decided === "different" && <span className="text-ink-faint">{" "}{T("· marked different")}</span>}
                            </div>
                          </div>
                          <div className="w-56 from-860 text-[12.5px] text-ink-faint truncate">{row.entry.album}</div>
                          <div className="w-28 from-560 text-[12.5px] text-ink-faint tabular-nums">{likedOn(row.entry.addedAt)}</div>
                          <div className={`${showStores ? "w-[210px]" : "w-[150px]"} ml-auto flex items-center justify-end gap-1`}>
                            {showStores && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const ui = useUI.getState();
                                  if (ui.contextMenu) {
                                    ui.closeContextMenu();
                                    return;
                                  }
                                  ui.openContextMenu(
                                    rect.right,
                                    rect.bottom + 6,
                                    storeLinks(row.entry, navigator.language).map((l) => ({
                                      label: T("Search on {store}", { store: l.store }),
                                      icon: ExternalLink,
                                      action: () => window.open(l.url, "_blank", "noopener,noreferrer"),
                                    })),
                                    { alignRight: true }
                                  );
                                }}
                                onPointerDown={(e) => e.stopPropagation()}
                                aria-label={T("Where to buy {title}", { title: row.entry.title })}
                                className="h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[12px] font-semibold text-ink-hi bg-accent/15 hover:bg-accent/25 transition-colors"
                              >
                                <ShoppingBag className="w-3.5 h-3.5" />{T("Buy")}</button>
                            )}
                            {row.decided === "different" ? (
                              <Btn variant="ghost" size="sm" icon={Undo2} onClick={() => undo(row)}>{T("Undo")}</Btn>
                            ) : (
                              <button
                                onClick={() => setPicking(row.entry)}
                                className="h-7 px-2.5 rounded-full text-[12px] font-semibold text-ink-hi bg-ink-hi/[0.08] hover:bg-ink-hi/[0.14] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                              >{T("I have it…")}</button>
                            )}
                            {link && (
                              <button
                                onClick={() => window.open(link, "_blank", "noopener,noreferrer")}
                                title={T("Open in Spotify")}
                                aria-label={T("Open {title} in Spotify", { title: row.entry.title })}
                                className="p-1.5 rounded-md text-ink-faint hover:text-ink-hi hover:bg-ink-hi/[0.07] transition-colors"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
