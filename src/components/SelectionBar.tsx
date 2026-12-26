/**
 * Several songs picked in a list (components/TrackList.tsx: Ctrl or Shift with a click, or "Select several"
 * in a song's menu): a bar at the page's foot says how many and does one thing with all of them. The same
 * things stand in the right-click menu of a picked row.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownCircle, CheckCheck, Heart, HeartOff, ListMusic, ListStart, Play, Trash2, X } from "lucide-react";
import { trackAvailable } from "../stores/availability";
import { versionsOf } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { useSettings } from "../stores/settings";
import { useUI, type MenuItem } from "../stores/ui";
import type { Track } from "../types";
import { scrollBoxOf } from "../lib/bringIntoView";
import { addToPlaylistItem, likeSongs, queueSongs } from "../lib/collectionMenu";
import { countText } from "../lib/counts";
import { downloadForOffline, SERVER_SONG } from "../lib/downloads";
import { T } from "../lib/i18n";
import { unlikeSongs } from "../lib/undo";

/** The room under the bar at the page's foot (its bottom-4). */
const FOOT_PX = 16;

/** What a list can do with several of its songs besides what every list can: a playlist lets them go. */
export interface ListRemoval {
  label: string;
  run: (tracks: Track[]) => void;
}

/** Copies on a server that have no file here yet: what a download would fetch. */
const toFetch = (tracks: Track[]): Track[] =>
  tracks.filter((t) => {
    const copies = versionsOf(t);
    return copies.some((v) => SERVER_SONG.test(v.id)) && !copies.some((v) => v.localPath);
  });

/** The picked songs' menu. `done` ends the picking, after what leaves nothing more to do with them. */
export function selectionMenu(tracks: Track[], removal: ListRemoval | undefined, done: () => void): MenuItem[] {
  const playable = tracks.filter((t) => trackAvailable(t));
  const { isLiked } = useLibrary.getState();
  const allLiked = tracks.every((t) => isLiked(t.id));
  const fetchable = toFetch(tracks);
  const then = (run: () => void) => (): void => {
    run();
    done();
  };
  return [
    { label: T("{songs} selected", { songs: countText(tracks.length, "song") }), header: true },
    { label: T("Play"), icon: Play, disabled: !playable.length, action: then(() => usePlayer.getState().playAll(playable)) },
    { label: T("Add to queue"), icon: ListStart, disabled: !playable.length, action: then(() => queueSongs(playable)) },
    addToPlaylistItem(tracks, undefined, done),
    allLiked
      ? { label: T("Remove from Liked Songs"), icon: HeartOff, action: then(() => unlikeSongs(tracks)) }
      : { label: T("Add to Liked Songs"), icon: Heart, action: then(() => likeSongs(tracks)) },
    ...(fetchable.length ? [{ label: T("Download for offline"), icon: ArrowDownCircle, action: then(() => downloadForOffline(fetchable)) }] : []),
    ...(removal ? [{ label: removal.label, icon: Trash2, danger: true, separatorBefore: true, action: then(() => removal.run(tracks)) }] : []),
  ];
}

export function SelectionBar({
  tracks,
  all,
  removal,
  onAll,
  onClose,
}: {
  /** the picked songs, in the list's order */
  tracks: Track[];
  /** everything the list shows is picked */
  all: boolean;
  removal?: ListRemoval;
  onAll: () => void;
  onClose: () => void;
}) {
  const allLiked = useLibrary((s) => tracks.length > 0 && tracks.every((t) => s.isLiked(t.id)));
  const noted = useUI((s) => s.toasts.length > 0);
  const none = tracks.length === 0;
  const canPlay = tracks.some((t) => trackAvailable(t));
  const fetchable = toFetch(tracks).length > 0;
  // As wide as the page lets it be: the words go first, the signs stay.
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const wide = room >= 860;
  useLayoutEffect(() => {
    const el = box.current?.parentElement;
    if (!el) return;
    setRoom(el.clientWidth);
    const seen = new ResizeObserver(() => setRoom(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  // It can't stand above its list: one that begins at the window's foot comes up a little, or half of the bar is cut off.
  const inSight = useRef(false);
  useEffect(() => {
    const bar = box.current;
    const page = bar && scrollBoxOf(bar);
    if (!page || !room || inSight.current) return;
    inSight.current = true;
    const hidden = bar.getBoundingClientRect().bottom + FOOT_PX - page.getBoundingClientRect().bottom;
    if (hidden > 0) page.scrollBy({ top: hidden, behavior: useSettings.getState().reduceAnimation ? "auto" : "smooth" });
  }, [room]);

  /** The entry of the menu for the picked songs with this name, run from the bar. */
  const run = (label: string): void => selectionMenu(tracks, removal, onClose).find((i) => i.label === label)?.action?.();
  const action = (label: string, short: string, icon: ReactNode, off: boolean, onPress: (e: React.MouseEvent<HTMLButtonElement>) => void, danger = false): ReactNode => (
    <button
      type="button"
      onClick={onPress}
      disabled={off}
      title={label}
      aria-label={label}
      className={`h-9 rounded-full flex items-center gap-2 text-[13px] font-semibold whitespace-nowrap transition-colors disabled:opacity-35 disabled:pointer-events-none ${wide ? "px-3" : "w-9 justify-center"} ${
        danger ? "text-red-300 hover:bg-red-400/15" : "text-ink-hi hover:bg-ink-hi/[0.1]"
      }`}
    >
      {icon}
      {wide && <span>{short}</span>}
    </button>
  );
  return (
    // At the page's foot while the list scrolls; a note stands in the same spot, so the bar makes room for it.
    <div ref={box} className={`sticky z-30 mt-4 flex justify-center pointer-events-none transition-[bottom] duration-200 ${noted ? "bottom-[76px]" : "bottom-4"}`}>
      <div
        role="toolbar"
        aria-label={T("{songs} selected", { songs: countText(tracks.length, "song") })}
        // In a half-width window with both panels open the actions go on a second line rather than off the page.
        className={`pointer-events-auto flex items-center gap-1 ${room < 400 ? "flex-wrap justify-center rounded-[26px]" : "rounded-full"} border border-ink-hi/[0.1] bg-[#1c1c20] py-1.5 pl-2 pr-2 shadow-[0_18px_44px_-10px_rgba(0,0,0,0.8)] animate-fade-in`}
      >
        <button type="button" onClick={onClose} title={T("Stop selecting")} aria-label={T("Stop selecting")} className="w-9 h-9 grid place-items-center rounded-full text-ink-dim hover:text-ink-hi hover:bg-ink-hi/[0.1] transition-colors">
          <X className="w-4 h-4" />
        </button>
        <span className="px-1.5 text-[13.5px] font-bold text-ink-hi tabular-nums whitespace-nowrap" aria-live="polite">
          {room < 520 ? tracks.length : T("{songs} selected", { songs: countText(tracks.length, "song") })}
        </span>
        {action(all ? T("Select none") : T("Select all"), all ? T("Select none") : T("Select all"), <CheckCheck className="w-4 h-4" />, false, onAll)}
        <span className="mx-1 h-5 w-px bg-ink-hi/[0.12]" />
        {action(T("Play"), T("Play"), <Play className="w-4 h-4 fill-current" />, !canPlay, () => run(T("Play")))}
        {action(T("Add to queue"), T("Queue"), <ListStart className="w-4 h-4" />, !canPlay, () => run(T("Add to queue")))}
        {action(T("Add to playlist"), T("Playlist"), <ListMusic className="w-4 h-4" />, none, (e) => {
          const at = e.currentTarget.getBoundingClientRect();
          useUI.getState().openContextMenu(at.left, at.top - 8, addToPlaylistItem(tracks, undefined, onClose).children ?? [], { above: true });
        })}
        {allLiked
          ? action(T("Remove from Liked Songs"), T("Favorite"), <Heart className="w-4 h-4 fill-accent text-accent" />, none, () => run(T("Remove from Liked Songs")))
          : action(T("Add to Liked Songs"), T("Favorite"), <Heart className="w-4 h-4" />, none, () => run(T("Add to Liked Songs")))}
        {fetchable && action(T("Download for offline"), T("Download"), <ArrowDownCircle className="w-4 h-4" />, false, () => run(T("Download for offline")))}
        {removal && action(removal.label, T("Remove"), <Trash2 className="w-4 h-4" />, none, () => run(removal.label), true)}
      </div>
    </div>
  );
}
