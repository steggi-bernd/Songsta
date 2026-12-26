/** Small parts the pages of the plugins share (views/ExtensionsView.tsx, views/PluginView.tsx). */
import { useEffect, useState, type ReactNode } from "react";
import { Check, type LucideIcon } from "lucide-react";
import type { PluginNote } from "../../electron/plugin-host";
import type { PluginShown } from "../../electron/plugins";
import { errorWords } from "../lib/errorWords";
import { dateText } from "../lib/formats";
import { currentLanguage, T } from "../lib/i18n";
import { pluginWords, rightLines, type PluginManifest, type PluginRights, type RightLine } from "../lib/plugins";
import { usePlugins } from "../stores/plugins";
import { useUI } from "../stores/ui";
import { shortWhen } from "../views/HomeAssistantView";

export const pill = "inline-flex items-center justify-center gap-1.5 min-h-9 px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors disabled:opacity-50";
export const pillQuiet = `${pill} bg-ink-hi/[0.08] hover:bg-ink-hi/[0.14] text-ink-hi`;
export const pillMain = `${pill} bg-primary text-on-primary hover:opacity-90`;
export const pillRose = `${pill} bg-[#fda4af]/[0.12] hover:bg-[#fda4af]/[0.2] text-[#fda4af]`;

/** A plugin's picture on its colour; its first letter without one. A glyph for what's built in. */
export function PluginTile({ icon, glyph: Glyph, color, name, size = 38 }: { icon?: string; glyph?: LucideIcon; color: string; name: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center font-display font-black"
      style={{ width: size, height: size, borderRadius: size * 0.27, background: `${color}29`, color, fontSize: size * 0.46 }}
    >
      {Glyph ? <Glyph style={{ width: size * 0.5, height: size * 0.5 }} /> : icon ? <img src={icon} alt="" draggable={false} style={{ width: size * 0.56, height: size * 0.56, objectFit: "contain" }} /> : name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const TONES = {
  plain: "bg-ink-hi/[0.08] text-ink-hi/80",
  warn: "bg-[#fbbf24]/[0.13] text-[#fcd34d]",
  good: "bg-[#5eead4]/[0.13] text-[#99f6e4]",
  news: "bg-[#93c5fd]/[0.14] text-[#93c5fd]",
  bad: "bg-[#fda4af]/[0.13] text-[#fda4af]",
};

export function Chip({ tone = "plain", icon: Icon, title, children }: { tone?: keyof typeof TONES; icon?: LucideIcon; title?: string; children: ReactNode }) {
  return (
    <span title={title} className={`inline-flex min-h-6 max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold leading-tight ${TONES[tone]}`}>
      {Icon && <Icon className="h-3 w-3 shrink-0" />}
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </span>
  );
}

export const rightText = (line: RightLine): string => T(line.text, { host: line.host });

/** What it may do, as chips; the ones worth a second look in amber where they're still to be agreed to. */
export function RightChips({ rights, menu = false, asked = false, checks = false }: { rights: PluginRights; menu?: boolean; asked?: boolean; checks?: boolean }) {
  const lines = rightLines(rights, menu);
  if (!lines.length) return <Chip>{T("Needs no rights")}</Chip>;
  return (
    <>
      {lines.map((line) => (
        <Chip key={`${line.id}${line.host ?? ""}`} tone={asked && line.careful ? "warn" : "plain"} icon={checks ? Check : undefined}>
          {rightText(line)}
        </Chip>
      ))}
    </>
  );
}

/** Its own words in the language in use. */
export const wordsOf = (manifest: Pick<PluginManifest, "texts"> | null | undefined): ((text: string) => string) => pluginWords(manifest?.texts ?? {}, currentLanguage());

/** The log, read again whenever something about the plugins changes. */
export function usePluginNotes(id?: string): PluginNote[] | null {
  const [notes, setNotes] = useState<PluginNote[] | null>(null);
  const installed = usePlugins((s) => s.installed);
  useEffect(() => {
    let alive = true;
    void window.bytune?.plugins
      .notes()
      .then((all) => alive && setNotes(id ? all.filter((n) => n.id === id) : all))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [installed, id]);
  return notes;
}

const DID: Record<string, string> = {
  play: "Started playback",
  pause: "Paused playback",
  next: "Went to the next song",
  previous: "Went to the previous song",
  seek: "Jumped in the song",
  volume: "Changed the volume",
  playSongs: "Played songs",
  queueSongs: "Put songs in the queue",
  createPlaylist: "Made a playlist",
  addToPlaylist: "Added to a playlist",
  like: "Liked a song",
  unlike: "Took a like off",
};

/** A line of the log in words. */
function lineOf(n: PluginNote): string {
  switch (n.what) {
    case "installed":
      return T("Installed, version {version}", { version: n.detail ?? "" });
    case "updated":
      return T("Updated to {version}", { version: n.detail ?? "" });
    case "removed":
      return T("Removed");
    case "on":
      return T("Switched on");
    case "off":
      return T("Switched off");
    case "crashed":
      return T("Crashed and started again");
    case "stopped":
      return T("Crashed three times and was switched off");
    case "asked":
      return T("Talked to {host}", { host: n.text ?? "" });
    case "refused":
      return T("Held back: {what}", { what: n.text ?? "" });
    case "did":
      return T(DID[n.text ?? ""] ?? "Did something");
    default:
      return n.text ?? "";
  }
}

export function NoteRow({ note, name }: { note: PluginNote; name?: string }) {
  const wrong = note.what === "problem" || note.what === "crashed" || note.what === "stopped" || note.what === "refused";
  const detail = note.what === "installed" || note.what === "updated" ? "" : (note.detail ?? "");
  const small = [name, detail].filter(Boolean).join(" · ");
  return (
    <div className="flex gap-3 py-2 text-[12.5px]">
      <span className="w-[62px] shrink-0 tabular-nums text-ink-dim" title={dateText(note.at, { dateStyle: "medium", timeStyle: "medium" })}>
        {shortWhen(note.at)}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block font-medium [overflow-wrap:anywhere] ${wrong ? "text-[#fda4af]" : "text-ink-hi"}`}>
          {lineOf(note)}
          {(note.count ?? 1) > 1 && <span className="font-normal text-ink-dim"> · {T("{n} times", { n: note.count ?? 1 })}</span>}
        </span>
        {small && <span className="mt-0.5 block text-[11.5px] text-ink-dim [overflow-wrap:anywhere]">{small}</span>}
      </span>
    </div>
  );
}

/** What it says of itself, or what's wrong with it; null while all is quiet. */
export function saysOf(p: PluginShown): { text: string; tone: "good" | "bad" | "plain" } | null {
  if (!p.manifest) return { text: T("Its files aren't on this computer. Open it to install it again."), tone: "bad" };
  if (p.state.problem && (p.state.state !== "running" || !p.state.status)) return { text: T(p.state.problem), tone: "bad" };
  if (!p.on) return { text: T("Switched off"), tone: "plain" };
  if (p.state.status) return { text: p.state.status.text, tone: p.state.status.ok ? "good" : "bad" };
  return null;
}

/** What went wrong, in words; what comes from the main process arrives in English and wrapped up. */
export function errorText(err: unknown): string {
  const said = (err instanceof Error ? err.message : String(err ?? "")).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, "");
  if (/fetch failed|timeout|aborted|ENOTFOUND|GitHub answered/i.test(said)) return T("GitHub can't be reached right now");
  if (/Switched off in Settings/.test(said)) return T("GitHub is switched off in Settings → Network & privacy");
  return errorWords(said, T("That didn't work"));
}

export const pluginToast = (err: unknown): void => useUI.getState().toast(errorText(err), "error");
