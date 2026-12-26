/**
 * Pairing a device (mockup D2, the user's pick: "koppeln 1 wie in a aber mit der aufschlüsselung aus b"):
 * two big cards, "My device" (one profile, what's there comes together) and "Somebody else" (a profile
 * of their own), with what it looks like afterwards beside them; then the code.
 *
 * Where the code comes from depends on who keeps the documents:
 * - this computer's own service (Settings → Phones at home): the pairing code, with the choice as a
 *   suggestion; the device shows what comes together and chooses (electron/home-link-server.ts);
 * - a sync service next to Jellyfin: a device of this person needs no code, only the same Jellyfin
 *   login; somebody else joins this home with an invitation code (sync-server/server.mjs);
 * - neither yet: Phones at home is switched on first, which makes this computer the service.
 */
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Laptop, Smartphone, X } from "lucide-react";
import type { HomeLinkStatus } from "../../electron/home-link";
import { T, textLocale } from "../lib/i18n";
import { useHomeSync } from "../lib/homeSync";
import { SYNC_UPDATE_COMMAND } from "../lib/syncService";
import { useCatalog } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { ownProfile, refreshHome, useProfiles } from "../stores/profiles";
import { Avatar } from "./ProfileButton";

type Mode = "homelink" | "service" | "old-service" | "none";

/** Two circles: overlapping for one profile, apart for two (from mockup A). */
function Venn({ apart }: { apart: boolean }) {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden>
      {apart ? (
        <>
          <circle cx="15" cy="20" r="13" fill="rgba(167,139,250,.6)" />
          <circle cx="49" cy="20" r="13" fill="rgba(94,234,212,.55)" />
        </>
      ) : (
        <>
          <circle cx="24" cy="20" r="16" fill="rgba(167,139,250,.6)" />
          <circle cx="40" cy="20" r="16" fill="rgba(94,234,212,.55)" />
        </>
      )}
    </svg>
  );
}

function Card({ on, onClick, apart, title, text, tag }: { on: boolean; onClick: () => void; apart: boolean; title: string; text: string; tag: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`relative flex w-full flex-col items-start gap-2 rounded-2xl border-[1.5px] p-[18px] text-left transition-colors ${on ? "border-accent bg-accent/[0.1]" : "border-ink-hi/[0.1] bg-ink-hi/[0.04] hover:bg-ink-hi/[0.07]"}`}
    >
      <Venn apart={apart} />
      <span className={`absolute right-3.5 top-3.5 grid h-[22px] w-[22px] place-items-center rounded-full border-2 ${on ? "border-accent bg-accent text-[#1a1033]" : "border-ink-hi/40"}`}>{on && <Check className="h-3 w-3" />}</span>
      <b className="text-[18px] font-extrabold text-ink-hi">{title}</b>
      <span className="text-[13.5px] leading-[1.45] text-ink-hi/80">{text}</span>
      <span className={`rounded-md px-2 py-0.5 text-[11.5px] font-bold ${apart ? "bg-[rgba(94,234,212,.14)] text-[#99f6e4]" : "bg-accent/[0.16] text-accent"}`}>{tag}</span>
    </button>
  );
}

function Row({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-baseline gap-2.5 border-t border-ink-hi/[0.07] py-3 first:border-t-0">
      <span className="text-[13px] text-ink-dim">{label}</span>
      <span>
        <b className="block text-[15px] font-extrabold text-ink-hi">{value}</b>
        <small className="block text-[12px] leading-snug text-ink-dim">{note}</small>
      </span>
    </div>
  );
}

export function PairDialog({ onClose }: { onClose: () => void }) {
  const syncHome = useHomeSync((s) => s.home);
  const status = useHomeSync((s) => s.status);
  const supported = useProfiles((s) => s.supported);
  const playlists = useLibrary((s) => s.playlists.length);
  const likes = useLibrary((s) => s.liked.length);
  const songs = useCatalog((s) => s.tracks.length);
  const own = ownProfile();
  const [choice, setChoice] = useState<"same" | "new">("same");
  const [name, setName] = useState("");
  const [link, setLink] = useState<HomeLinkStatus | null>(null);
  const [step, setStep] = useState<"choose" | "code">("choose");
  const [invite, setInvite] = useState<{ code: string; until: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [plays, setPlays] = useState<number | null>(null);
  const [startDevices, setStartDevices] = useState<string[] | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // This computer's own service, and its paired devices as they come.
  useEffect(() => {
    const bridge = window.bytune;
    if (!bridge?.homeLinkStatus) return;
    let alive = true;
    const read = (): void => {
      void bridge.homeLinkStatus().then((s) => {
        if (alive) setLink(s);
      });
    };
    read();
    const off = bridge.onHomeLinkChanged?.(read);
    void bridge
      .statsSummary?.("all")
      .then((s: { plays?: number }) => {
        if (alive) setPlays(typeof s?.plays === "number" ? s.plays : 0);
      })
      .catch(() => undefined);
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => {
      alive = false;
      off?.();
      window.clearInterval(timer);
    };
  }, []);

  const mode: Mode = syncHome || link?.enabled ? "homelink" : status === "connected" ? (supported ? "service" : "old-service") : "none";
  const newDevice = useMemo(() => (link && startDevices ? link.devices.find((d) => !startDevices.includes(d.id)) : undefined), [link, startDevices]);

  const showCode = async (): Promise<void> => {
    setProblem(null);
    const bridge = window.bytune;
    if (mode === "service") {
      if (choice === "same") return onClose();
      const res = await bridge?.homeSyncRequest("POST", "/v1/home/invite", {}, 15_000).catch(() => null);
      if (res?.status === 200 && typeof res.body?.code === "string") {
        setInvite({ code: res.body.code, until: res.body.until });
        setStep("code");
      } else setProblem(T("The sync service can't be reached right now."));
      return;
    }
    if (mode === "old-service") return onClose();
    if (!bridge?.homeLinkOpenPairing) return;
    // Phones at home switched on first, when nothing keeps the documents yet.
    if (mode === "none") await bridge.homeLinkSetEnabled(true);
    const s = await bridge.homeLinkOpenPairing({ suggest: choice, ...(choice === "new" && name.trim() ? { name: name.trim() } : {}) });
    setLink(s);
    setStartDevices(s.devices.map((d) => d.id));
    if (s.pairing) setStep("code");
    else setProblem(s.problem === "in-use" ? T("Another program uses the port Songsta needs for this.") : T("Pairing can't start right now."));
  };

  const code = mode === "service" ? invite?.code : link?.pairing?.code;
  const until = mode === "service" ? invite?.until : link?.pairing?.until;
  const left = until ? Math.max(0, Math.round((until - Date.now()) / 1000)) : 0;

  const n = (x: number): string => x.toLocaleString(textLocale());
  const primary =
    mode === "service" ? (choice === "same" ? T("Got it") : T("Show the code")) : mode === "old-service" ? T("Got it") : mode === "none" ? T("Switch on and show the code") : T("On to the code");

  return createPortal(
    <div
      className="fixed inset-0 z-[115] grid place-items-center animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[3px]" aria-hidden />
      <div role="dialog" aria-modal="true" aria-label={T("Pair a device")} className="relative grid max-h-[calc(100vh-48px)] w-[min(1060px,calc(100vw-48px))] grid-cols-1 overflow-y-auto rounded-[20px] glass-strong animate-pop-in md:grid-cols-2">
        <button onClick={onClose} title={T("Close")} aria-label={T("Close")} className="absolute right-3 top-3 z-10 grid h-8 w-8 place-items-center rounded-full bg-ink-hi/[0.08] text-ink-hi hover:bg-ink-hi/[0.14]">
          <X className="h-4 w-4" />
        </button>
        {step === "choose" ? (
          <div className="flex flex-col gap-3 p-[26px]">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-dim">{T("Pair a device · step 1 of 2")}</span>
            <h2 className="font-display text-[24px] font-black leading-[1.15] tracking-tight text-ink-hi">{T("Whose device is it?")}</h2>
            <Card on={choice === "same"} onClick={() => setChoice("same")} apart={false} title={T("My device")} text={T("One profile: playlists, liked songs and history come together.")} tag={T("For your own devices")} />
            <Card on={choice === "new"} onClick={() => setChoice("new")} apart title={T("Somebody else")} text={T("Two profiles: you play each other's music, playlists stay apart.")} tag={T("For friends and family")} />
            {choice === "new" && mode !== "service" && mode !== "old-service" && (
              <label className="block">
                <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-dim">{T("Their name")}</span>
                <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={T("They can change it on their device")} className="mt-1 h-10 w-full rounded-xl bg-ink-hi/[0.08] px-3 text-[14px] text-ink-hi outline-none placeholder:text-ink-hi/35 focus:ring-1 focus:ring-accent/60" />
              </label>
            )}
            {problem && <p className="text-[13px] text-red-300">{problem}</p>}
            <div className="mt-auto flex items-center gap-2.5 pt-2">
              <button onClick={onClose} className="h-9 rounded-full bg-ink-hi/[0.08] px-4 text-[13.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.14]">
                {T("Cancel")}
              </button>
              <span className="flex-1" />
              <button onClick={() => void showCode()} className="h-9 rounded-full bg-white px-4 text-[13.5px] font-bold text-black">
                {primary}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-[26px]">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-dim">{T("Pair a device · step 2 of 2")}</span>
            {newDevice ? (
              <>
                <h2 className="font-display text-[24px] font-black leading-[1.15] tracking-tight text-ink-hi">{T("{device} is paired", { device: newDevice.name })}</h2>
                <p className="text-[14px] leading-snug text-ink-hi/85">
                  {newDevice.pending ? T("It's choosing its profile now: what comes together is shown there before it joins.") : newDevice.own ? T("It's your device: your playlists and liked songs are on it now.") : T("It has a profile of its own. You'll see each other at home.")}
                </p>
                <div className="mt-auto flex justify-end pt-2">
                  <button
                    onClick={() => {
                      void refreshHome();
                      onClose();
                    }}
                    className="h-9 rounded-full bg-white px-4 text-[13.5px] font-bold text-black"
                  >
                    {T("Done")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 className="font-display text-[24px] font-black leading-[1.15] tracking-tight text-ink-hi">{mode === "service" ? T("The code for {name}", { name: name.trim() || T("the other person") }) : T("Type this code on the device")}</h2>
                <div className="my-2 rounded-2xl bg-ink-hi/[0.06] py-6 text-center font-mono text-[44px] font-black tracking-[0.25em] text-ink-hi">{code ? `${code.slice(0, 3)} ${code.slice(3)}` : "··· ···"}</div>
                <p className="text-[13.5px] leading-snug text-ink-hi/85">
                  {mode === "service"
                    ? T("On their device, signed in to Jellyfin with their own account: the round picture at the top right, then “Join a home …”.")
                    : T("On the phone: Settings, then “Connect to a computer”. It finds this computer and asks for the code.")}
                </p>
                <p className="text-[12.5px] text-ink-dim">{left > 0 ? T("The code works for {minutes}:{seconds} more", { minutes: Math.floor(left / 60), seconds: String(left % 60).padStart(2, "0") }) : T("The code ran out.")}</p>
                <div className="mt-auto flex items-center gap-2.5 pt-2">
                  <button onClick={() => setStep("choose")} className="h-9 rounded-full bg-ink-hi/[0.08] px-4 text-[13.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.14]">
                    {T("Back")}
                  </button>
                  <span className="flex-1" />
                  {left === 0 && (
                    <button onClick={() => void showCode()} className="h-9 rounded-full bg-white px-4 text-[13.5px] font-bold text-black">
                      {T("New code")}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
        <div className="flex flex-col border-t border-ink-hi/[0.08] bg-ink-hi/[0.035] p-[26px] md:border-l md:border-t-0">
          <span className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-ink-dim">{T("What it looks like afterwards")}</span>
          {mode === "old-service" ? (
            <>
              <p className="text-[14px] leading-snug text-ink-hi/85">{T("Your sync service doesn't know profiles yet. Updating it brings them, in its folder on the server:")}</p>
              <code className="mt-2 block rounded-xl bg-black/40 px-3 py-2 font-mono text-[12.5px] text-ink-hi">{SYNC_UPDATE_COMMAND}</code>
              <p className="mt-3 text-[13px] leading-snug text-ink-dim">{T("A device of yours needs nothing else: signed in to Jellyfin with your account, it's yours.")}</p>
            </>
          ) : choice === "same" ? (
            <>
              <div className="mb-3 flex items-center gap-3">
                <Avatar profile={own} size={36} />
                <span className="text-[13.5px] text-ink-hi/85">{T("Everything comes together in {name}'s profile", { name: own.name })}</span>
              </div>
              <Row label={T("Playlists")} value={T("{count} here", { count: n(playlists) })} note={T("Come together with the device's; two of the same name stay two, with where they're from")} />
              <Row label={T("Liked songs")} value={T("{count} here", { count: n(likes) })} note={T("A song both liked counts once")} />
              <Row label={T("History")} value={plays === null ? "…" : T("{count} plays here", { count: n(plays) })} note={T("Replay counts all of them")} />
              <Row label={T("Songs")} value={T("{count} here", { count: n(songs) })} note={T("Stay where they are; the other device plays them from here")} />
              <p className="mt-3 text-[12.5px] leading-snug text-ink-dim">
                {mode === "service" ? T("Sign in to Jellyfin on the device with the same account: no code needed.") : T("The device shows both sides' numbers before it joins.")}
              </p>
            </>
          ) : (
            <>
              <div className="mb-3 flex items-center gap-2">
                <Avatar profile={own} size={36} />
                <Avatar profile={{ name: name.trim() || "?", color: "#2dd4bf" }} size={36} />
              </div>
              <Row label={T("Stays apart")} value={T("Liked songs, playlists, history")} note={T("Each person's Replay counts their own listening")} />
              <Row label={T("You both see")} value={T("Who plays what")} note={T("And each other's playlists, to play and to copy")} />
              <Row label={T("Changes")} value={T("Only your own")} note={T("Nobody changes another person's lists")} />
              <div className="mt-4 flex items-center gap-3 rounded-xl bg-ink-hi/[0.05] p-3 text-[12.5px] leading-snug text-ink-dim">
                <Laptop className="h-4 w-4 shrink-0" />
                <Smartphone className="-ml-2 h-4 w-4 shrink-0" />
                <span>{mode === "service" ? T("They sign in to Jellyfin with their own account on their device.") : T("Their device pairs with this computer the way a phone of yours would.")}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
