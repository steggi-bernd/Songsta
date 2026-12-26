/**
 * The line over a branch's songs, in the queue and in the "Next up" card: the list they're from, how many are to
 * come, and taking the branch back. While the queue is shuffled it has a shuffle of its own (the user, 2026-12-25):
 * lit, the branch comes mixed; off, it plays in its list's own order, and what comes after it stays shuffled.
 */
import { ChevronDown, ChevronUp, Shuffle, Split, X } from "lucide-react";
import { T } from "../lib/i18n";
import type { BranchRow } from "../lib/queueSections";
import { usePlayer } from "../stores/player";

export function BranchLine({ row, open, onFold, className = "" }: { row: BranchRow; open?: boolean; onFold?: () => void; className?: string }) {
  const shuffled = usePlayer((s) => s.shuffle);
  const folds = row.folds && !!onFold;
  const name = (
    <>
      <Split className="w-3.5 h-3.5 shrink-0 text-accent" />
      <span className="truncate">{row.branch}</span>
      <span className="shrink-0 font-normal text-ink-hi/50 tabular-nums">{row.count}</span>
    </>
  );
  const nameClass = "flex-1 min-w-0 flex items-center gap-2 text-left text-[12.5px] font-semibold text-ink-hi/80";
  return (
    <div data-branch={row.branch} className={`flex items-center gap-0.5 h-8 pl-2 pr-1 ${className}`}>
      {folds ? (
        <button onClick={onFold} aria-expanded={open} title={open ? T("Show less") : T("Show all")} className={`${nameClass} transition-colors hover:text-ink-hi`}>
          {name}
          {open ? <ChevronUp className="w-3.5 h-3.5 shrink-0 text-ink-hi/50" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0 text-ink-hi/50" />}
        </button>
      ) : (
        <div title={row.branch} className={nameClass}>
          {name}
        </div>
      )}
      {row.mixes && (shuffled || row.mixed) && (
        <button
          onClick={() => usePlayer.getState().mixBranch(row.branch, !row.mixed)}
          title={row.mixed ? T("Play in its own order") : T("Shuffle this branch")}
          aria-label={T("Shuffle this branch")}
          aria-pressed={row.mixed}
          className={`shrink-0 p-1 rounded-md transition-colors ${row.mixed ? "text-accent bg-accent/[0.14] hover:bg-accent/[0.24]" : "text-ink-hi/45 hover:text-ink-hi hover:bg-ink-hi/[0.06]"}`}
        >
          <Shuffle className="w-3.5 h-3.5" />
        </button>
      )}
      <button
        onClick={() => usePlayer.getState().cancelBranch(row.branch)}
        title={T("Undo branch")}
        aria-label={T("Undo branch")}
        className="shrink-0 p-1 rounded-md text-ink-hi/45 hover:text-red-400 hover:bg-ink-hi/[0.06] transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
