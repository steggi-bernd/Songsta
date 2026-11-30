/**
 * Profile protection on the desktop (mockup A on the canvas page "Profil-Schutz", the user's pick of
 * 2026-11-30, without a time limit: "wenn jemand dem anderen im heimnetz zugang auf den eigenen account
 * gibt, soll er den zugang auch behalten, außer der profil eigentümer entzieht dem gerät den zugang").
 *
 * - In this person's profile dialog: a password of their own, "others may change my playlists", the read
 *   lock, and the devices that were given the password, each to take back.
 * - At somebody else's: their password asked before a change (or before looking, with their read lock),
 *   and the card that says their lists are theirs alone.
 * The service decides who may what (sync-server/server.mjs); these only ask and show.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, Lock, Pencil, Search, X } from "lucide-react";
import { T, textLocale } from "../lib/i18n";
import { MIN_PASSWORD, type ProfileDoc } from "../lib/profiles";
import { loadProtection, setPassword, setProtection, takeBackAccess, unlockProfile, useProfiles } from "../stores/profiles";
import { useUI } from "../stores/ui";
import { Avatar } from "./ProfileButton";
import { Switch } from "./SettingsChrome";

// In the interface's language: a German sentence gets "30. Nov. 2026", not "Nov 30, 2026".
const fmtDay = (at: number): string => (at ? new Date(at).toLocaleDateString(textLocale(), { day: "numeric", month: "short", year: "numeric" }) : "");

function SmallDialog({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div
      className="fixed inset-0 z-[120] grid place-items-center animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[3px]" aria-hidden />
      <div role="dialog" aria-modal="true" aria-label={label} className="relative max-h-[calc(100vh-64px)] overflow-y-auto rounded-2xl glass-strong p-6 animate-pop-in" style={{ width: "min(440px, calc(100vw - 48px))" }}>
        <button onClick={onClose} title={T("Close")} aria-label={T("Close")} className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full text-ink-dim transition-colors hover:text-ink-hi">
          <X className="h-4 w-4" />
        </button>
        {children}
      </div>
    </div>,
    document.body
  );
}

/** A password field: dots, with an eye to show what was typed. */
function PasswordField({ value, onChange, onEnter, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; onEnter?: () => void; placeholder: string; autoFocus?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="flex h-11 items-center gap-2 rounded-xl bg-ink-hi/[0.07] px-3 ring-1 ring-ink-hi/[0.12] focus-within:ring-accent/70">
      <Lock className="h-4 w-4 shrink-0 text-ink-dim" />
      <input
        autoFocus={autoFocus}
        type={shown ? "text" : "password"}
        value={value}
        maxLength={200}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onEnter?.();
        }}
        className="min-w-0 flex-1 bg-transparent text-[15px] text-ink-hi outline-none placeholder:text-ink-dim"
      />
      <button type="button" onClick={() => setShown((s) => !s)} title={shown ? T("Hide") : T("Show")} aria-label={shown ? T("Hide") : T("Show")} className="grid h-7 w-7 place-items-center rounded-full text-ink-dim hover:text-ink-hi">
        {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

/** A password set, changed or taken away. */
function PasswordDialog({ hasPassword, onClose }: { hasPassword: boolean; onClose: () => void }) {
  const [first, setFirst] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (password: string | null): Promise<void> => {
    if (password !== null && password.length < MIN_PASSWORD) return setProblem(T("At least {count} characters", { count: MIN_PASSWORD }));
    if (password !== null && password !== again) return setProblem(T("The two don't match"));
    setBusy(true);
    const result = await setPassword(password);
    setBusy(false);
    if (result === "ok") {
      useUI.getState().toast(password === null ? T("Password taken away") : T("Password saved"), "success");
      onClose();
    } else setProblem(result === "short" ? T("At least {count} characters", { count: MIN_PASSWORD }) : T("The sync service can't be reached right now."));
  };
  return (
    <SmallDialog label={hasPassword ? T("Change your password") : T("Set a password")} onClose={onClose}>
      <h2 className="font-display text-[20px] font-black tracking-tight text-ink-hi">{hasPassword ? T("Change your password") : T("Set a password")}</h2>
      <p className="mt-2 text-[13px] leading-snug text-ink-dim">{T("Whoever you give it to may change your playlists on their device, and look at them if you shut them, until you take that back here.")}</p>
      <div className="mt-4 flex flex-col gap-2.5">
        <PasswordField autoFocus value={first} onChange={(v) => (setFirst(v), setProblem(""))} placeholder={T("New password")} />
        <PasswordField value={again} onChange={(v) => (setAgain(v), setProblem(""))} onEnter={() => void save(first)} placeholder={T("The same again")} />
      </div>
      {problem && <p className="mt-2 text-[13px] text-red-300">{problem}</p>}
      <div className="mt-5 flex items-center gap-2">
        {hasPassword && (
          <button onClick={() => void save(null)} disabled={busy} className="h-9 rounded-full px-3 text-[13px] font-bold text-red-300 hover:bg-red-400/10 disabled:opacity-50">
            {T("Take the password away")}
          </button>
        )}
        <span className="flex-1" />
        <button onClick={onClose} className="h-9 rounded-full bg-ink-hi/[0.08] px-4 text-[13.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.14]">
          {T("Cancel")}
        </button>
        <button onClick={() => void save(first)} disabled={busy || !first} className="h-9 rounded-full bg-white px-4 text-[13.5px] font-bold text-black disabled:opacity-50">
          {T("Save")}
        </button>
      </div>
    </SmallDialog>
  );
}

function Row({ icon: Icon, tone, avatar, title, sub, action }: { icon?: typeof Lock; tone?: string; avatar?: Pick<ProfileDoc, "name" | "color"> | null; title: string; sub: string; action: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-t border-ink-hi/[0.06] px-3 py-3 first:border-t-0">
      {avatar ? <Avatar profile={avatar} size={34} /> : Icon ? <span className={`grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] ${tone}`}><Icon className="h-4 w-4" /></span> : null}
      <span className="min-w-0 flex-1">
        <b className="block text-[14px] font-semibold leading-snug text-ink-hi">{title}</b>
        <small className="mt-0.5 block text-[12.5px] leading-snug text-ink-dim">{sub}</small>
      </span>
      <span className="shrink-0">{action}</span>
    </div>
  );
}

/** The protection part of this person's profile dialog. */
export function ProtectionSection() {
  const view = useProfiles((s) => s.protection);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void loadProtection();
  }, []);
  const change = async (next: { readLock?: boolean; othersEdit?: boolean }): Promise<void> => {
    setBusy(true);
    const ok = await setProtection(next);
    setBusy(false);
    if (!ok) useUI.getState().toast(T("The sync service can't be reached right now."), "error");
  };
  if (!view) return null;
  const pill = "h-[30px] rounded-full bg-ink-hi/[0.08] px-3 text-[12.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.14]";
  return (
    <>
      <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-dim">{T("Protection")}</p>
      <div className="mt-2 overflow-hidden rounded-xl bg-ink-hi/[0.04]">
        <Row
          icon={Lock}
          tone="bg-amber-400/[0.14] text-amber-200"
          title={T("Password")}
          sub={view.password ? T("Set on {date}. Only your own devices can change it.", { date: fmtDay(view.setAt) }) : view.broken ? T("The sync service couldn't read it: set it again to open your lists.") : T("None yet: others at home look at your playlists and play from them, and change nothing.")}
          action={
            <button onClick={() => setAsking(true)} className={pill}>
              {view.password ? T("Change") : T("Set")}
            </button>
          }
        />
        <Row
          icon={Pencil}
          tone="bg-teal-300/[0.14] text-teal-200"
          title={T("Others may change my playlists without a password")}
          sub={view.readLock ? T("Not while your lists are shut.") : T("For everybody at home. Off until you switch it on yourself.")}
          action={<Switch checked={view.othersEdit && !view.readLock} disabled={busy || view.readLock} onChange={(on) => void change({ othersEdit: on })} label={T("Others may change my playlists without a password")} />}
        />
        <Row
          icon={EyeOff}
          tone="bg-violet-400/[0.16] text-violet-200"
          title={T("Show playlists and history only with the password")}
          sub={view.password ? T("Your songs stay findable for everybody in search.") : T("Needs a password first.")}
          action={<Switch checked={view.readLock} disabled={busy || !view.password} onChange={(on) => void change({ readLock: on })} label={T("Show playlists and history only with the password")} />}
        />
      </div>
      {view.grants.length > 0 && (
        <>
          <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-dim">{T("Devices with access")}</p>
          <div className="mt-2 overflow-hidden rounded-xl bg-ink-hi/[0.04]">
            {view.grants.map((g) => (
              <Row
                key={g.id}
                avatar={g.profile ?? { name: g.name, color: "#6b6b70" }}
                title={g.name}
                sub={g.profile ? T("{name} · since {date}", { name: g.profile.name, date: fmtDay(g.at) }) : T("Since {date}", { date: fmtDay(g.at) })}
                action={
                  <button
                    onClick={() =>
                      void takeBackAccess(g.id).then((ok) => {
                        if (ok) useUI.getState().toast(T("{device} has no access any more", { device: g.name }), "success");
                      })
                    }
                    className={pill}
                  >
                    {T("Take back")}
                  </button>
                }
              />
            ))}
          </div>
        </>
      )}
      {asking && <PasswordDialog hasPassword={view.password} onClose={() => setAsking(false)} />}
    </>
  );
}

/** Somebody else's password, asked before a change of theirs or a look through their read lock. */
export function UnlockDialog({ id, owner, purpose, onDone, onClose }: { id: string; owner: Pick<ProfileDoc, "name" | "color">; purpose: string; onDone: () => void; onClose: () => void }) {
  const [password, setPw] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (): Promise<void> => {
    if (!password) return;
    setBusy(true);
    const result = await unlockProfile(id, password);
    setBusy(false);
    if (result.ok) {
      onDone();
      onClose();
      return;
    }
    setPw("");
    setProblem(
      result.why === "wrong"
        ? result.tries
          ? T("That's not {name}'s password. {count} tries left.", { name: owner.name, count: result.tries })
          : T("That's not {name}'s password.", { name: owner.name })
        : result.why === "paused"
          ? T("Too many wrong passwords: try again in a few minutes.")
          : result.why === "none"
            ? T("{name} hasn't set a password.", { name: owner.name })
            : T("The sync service can't be reached right now.")
    );
  };
  return (
    <SmallDialog label={T("{name}'s password", { name: owner.name })} onClose={onClose}>
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="relative">
          <Avatar profile={owner} size={64} />
          <span className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border-2 border-[#1c1c1f] bg-[#1c1c1f] text-amber-300">
            <Lock className="h-3.5 w-3.5" />
          </span>
        </span>
        <span className="mt-2 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-dim">{purpose}</span>
        <h2 className="font-display text-[22px] font-black tracking-tight text-ink-hi">{T("{name}'s password", { name: owner.name })}</h2>
        <p className="max-w-[340px] text-[13px] leading-snug text-ink-dim">{T("Only {name} changes their lists. With their password this computer may, until {name} takes that back.", { name: owner.name })}</p>
      </div>
      <div className="mt-4">
        <PasswordField autoFocus value={password} onChange={(v) => (setPw(v), setProblem(""))} onEnter={() => void go()} placeholder={T("{name}'s password", { name: owner.name })} />
      </div>
      {problem && <p className="mt-2 text-[13px] text-red-300">{problem}</p>}
      <div className="mt-5 flex gap-2">
        <button onClick={onClose} className="h-10 flex-1 rounded-full bg-ink-hi/[0.08] text-[13.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.14]">
          {T("Cancel")}
        </button>
        <button onClick={() => void go()} disabled={busy || !password} className="h-10 flex-1 rounded-full bg-white text-[13.5px] font-bold text-black disabled:opacity-50">
          {T("Unlock")}
        </button>
      </div>
      <p className="mt-4 border-t border-ink-hi/[0.08] pt-3 text-[12.5px] leading-snug text-ink-dim">{T("No password? Copy the playlist to yours and change it there; theirs stays as it is.")}</p>
    </SmallDialog>
  );
}

/** Somebody's lists shut to this computer (their read lock): who it is, and their password to look. */
export function LockCard({ id, owner }: { id: string; owner: Pick<ProfileDoc, "name" | "color"> }) {
  const [password, setPw] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (): Promise<void> => {
    if (!password) return;
    setBusy(true);
    const result = await unlockProfile(id, password);
    setBusy(false);
    if (result.ok) return;
    setPw("");
    setProblem(
      result.why === "wrong"
        ? result.tries
          ? T("That's not {name}'s password. {count} tries left.", { name: owner.name, count: result.tries })
          : T("That's not {name}'s password.", { name: owner.name })
        : result.why === "paused"
          ? T("Too many wrong passwords: try again in a few minutes.")
          : T("The sync service can't be reached right now.")
    );
  };
  return (
    <div className="mx-auto max-w-[440px] pt-14">
      <div className="flex flex-col items-center gap-3.5 rounded-[22px] border border-ink-hi/[0.09] bg-ink-hi/[0.04] px-9 py-8 text-center">
        <span className="relative">
          <Avatar profile={owner} size={104} />
          <span className="absolute -bottom-1 -right-1 grid h-10 w-10 place-items-center rounded-full border-2 border-[#0d0d0f] bg-[#1c1c1f] text-amber-300">
            <Lock className="h-4 w-4" />
          </span>
        </span>
        <h2 className="font-display text-[24px] font-black leading-tight tracking-tight text-ink-hi">{T("{name} keeps their playlists and history to themselves", { name: owner.name })}</h2>
        <p className="max-w-[360px] text-[13px] leading-snug text-ink-dim">{T("With their password this computer may look at them and change them, until {name} takes that back.", { name: owner.name })}</p>
        <div className="mt-1 w-full">
          <PasswordField value={password} onChange={(v) => (setPw(v), setProblem(""))} onEnter={() => void go()} placeholder={T("{name}'s password", { name: owner.name })} />
        </div>
        {problem && <p className="text-[13px] text-red-300">{problem}</p>}
        <button onClick={() => void go()} disabled={busy || !password} className="h-11 w-full rounded-full bg-white text-[14px] font-bold text-black disabled:opacity-50">
          {T("Open")}
        </button>
      </div>
      <div className="mt-4 flex items-start gap-3 rounded-xl border border-ink-hi/[0.08] bg-ink-hi/[0.04] px-4 py-3 text-[13px] leading-snug text-ink-dim">
        <Search className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{T("Their songs you still find in search and play. Only their lists and what they played are theirs alone.")}</span>
      </div>
    </div>
  );
}
