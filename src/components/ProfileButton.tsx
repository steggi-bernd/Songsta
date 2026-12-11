/**
 * The profile button at the top right (mockup D1, the user's pick of 2026-11-23: "die profile sollen nicht
 * in der bibliothek leiste links sein sondern wie in 3c oben rechts"): this person's round picture, and a
 * small arrow once others share the home. Its menu: this person with "Edit", the others with what they
 * play (each opens their world, D4), listening together (D5), pairing a device (D2) and, with a sync
 * service that makes homes by code, joining one. While visiting somebody it says "At Lea's".
 *
 * Also here: the strip that says whose world this is while visiting (from mockup A), and the small dialogs
 * for editing the profile and joining a home.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronRight, Link2, Lock, LogIn, Undo2, Users, X } from "lucide-react";
import { T } from "../lib/i18n";
import { initialOf, othersAtHome, presenceOf, PROFILE_COLORS, type ProfileDoc } from "../lib/profiles";
import { leaveGuest, ownProfile, refreshHome, saveOwnProfile, useProfiles, visitProfile } from "../stores/profiles";
import { useUI } from "../stores/ui";
import { PairDialog } from "./PairDialog";
import { DraftPicture, pictureFrom, ProfilePictureField, type PictureDraft } from "./ProfilePicture";
import { ProtectionSection } from "./ProtectionParts";

/** A person's round picture: their initial on their colour. */
export function Avatar({ profile, size, className = "" }: { profile: Pick<ProfileDoc, "name" | "color" | "picture">; size: number; className?: string }) {
  // A picture of its own (2026-12-04): round, with the profile's colour as a thin ring.
  if (profile.picture)
    return (
      <img
        aria-hidden
        alt=""
        src={profile.picture}
        className={`shrink-0 rounded-full object-cover ${className}`}
        style={{ width: size, height: size, boxShadow: `0 0 0 ${size >= 48 ? 2 : 1.5}px ${profile.color}` }}
      />
    );
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full font-black text-[#0b0b0d] ${className}`}
      style={{ width: size, height: size, background: profile.color, fontSize: Math.round(size * 0.44) }}
    >
      {initialOf(profile.name)}
    </span>
  );
}

function Dialog({ label, onClose, width = 420, children }: { label: string; onClose: () => void; width?: number; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div
      className="fixed inset-0 z-[115] grid place-items-center animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[3px]" aria-hidden />
      <div role="dialog" aria-modal="true" aria-label={label} className="relative max-h-[calc(100vh-64px)] overflow-y-auto rounded-2xl glass-strong p-5 animate-pop-in" style={{ width: `min(${width}px, calc(100vw - 48px))` }}>
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 font-display text-lg font-bold tracking-tight text-ink-hi">{label}</h2>
          <button onClick={onClose} title={T("Close")} aria-label={T("Close")} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-dim transition-colors hover:text-ink-hi">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

/** Name and colour of this person's profile. */
export function EditProfileDialog({ onClose }: { onClose: () => void }) {
  const own = ownProfile();
  const [name, setName] = useState(own.name);
  const [color, setColor] = useState(own.color);
  // A picture being cut, "remove", or null for the one there is (the user's pick A, 2026-12-04).
  const [draft, setDraft] = useState<PictureDraft | "remove" | null>(null);
  // A service that keeps passwords: the protection part below (mockup A1, 2026-11-30).
  const protects = useProfiles((s) => s.protects);
  const save = async (): Promise<void> => {
    let picture: string | null | undefined;
    if (draft === "remove") picture = null;
    else if (draft) {
      try {
        picture = await pictureFrom(draft);
      } catch {
        useUI.getState().toast(T("That picture can't be read"), "error");
        return;
      }
    }
    void saveOwnProfile({ name, color, picture });
    onClose();
  };
  return (
    <Dialog label={T("Your profile")} onClose={onClose} width={protects ? 560 : 460}>
      <div className="mt-4 flex items-center gap-4">
        {draft && draft !== "remove" ? (
          <DraftPicture draft={draft} size={64} ring={color} />
        ) : (
          <Avatar profile={{ name: name || own.name, color, picture: draft === "remove" ? undefined : own.picture }} size={64} />
        )}
        <label className="min-w-0 flex-1">
          <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-dim">{T("Name")}</span>
          <input
            autoFocus
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
            }}
            className="mt-1 h-10 w-full rounded-xl bg-ink-hi/[0.08] px-3 text-[15px] text-ink-hi outline-none focus:ring-1 focus:ring-accent/60"
          />
        </label>
      </div>
      <ProfilePictureField current={own.picture} onDraft={setDraft} />
      <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-dim">
        {T("Colour")} <span className="font-medium normal-case tracking-normal">· {T("for the ring, and without a photo")}</span>
      </p>
      <div className="mt-2 flex flex-wrap gap-2.5">
        {PROFILE_COLORS.map((c) => (
          <button
            key={c}
            onClick={() => setColor(c)}
            aria-label={c}
            aria-pressed={c === color}
            className="grid h-9 w-9 place-items-center rounded-full transition-transform hover:scale-105"
            style={{ background: c, boxShadow: c === color ? "0 0 0 2px #0d0d0f, 0 0 0 4px #fff" : undefined }}
          >
            {c === color && <Check className="h-4 w-4 text-[#0b0b0d]" />}
          </button>
        ))}
      </div>
      <p className="mt-4 text-[12.5px] leading-snug text-ink-dim">{T("Your other devices show the same name, picture and colour.")}</p>
      {protects && <ProtectionSection />}
      <div className="mt-5 flex justify-end gap-2">
        <button onClick={onClose} className="h-9 rounded-full bg-ink-hi/[0.08] px-4 text-[13.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.14]">
          {T("Cancel")}
        </button>
        <button onClick={() => void save()} disabled={!name.trim()} className="h-9 rounded-full bg-white px-4 text-[13.5px] font-bold text-black disabled:opacity-50">
          {T("Save")}
        </button>
      </div>
    </Dialog>
  );
}

/** A home's code, typed in here: this person joins whoever gave it (a sync service's homes). */
export function JoinHomeDialog({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "wrong" | "pause" | "failed">("idle");
  const join = async (): Promise<void> => {
    setState("busy");
    const res = await window.bytune?.homeSyncRequest("POST", "/v1/home/join", { code: code.replace(/\s+/g, "") }, 15_000).catch(() => null);
    if (res?.status === 200) {
      await refreshHome();
      useUI.getState().toast(T("You're in the home now"), "success");
      onClose();
    } else setState(res?.status === 403 ? "wrong" : res?.status === 429 ? "pause" : "failed");
  };
  return (
    <Dialog label={T("Join a home")} onClose={onClose}>
      <p className="mt-3 text-[13.5px] leading-snug text-ink-dim">{T("Somebody at home chose “Pair a device …” and “Somebody else”: type the code their screen shows.")}</p>
      <input
        autoFocus
        inputMode="numeric"
        value={code}
        maxLength={7}
        onChange={(e) => {
          setCode(e.target.value.replace(/[^\d ]/g, ""));
          setState("idle");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && code.replace(/\s/g, "").length === 6) void join();
        }}
        className="mt-4 h-14 w-full rounded-xl bg-ink-hi/[0.08] text-center font-mono text-[28px] tracking-[0.3em] text-ink-hi outline-none focus:ring-1 focus:ring-accent/60"
        placeholder="000000"
      />
      {state !== "idle" && state !== "busy" && (
        <p className="mt-2 text-[13px] text-red-300">{state === "wrong" ? T("That code isn't right, or it ran out.") : state === "pause" ? T("Too many wrong codes: try again in a few minutes.") : T("The sync service can't be reached right now.")}</p>
      )}
      <p className="mt-3 text-[12.5px] leading-snug text-ink-dim">{T("You see each other at home and can play and copy each other's playlists. Your own stay yours.")}</p>
      <div className="mt-5 flex justify-end">
        <button onClick={() => void join()} disabled={code.replace(/\s/g, "").length !== 6 || state === "busy"} className="h-9 rounded-full bg-white px-4 text-[13.5px] font-bold text-black disabled:opacity-50">
          {T("Join")}
        </button>
      </div>
    </Dialog>
  );
}

function MenuRow({ onClick, children, title }: { onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button onClick={onClick} title={title} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-ink-hi/[0.07]">
      {children}
    </button>
  );
}

/** The menu behind the profile button. */
function ProfileMenu({ onClose, onEdit, onPair, onJoin }: { onClose: () => void; onEdit: () => void; onPair: () => void; onJoin: () => void }) {
  const own = useProfiles((s) => s.own) ?? ownProfile();
  const home = useProfiles((s) => s.home);
  const supported = useProfiles((s) => s.supported);
  const guest = useProfiles((s) => s.guest);
  const navigate = useUI((s) => s.navigate);
  const others = othersAtHome(home);
  const [deviceName, setDeviceName] = useState("");
  useEffect(() => {
    void refreshHome();
    window.bytune
      ?.homeSyncInfo?.()
      .then((info) => setDeviceName(info.deviceName))
      .catch(() => undefined);
  }, []);
  const go = (fn: () => void): void => {
    onClose();
    fn();
  };
  return (
    <div className="absolute right-0 top-full z-50 mt-2 w-[340px] rounded-2xl glass-strong-solid p-3 shadow-float animate-pop-in" role="menu">
      <div className="flex items-center gap-3 px-1">
        <Avatar profile={own} size={48} />
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[16px] text-ink-hi">{own.name}</b>
          <small className="block truncate text-[12.5px] text-ink-dim">{deviceName ? T("{device} · this device", { device: deviceName }) : T("This device")}</small>
        </span>
        <button onClick={() => go(onEdit)} className="h-[30px] shrink-0 rounded-full bg-ink-hi/[0.08] px-3 text-[12.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.14]">
          {T("Edit")}
        </button>
      </div>
      {guest && (
        <MenuRow onClick={() => go(leaveGuest)}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink-hi/[0.08] text-ink-hi">
            <Undo2 className="h-4 w-4" />
          </span>
          <b className="text-[14px] text-ink-hi">{T("Back to you")}</b>
        </MenuRow>
      )}
      {others.length > 0 && (
        <>
          <div className="my-3 h-px bg-ink-hi/[0.08]" />
          <span className="px-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-dim">{T("At home")}</span>
          <div className="mt-1">
            {others.map((p) => {
              const presence = presenceOf(p);
              return (
                <MenuRow key={p.id} onClick={() => go(() => void visitProfile(p.id))} title={T("Visit {name}", { name: p.profile.name })}>
                  <span className="relative shrink-0">
                    <Avatar profile={p.profile} size={40} />
                    {p.locked && (
                      <span className="absolute -bottom-1 -right-1 grid h-[22px] w-[22px] place-items-center rounded-full border-2 border-[#1c1c1f] bg-[#1c1c1f] text-amber-300" title={T("Their lists are theirs alone")}>
                        <Lock className="h-3 w-3" />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[14px] text-ink-hi">{p.profile.name}</b>
                    <small className="flex items-center gap-1.5 truncate text-[12.5px] text-ink-dim">
                      <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${presence.playing ? "bg-emerald-400" : presence.around ? "bg-ink-hi/40" : "bg-ink-hi/15"}`} />
                      <span className="truncate">{p.locked ? T("{line} · shut", { line: presence.line }) : presence.line}</span>
                    </small>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim" />
                </MenuRow>
              );
            })}
            {others.map((p) => (
              <MenuRow key={`together-${p.id}`} onClick={() => go(() => navigate({ name: "together", param: p.id }))}>
                <span className="flex w-10 shrink-0 items-center">
                  <Avatar profile={own} size={26} />
                  <Avatar profile={p.profile} size={26} className="-ml-2 ring-2 ring-[#1c1c1f]" />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[14px] text-ink-hi">{others.length > 1 ? T("Listen with {name}", { name: p.profile.name }) : T("Listen together")}</b>
                  <small className="block truncate text-[12.5px] text-ink-dim">{T("Your mixes together")}</small>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim" />
              </MenuRow>
            ))}
          </div>
        </>
      )}
      <div className="my-3 h-px bg-ink-hi/[0.08]" />
      <MenuRow onClick={() => go(onPair)}>
        <Link2 className="ml-1 h-4 w-4 text-ink-hi" />
        <b className="text-[13.5px] text-ink-hi">{T("Pair a device …")}</b>
      </MenuRow>
      {supported && home?.invites && (
        <MenuRow onClick={() => go(onJoin)}>
          <LogIn className="ml-1 h-4 w-4 text-ink-hi" />
          <b className="text-[13.5px] text-ink-hi">{T("Join a home …")}</b>
        </MenuRow>
      )}
    </div>
  );
}

/** The round picture at the top right, and everything behind it. */
export function ProfileButton() {
  const own = useProfiles((s) => s.own) ?? ownProfile();
  const home = useProfiles((s) => s.home);
  const guest = useProfiles((s) => s.guest);
  const visited = useProfiles((s) => (s.guest ? s.others[s.guest]?.profile : undefined));
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<"edit" | "pair" | "join" | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const more = othersAtHome(home).length > 0;
  // Only once somebody else is at home, or while visiting (the user's wish, 2026-12-04): until then pairing
  // and joining a home start in Settings → Connections, as connecting always did (views/HomeProfilesSettings.tsx).
  const shown = more || !!guest || !!dialog;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!shown) return null;
  return (
    <div ref={ref} className="app-no-drag relative mr-1">
      <button
        onClick={() => setOpen((o) => !o)}
        title={guest && visited ? T("At {name}'s", { name: visited.name }) : T("Your profile")}
        aria-label={guest && visited ? T("At {name}'s", { name: visited.name }) : T("Your profile: {name}", { name: own.name })}
        aria-expanded={open}
        className={`flex h-9 items-center gap-1.5 rounded-full pl-1 transition-colors ${guest && visited ? "bg-accent/[0.16] pr-3 text-ink-hi" : more ? "bg-ink-hi/[0.08] pr-2 hover:bg-ink-hi/[0.14]" : "pr-1 hover:bg-ink-hi/[0.08]"}`}
      >
        <Avatar profile={guest && visited ? visited : own} size={28} />
        {guest && visited && <span className="text-[13px] font-bold">{T("At {name}'s", { name: visited.name })}</span>}
        {(more || guest) && <ChevronDown className="h-3.5 w-3.5 text-ink-hi/80" />}
      </button>
      {open && <ProfileMenu onClose={() => setOpen(false)} onEdit={() => setDialog("edit")} onPair={() => setDialog("pair")} onJoin={() => setDialog("join")} />}
      {dialog === "edit" && <EditProfileDialog onClose={() => setDialog(null)} />}
      {dialog === "pair" && <PairDialog onClose={() => setDialog(null)} />}
      {dialog === "join" && <JoinHomeDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

/** While visiting somebody: whose world this is, and the way back (mockup A's strip). */
export function GuestStrip() {
  const visited = useProfiles((s) => (s.guest ? s.others[s.guest]?.profile : undefined));
  // With their password or their leave, their playlists may change from here (profile protection).
  const editable = useProfiles((s) => !!s.guest && !!s.home?.profiles.find((p) => p.id === s.guest && !p.self)?.editable);
  if (!visited) return null;
  return (
    <div className="relative z-10 flex shrink-0 items-center gap-3 bg-accent/[0.16] px-5 py-2.5 text-[13.5px] text-ink-hi">
      <Users className="h-4 w-4 shrink-0 text-accent" />
      <span className="min-w-0 flex-1 leading-snug">
        {editable
          ? T("You're visiting {name}. What you play counts in your own history; what you change in their playlists, {name} sees.", { name: visited.name })
          : T("You're visiting {name}. What you play counts in your own history, and nothing of {name}'s changes.", { name: visited.name })}
      </span>
      <button onClick={leaveGuest} className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-ink-hi/[0.1] px-3 font-bold hover:bg-ink-hi/[0.16]">
        <Undo2 className="h-3.5 w-3.5" />
        {T("Back to you")}
      </button>
    </div>
  );
}
