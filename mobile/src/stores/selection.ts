/**
 * Several songs picked in a list, to do one thing with all of them (components/SelectionBar.tsx). Started
 * from a song's menu, "Select several"; from then on a tap on a row of that list picks it or lets it go.
 * One list at a time: another page, Back or the cross ends it.
 */
import { create } from "zustand";
import type { RowList } from "../components/SwipeRow";
import type { Track } from "../shared";

/** A row by the id its list knows it by: a playlist can know a song by another device's id. */
export const rowId = (track: Track & { entryId?: string }): string => track.entryId ?? track.id;

interface SelectionState {
  /** the list being picked from, or null while nothing is being picked */
  list: RowList | null;
  picked: ReadonlyMap<string, Track>;
  start(list: RowList, track: Track): void;
  toggle(track: Track): void;
  /** The list shows other rows now (a search in it): what's picked stays picked. */
  follow(list: RowList): void;
  /** Every row that shows, or, when all of them are picked, none. */
  toggleAll(): void;
  close(): void;
}

const NONE: ReadonlyMap<string, Track> = new Map();
export const rowsOf = (list: RowList): Track[] => list.rows ?? list.tracks;

export const useSelection = create<SelectionState>((set, get) => ({
  list: null,
  picked: NONE,
  start: (list, track) => set({ list, picked: new Map([[rowId(track), track]]) }),
  toggle(track) {
    const picked = new Map(get().picked);
    if (!picked.delete(rowId(track))) picked.set(rowId(track), track);
    set({ picked });
  },
  follow(list) {
    if (get().list && get().list?.name === list.name && get().list !== list) set({ list });
  },
  toggleAll() {
    const { list, picked } = get();
    if (!list) return;
    const rows = rowsOf(list);
    if (!rows.length) return;
    set({ picked: rows.every((t) => picked.has(rowId(t))) ? NONE : new Map([...picked, ...rows.map((t) => [rowId(t), t] as const)]) });
  },
  close: () => {
    if (get().list) set({ list: null, picked: NONE });
  },
}));

export const allPicked = ({ list, picked }: Pick<SelectionState, "list" | "picked">): boolean => !!list && rowsOf(list).length > 0 && rowsOf(list).every((t) => picked.has(rowId(t)));

/** The picked songs in the list's own order, whatever order they were tapped in; then those a search has hidden since. */
export function pickedSongs({ list, picked }: Pick<SelectionState, "list" | "picked">): Track[] {
  const inList = list ? rowsOf(list).filter((t) => picked.has(rowId(t))) : [];
  const seen = new Set(inList.map(rowId));
  return [...inList, ...[...picked.values()].filter((t) => !seen.has(rowId(t)))];
}
