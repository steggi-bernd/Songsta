/**
 * Explore's own groups (lib/libraryGroups.ts), apart from the library panel's: one set per tab,
 * made as in Discord. Something dragged onto something else makes a group with it; onto a group,
 * folded or open, it goes in; between a group's own, it takes that place, which is how a group's
 * order changes. The right-click menu does the same. A group stands folded, under its own name
 * while the list runs A–Z and else where its first member would (lib/exploreRows.ts groupFiling),
 * its first covers in a small grid, opens where it stands, and plays all of it, in its own order or
 * shuffled.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ChevronUp, FolderMinus, FolderPlus, Pencil, Play, Plus, Shuffle, Ungroup } from "lucide-react";
import { groupOf, newGroupId, newGroupName, withGroupNamed, withItemIn, withItemOut, withNewGroup, withoutGroup, type ExploreGroups, type Group, type GroupPlace } from "../lib/libraryGroups";
import { useLibraryOrder } from "../stores/libraryOrder";
import { usePlayer } from "../stores/player";
import { trackAvailable } from "../stores/availability";
import { useUI, type MenuItem } from "../stores/ui";
import type { Track } from "../types";
import { PlayOverlay } from "./primitives";
import { T } from "../lib/i18n";
import { COLLECTION_MIME } from "../lib/dnd";
import { bringIntoView } from "../lib/bringIntoView";

/** Explore's drags stay in Explore: the library panel's groups are others. */
const EXPLORE_MIME = "application/x-bytune-explore-item";

type Drop = "join" | "place" | "pair";

interface Hover {
  /** an item's key, or "group:<id>" */
  target: string;
  drop: Drop;
  /** a place among a group's own: after the target rather than before it */
  after?: boolean;
}

export type ExploreGroupsUi = ReturnType<typeof useExploreGroups>;

/** A tab without groups yet (the Playlists tab until one is made): one array, so the panel isn't drawn anew each time. */
const NO_GROUPS: Group[] = [];

/** Everything in a group that can play right now, in the group's order or shuffled. */
function playSongs(group: Group, songs: Track[], shuffled: boolean): void {
  const list = songs.filter((t) => trackAvailable(t));
  if (!list.length) {
    useUI.getState().toast(T("Nothing in “{name}” can play right now", { name: group.name }), "warning");
    return;
  }
  usePlayer.setState({ shuffle: shuffled });
  usePlayer.getState().playAll(list, shuffled);
}

/**
 * One tab's groups and what's done with them. `across`: the tab shows tiles side by side, so a
 * place among a group's own is left or right of a tile rather than above or below a row.
 */
export function useExploreGroups(tab: keyof ExploreGroups, across: boolean) {
  const groups = useLibraryOrder((s) => s.exploreGroups[tab] ?? NO_GROUPS);
  const now = (): Group[] => useLibraryOrder.getState().exploreGroups[tab] ?? NO_GROUPS;
  const save = (next: Group[]): void => useLibraryOrder.getState().setExploreGroups(tab, next);
  const toast = useUI.getState().toast;
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<string | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  /** the group just made or renamed, once the page has gone to it: it lights up for a moment */
  const [shown, setShown] = useState<string | null>(null);
  const opening = useRef<number | null>(null);

  const stopOpening = (): void => {
    if (opening.current !== null) window.clearTimeout(opening.current);
    opening.current = null;
  };
  useEffect(() => {
    const clear = (): void => {
      setDrag(null);
      setHover(null);
      stopOpening();
    };
    window.addEventListener("dragend", clear);
    return () => window.removeEventListener("dragend", clear);
  }, []);

  const openGroup = (id: string): void => setOpen((prev) => new Set(prev).add(id));
  const toggle = (id: string): void =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  /** Held over a folded group mid-drag, it opens after a beat, so the drag can go on to a place inside. */
  const openSoon = (id: string): void => {
    if (open.has(id) || opening.current !== null) return;
    opening.current = window.setTimeout(() => {
      opening.current = null;
      openGroup(id);
    }, 650);
  };

  /** A group made or renamed stands under its name, which can be far from here: the page goes there. */
  const showGroup = (id: string): void =>
    bringIntoView(`[data-explore-group="${CSS.escape(id)}"]`, () => {
      setShown(id);
      window.setTimeout(() => setShown((cur) => (cur === id ? null : cur)), 650);
    });

  const groupName = (n: number): string => T("Group {count}", { count: n });

  const putIn = (group: Group, key: string, place?: GroupPlace): void => {
    const before = groupOf(now(), key)?.id;
    save(withItemIn(now(), group.id, key, place));
    if (before !== group.id) toast(T("Put in “{name}”", { name: group.name }), "success");
  };

  const pair = (target: string, key: string): void => {
    const id = newGroupId();
    const name = newGroupName(now(), groupName);
    save(withNewGroup(now(), id, name, [target, key]));
    openGroup(id);
    showGroup(id);
    toast(T("Made the group “{name}”", { name }), "success");
  };

  const askNewGroup = (key: string): void => {
    const suggested = newGroupName(now(), groupName);
    useUI.getState().openDialog({
      title: T("New group"),
      body: T("Give your group a name."),
      initialValue: suggested,
      placeholder: T("Group name"),
      confirmLabel: T("Create"),
      onConfirm: (value) => {
        const id = newGroupId();
        save(withNewGroup(now(), id, value.trim() || suggested, [key]));
        openGroup(id);
        showGroup(id);
      },
    });
  };

  const dropOn = (key: string, target: { item?: string; group?: Group; inGroup?: string }): Drop | null => {
    if (target.group) return groupOf(groups, key)?.id !== target.group.id ? "join" : null;
    if (!target.item || target.item === key) return null;
    return target.inGroup ? "place" : "pair";
  };

  const isAfter = (e: React.DragEvent): boolean => {
    const box = e.currentTarget.getBoundingClientRect();
    return across ? e.clientX > box.left + box.width / 2 : e.clientY > box.top + box.height / 2;
  };

  const itemMenu = (e: React.MouseEvent, key: string, extra: MenuItem[] = []): void => {
    e.preventDefault();
    e.stopPropagation();
    const mine = groupOf(now(), key);
    const items: MenuItem[] = [
      ...extra,
      {
        label: T("Add to group"),
        icon: FolderPlus,
        separatorBefore: extra.length > 0,
        children: [
          { label: T("New group…"), icon: Plus, action: () => askNewGroup(key) },
          ...now()
            .filter((g) => g.id !== mine?.id)
            .map((g, i) => ({ label: g.name, separatorBefore: i === 0, action: () => putIn(g, key) })),
        ],
      },
    ];
    if (mine) items.push({ label: T("Take out of “{name}”", { name: mine.name }), icon: FolderMinus, action: () => save(withItemOut(now(), key)) });
    useUI.getState().openContextMenu(e.clientX, e.clientY, items);
  };

  const groupMenu = (e: React.MouseEvent, group: Group, songs: () => Track[]): void => {
    e.preventDefault();
    e.stopPropagation();
    useUI.getState().openContextMenu(e.clientX, e.clientY, [
      { label: T("Play in order"), icon: Play, action: () => playSongs(group, songs(), false) },
      { label: T("Shuffle"), icon: Shuffle, action: () => playSongs(group, songs(), true) },
      {
        label: T("Rename group"),
        icon: Pencil,
        separatorBefore: true,
        action: () =>
          useUI.getState().openDialog({
            title: T("Rename group"),
            initialValue: group.name,
            placeholder: T("Group name"),
            confirmLabel: T("Save"),
            onConfirm: (value) => {
              save(withGroupNamed(now(), group.id, value));
              showGroup(group.id);
            },
          }),
      },
      {
        label: T("Dissolve group"),
        icon: Ungroup,
        action: () => {
          save(withoutGroup(now(), group.id));
          toast(T("What was in “{name}” stands on its own again", { name: group.name }));
        },
      },
    ]);
  };

  /** A row or a tile: dragged, dropped on, right-clicked. `extra`: its own menu entries, above the group ones. */
  const itemProps = (key: string, inGroup?: string, extra?: MenuItem[]) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(EXPLORE_MIME, key);
      // A tile that also drags as a whole album (into the queue, a copy) keeps that allowed.
      e.dataTransfer.effectAllowed = e.dataTransfer.types.includes(COLLECTION_MIME) ? "copyMove" : "move";
      setDrag(key);
    },
    onDragEnd: () => {
      setDrag(null);
      setHover(null);
    },
    onDragOver: (e: React.DragEvent) => {
      const drop = drag ? dropOn(drag, { item: key, inGroup }) : null;
      if (!drop) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      const after = drop === "place" ? isAfter(e) : undefined;
      setHover((h) => (h?.target === key && h.drop === drop && h.after === after ? h : { target: key, drop, after }));
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setHover((h) => (h?.target === key ? null : h));
    },
    onDrop: (e: React.DragEvent) => {
      const dragged = drag;
      const drop = dragged ? dropOn(dragged, { item: key, inGroup }) : null;
      if (!dragged || !drop) return;
      e.preventDefault();
      e.stopPropagation();
      setDrag(null);
      setHover(null);
      const group = now().find((g) => g.id === inGroup);
      if (drop === "place" && group) putIn(group, dragged, isAfter(e) ? { after: key } : { before: key });
      else if (drop === "pair") pair(key, dragged);
    },
    onContextMenu: (e: React.MouseEvent) => itemMenu(e, key, extra),
  });

  /** A group's row or card: dropped on (it goes in, at the end), right-clicked. */
  const groupProps = (group: Group, songs: () => Track[]) => ({
    "data-explore-group": group.id,
    onDragOver: (e: React.DragEvent) => {
      if (!drag || dropOn(drag, { group }) !== "join") return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      const target = `group:${group.id}`;
      setHover((h) => (h?.target === target ? h : { target, drop: "join" }));
      openSoon(group.id);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
      setHover((h) => (h?.target === `group:${group.id}` ? null : h));
      stopOpening();
    },
    onDrop: (e: React.DragEvent) => {
      const dragged = drag;
      if (!dragged || dropOn(dragged, { group }) !== "join") return;
      e.preventDefault();
      e.stopPropagation();
      stopOpening();
      setDrag(null);
      setHover(null);
      putIn(group, dragged);
    },
    onContextMenu: (e: React.MouseEvent) => groupMenu(e, group, songs),
  });

  /**
   * An open group's band of tiles: something dropped anywhere on it that isn't one of its tiles (the room
   * beside the last one, the gaps) goes in at the end. Before 2026-11-23 only the group's card and the
   * tiles' own edges took it (the user's word).
   */
  const bandProps = (group: Group) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!drag || groupOf(groups, drag)?.id === group.id) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      const target = `band:${group.id}`;
      setHover((h) => (h?.target === target ? h : { target, drop: "join" }));
    },
    onDragLeave: (e: React.DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
      setHover((h) => (h?.target === `band:${group.id}` ? null : h));
    },
    onDrop: (e: React.DragEvent) => {
      const dragged = drag;
      if (!dragged || groupOf(now(), dragged)?.id === group.id) return;
      e.preventDefault();
      e.stopPropagation();
      setDrag(null);
      setHover(null);
      putIn(group, dragged);
    },
  });
  /** The band lights up while a drop on it, or on its card, would put something in. */
  const bandLook = (group: Group): string => (hover?.target === `band:${group.id}` || hover?.target === `group:${group.id}` ? "ring-2 ring-inset ring-accent/60 bg-accent/[0.07]" : "");

  /** How a drag shows on a row or a tile: lifted while it's the one dragged, ringed as a new group's partner. */
  const look = (key: string): string =>
    drag === key ? "opacity-40" : hover?.target === key && hover.drop === "pair" ? "ring-2 ring-inset ring-accent/60 bg-ink-hi/[0.06]" : "";
  /** The line where it would land among a group's own. */
  const lineAt = (key: string): "before" | "after" | null => (hover?.target === key && hover.drop === "place" ? (hover.after ? "after" : "before") : null);
  const groupLook = (group: Group): string =>
    hover?.target === `group:${group.id}` ? "ring-2 ring-inset ring-accent/60 bg-ink-hi/[0.06]" : shown === group.id ? "animate-drop-pulse" : "";

  return {
    groups,
    isOpen: (id: string) => open.has(id),
    toggle,
    itemProps,
    groupProps,
    bandProps,
    bandLook,
    /** Something is dragged that isn't in this group yet: its drawer shows a free place at its end. */
    canTake: (group: Group): boolean => !!drag && groupOf(groups, drag)?.id !== group.id,
    look,
    lineAt,
    groupLook,
    play: (group: Group, songs: Track[], shuffled: boolean) => playSongs(group, songs, shuffled),
  };
}

/**
 * A group's picture: its first covers fanned like records leaning in a crate (the user's wish, 2026-11-27:
 * the picture of mockup A on the drawer of mockup B). The first cover stands in front, the next two
 * lean behind it to the left and right. `lifted` (pointed at, dragged over, open) fans them wider.
 * Sizes go by the picture's own width, so one drawing serves a sidebar row and a tile.
 */
export function CoverStack({ covers, className = "", round = false, lifted = false }: { covers: string[]; className?: string; round?: boolean; lifted?: boolean }) {
  const shape = round ? "rounded-full" : "rounded-[8%]";
  const spread = lifted ? 1.4 : 1;
  // Behind on the left, behind on the right, in front.
  const layers = [
    { src: covers[1], x: -16 * spread, rot: -9 * spread, scale: 0.86 },
    { src: covers[2], x: 16 * spread, rot: 8 * spread, scale: 0.86 },
    { src: covers[0], x: 0, rot: 0, scale: 1 },
  ];
  return (
    <span aria-hidden className={`relative block shrink-0 aspect-square ${className}`} style={{ containerType: "inline-size" }}>
      {layers.map((l, i) => (
        <span
          key={i}
          className={`absolute left-[15%] top-[15%] w-[70%] h-[70%] overflow-hidden transition-transform duration-300 ease-out ${shape}`}
          style={{ transform: `translateX(${l.x}%) rotate(${l.rot}deg) scale(${l.scale})`, boxShadow: "0 3cqi 9cqi rgba(0,0,0,0.5)" }}
        >
          {l.src ? (
            <img src={l.src} alt="" loading="lazy" decoding="async" className="block w-full h-full max-w-none object-cover" />
          ) : (
            <span className="block w-full h-full bg-[#2a2a30]" />
          )}
        </span>
      ))}
    </span>
  );
}

/** The free place at the end of an open drawer while something is dragged that isn't in it yet (mockup A's). */
export function DrawerSlot({ active }: { active: boolean }) {
  return (
    <div className="p-2 min-w-0">
      <div
        className={`aspect-square rounded-xl border-2 border-dashed grid place-items-center text-center transition-colors duration-150 ${
          active ? "border-accent bg-accent/[0.14] text-accent" : "border-accent/50 bg-accent/[0.06] text-accent/85"
        }`}
      >
        <span className="flex flex-col items-center gap-1.5 text-[13px] font-bold">
          <Plus className="w-6 h-6" />
          {T("Drop it here")}
        </span>
      </div>
    </div>
  );
}

/**
 * An open drawer stays a moment after it's closed, to slide back in: `closing` while it does
 * (the user's wish, 2026-11-27: the drawer closes with an animation as it opens with one).
 */
export function useDrawerLinger(open: boolean, ms = 260): { shown: boolean; closing: boolean } {
  // Held in state from the moment it opens, so the render that closes it still has it: set in an effect,
  // it went for one frame, came back to slide in and went again, and what stood after it jumped up,
  // down and up (the user saw the flicker, 2026-11-27).
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useEffect(() => {
    if (open || !shown) return undefined;
    const done = window.setTimeout(() => setShown(false), ms);
    return () => window.clearTimeout(done);
  }, [open, shown, ms]);
  return { shown: open || shown, closing: !open && shown };
}

/** The line where something dragged would land: above or below a row, left or right of a tile. */
export function DropLine({ at, across }: { at: "before" | "after" | null; across: boolean }) {
  if (!at) return null;
  const where = across ? (at === "before" ? "left-0 top-3 bottom-3 w-0.5" : "right-0 top-3 bottom-3 w-0.5") : at === "before" ? "left-2 right-2 -top-[1px] h-0.5" : "left-2 right-2 -bottom-[1px] h-0.5";
  return <span aria-hidden className={`pointer-events-none absolute rounded-full bg-accent ${where}`} />;
}

/**
 * An open group's drawer (the user's pick, "B · Schublade", 2026-11-27): it slides out under its
 * group, sunk in with a shadow inside, its albums standing in it, and slides back in when closed
 * (`closing`). Its name and play buttons ride on its top edge. Dragged over, it lights up:
 * something let go anywhere in it goes in (`bandProps`). `children`: the drawer's tiles.
 */
export function GroupDrawer({ group, ui, line, songs, round = false, covers, closing = false, children }: { group: Group; ui: ExploreGroupsUi; line: string; songs: () => Track[]; round?: boolean; covers: string[]; closing?: boolean; children: ReactNode }) {
  const taking = ui.bandLook(group) !== "";
  return (
    <div {...ui.bandProps(group)} className={`relative ${closing ? "animate-drawer-in pointer-events-none" : "animate-drawer-out"}`} style={{ transformOrigin: "top center" }}>
      <div className="flex items-center gap-3 px-2 pb-2.5">
        <CoverStack covers={covers} round={round} className="w-10" />
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-extrabold tracking-[-0.01em] text-ink-hi truncate">{group.name}</div>
          <div className="text-[12.5px] text-ink-dim truncate">{line}</div>
        </div>
        <GroupButton label={T("Shuffle")} onPress={() => ui.play(group, songs(), true)}>
          <Shuffle className="w-4 h-4" />
        </GroupButton>
        <button
          type="button"
          title={T("Play in order")}
          aria-label={T("Play in order")}
          draggable={false}
          onClick={() => ui.play(group, songs(), false)}
          className="w-9 h-9 rounded-full bg-accent text-[#0b0b0d] grid place-items-center hover:brightness-110 active:scale-95 transition-all"
        >
          <Play className="w-4 h-4 fill-current" />
        </button>
        <GroupButton label={T("Close the drawer")} onPress={() => ui.toggle(group.id)}>
          <ChevronUp className="w-4 h-4" />
        </GroupButton>
      </div>
      <div
        className="relative rounded-[10px_10px_24px_24px] px-1.5 pt-3 pb-3 transition-[box-shadow,background-color] duration-200"
        style={{
          background: taking ? "linear-gradient(180deg, rgb(var(--accent) / 0.1), rgba(0,0,0,0.25))" : "linear-gradient(180deg, rgba(0,0,0,0.55), rgba(255,255,255,0.025))",
          boxShadow: `inset 0 16px 24px -8px rgba(0,0,0,0.85), inset 0 0 0 ${taking ? 2 : 1.5}px rgb(var(--accent) / ${taking ? 0.75 : 0.28}), 0 20px 40px -22px rgba(0,0,0,0.7)`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** A small round button on a group's row or card. */
export function GroupButton({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      draggable={false}
      onClick={(e) => {
        e.stopPropagation();
        onPress();
      }}
      className="w-8 h-8 grid place-items-center rounded-full text-ink-hi/65 hover:text-ink-hi hover:bg-ink-hi/[0.1] transition-colors"
    >
      {children}
    </button>
  );
}

/** A group in the tiles: its covers, its name and count, its play buttons; a click opens it where it stands. */
export function GroupCard({
  group,
  covers,
  line,
  open,
  ui,
  songs,
  round,
}: {
  group: Group;
  covers: string[];
  line: string;
  open: boolean;
  ui: ExploreGroupsUi;
  songs: () => Track[];
  round?: boolean;
}) {
  const [pointed, setPointed] = useState(false);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={open}
      onClick={() => ui.toggle(group.id)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        ui.toggle(group.id);
      }}
      {...ui.groupProps(group, songs)}
      onPointerEnter={() => setPointed(true)}
      onPointerLeave={() => setPointed(false)}
      className={`group relative w-full min-w-0 text-left cursor-pointer select-none rounded-xl p-2 transition-colors duration-200 hover:bg-ink-hi/[0.08] ${open ? "bg-ink-hi/[0.06]" : ""} ${ui.groupLook(group)}`}
    >
      <div className="relative">
        {/* Open, its drawer is out below: the folder points down at it. */}
        <CoverStack covers={covers} round={round} lifted={pointed || ui.groupLook(group) !== "" || open} className="w-full" />
        {open && <span aria-hidden className="absolute left-1/2 -bottom-[18px] -translate-x-1/2 w-0 h-0 border-x-[9px] border-x-transparent border-t-[9px] border-t-accent/50" />}
        <PlayOverlay title={T("Play in order")} onClick={() => ui.play(group, songs(), false)} />
        <button
          type="button"
          title={T("Shuffle")}
          aria-label={T("Shuffle")}
          onClick={(e) => {
            e.stopPropagation();
            ui.play(group, songs(), true);
          }}
          className="absolute bottom-3 right-16 w-9 h-9 rounded-full bg-black/55 text-white grid place-items-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
        >
          <Shuffle className="w-4 h-4" />
        </button>
      </div>
      <div className="mt-2.5 flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold text-ink-hi truncate leading-snug" title={group.name}>
            {group.name}
          </div>
          <div className="text-[13px] text-ink-dim truncate mt-0.5">{line}</div>
        </div>
        {open ? <ChevronDown className="w-4 h-4 mt-1 text-ink-hi/45 shrink-0" /> : <ChevronRight className="w-4 h-4 mt-1 text-ink-hi/45 shrink-0" />}
      </div>
    </div>
  );
}
