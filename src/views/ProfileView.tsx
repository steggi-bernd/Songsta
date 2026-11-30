/**
 * Another person's world while visiting (mockup D4: A's strip and "Back to you", C's colour all over):
 * their picture and name, their liked songs and playlists as cards, what they played last. A playlist
 * opens here too, to play and to copy: nothing of theirs changes. A heart likes the song for this person,
 * and what plays counts in this person's own history. Songs this computer can't play (only on their
 * phone) are shown dimmed.
 *
 * param: their profile's id; "<id>:liked" or "<id>:<playlist id>" for one of their lists.
 */
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, GripVertical, Heart, Lock, Pencil, Play, Plus, Search, Unlock, X } from "lucide-react";
import { Artwork } from "../components/primitives";
import { Avatar } from "../components/ProfileButton";
import { LockCard, UnlockDialog } from "../components/ProtectionParts";
import { fmtTime } from "../lib/format";
import { T } from "../lib/i18n";
import { matchesQuery } from "../lib/libraryCore";
import { presenceOf, type HomeProfile, type PlaylistEdit, type SeenTrack } from "../lib/profiles";
import { toWireTrack, type WirePlaylist, type WireTrack } from "../lib/playlistSync";
import { useCatalog } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { changeTheirPlaylist, copyPlaylist, giveBackAccess, loadOther, playsHere, songHere, useProfiles, visitProfile } from "../stores/profiles";
import { useUI } from "../stores/ui";

/** A list's picture: its own, or the cover of one of its first songs this computer has. */
const coverOf = (list: { cover?: string; tracks: WireTrack[] }): string =>
  list.cover ||
  list.tracks
    .slice(0, 12)
    .map((t) => songHere(t).thumb)
    .find(Boolean) ||
  "";

/** Their songs as this computer plays them, the ones it can, from the one clicked on. */
function playFrom(list: WireTrack[], at: number): void {
  const playable = list.filter(playsHere);
  if (!playable.length) {
    useUI.getState().toast(T("These songs can't be played on this computer"), "info");
    return;
  }
  const start = Math.max(0, playable.indexOf(list[at]));
  usePlayer.getState().playQueue(playable.map(songHere), start);
}

function SongRows({ tracks }: { tracks: SeenTrack[] }) {
  const liked = useLibrary((s) => s.liked);
  const likedIds = useMemo(() => new Set(liked.map((t) => t.id)), [liked]);
  const currentId = usePlayer((s) => s.queue[s.index]?.id ?? null);
  return (
    <div className="mt-3">
      {tracks.map((t, i) => {
        const here = playsHere(t);
        const song = songHere(t);
        const isLiked = likedIds.has(song.id);
        const playing = currentId === song.id;
        return (
          <div key={`${t.id}-${i}`} className={`group grid grid-cols-[28px_minmax(0,1.6fr)_minmax(0,1.1fr)_40px_52px] items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-ink-hi/[0.06] ${here ? "" : "opacity-45"}`}>
            <span className={`text-right text-[13px] tabular-nums ${playing ? "text-accent" : "text-ink-dim"}`}>{i + 1}</span>
            <button onClick={() => playFrom(tracks, i)} disabled={!here} className="flex min-w-0 items-center gap-3 text-left disabled:cursor-default" title={here ? T("Play") : T("Only on their device")}>
              <Artwork src={song.thumb || t.thumb} className="h-10 w-10 shrink-0" rounded="rounded" iconClassName="w-4 h-4" />
              <span className="min-w-0">
                <b className={`block truncate text-[14px] font-semibold ${playing ? "text-accent" : "text-ink-hi"}`}>{t.title}</b>
                <small className="block truncate text-[12.5px] text-ink-dim">{here ? t.artist : T("{artist} · only on their device", { artist: t.artist })}</small>
              </span>
            </button>
            <span className="truncate text-[13px] text-ink-dim">{t.album ?? ""}</span>
            <button
              onClick={() => {
                useLibrary.getState().toggleLike(song);
                useUI.getState().toast(isLiked ? T("Taken out of your Liked Songs") : T("In your Liked Songs"), "success");
              }}
              title={isLiked ? T("In your Liked Songs") : T("Like it for you")}
              aria-label={isLiked ? T("In your Liked Songs") : T("Like it for you")}
              className={`grid h-8 w-8 place-items-center rounded-full transition-opacity ${isLiked ? "text-accent" : "text-ink-dim opacity-0 group-hover:opacity-100 hover:text-ink-hi"}`}
            >
              <Heart className={`h-4 w-4 ${isLiked ? "fill-current" : ""}`} />
            </button>
            <span className="text-right text-[13px] tabular-nums text-ink-dim">{t.duration ? fmtTime(t.duration) : ""}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Their playlist with its songs to move, take out and add, and its name to change (mockup A3): only on a
 * device they gave their password, or when they let everybody at home. Each change goes to their document
 * at once; their devices show it.
 */
function EditRows({ id, list }: { id: string; list: WirePlaylist }) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const tracks = useCatalog((s) => s.tracks);
  const change = (edit: PlaylistEdit): void => {
    void changeTheirPlaylist(id, list.id, edit).then((result) => {
      if (result === "denied") useUI.getState().toast(T("You may not change this list any more"), "warning");
      else if (result === "gone") useUI.getState().toast(T("This list isn't there any more"), "warning");
      else if (result === "failed") useUI.getState().toast(T("The sync service can't be reached right now."), "error");
    });
  };
  const moveTo = (from: number, to: number): void => {
    if (from === to) return;
    const ids = list.tracks.map((t) => t.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    change({ order: ids });
  };
  // Their list names songs as their device knows them (a phone's server id, say): what's in it already is found
  // by the song here it stands for, as well as by its own id.
  const inList = new Set(list.tracks.flatMap((t) => [t.id, songHere(t).id]));
  const found = query.trim() ? tracks.filter((t) => !inList.has(t.id) && matchesQuery(t, query)).slice(0, 8) : [];
  return (
    <div className="mt-3">
      {list.tracks.map((t, i) => {
        const song = songHere(t);
        return (
          <div
            key={`${t.id}-${i}`}
            draggable
            onDragStart={(e) => {
              setDragFrom(i);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              if (dragFrom === null) return;
              e.preventDefault();
              setOver(i);
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom !== null) moveTo(dragFrom, i);
              setDragFrom(null);
              setOver(null);
            }}
            className={`grid grid-cols-[22px_28px_minmax(0,1.6fr)_minmax(0,1.1fr)_52px_32px] items-center gap-3 rounded-lg px-2 py-1.5 ${over === i && dragFrom !== null && dragFrom !== i ? "bg-amber-300/[0.1] shadow-[inset_0_2px_0_rgba(251,191,36,0.8)]" : "hover:bg-ink-hi/[0.06]"} ${dragFrom === i ? "opacity-50" : ""}`}
          >
            <GripVertical className="h-4 w-4 cursor-grab text-ink-dim" aria-hidden />
            <span className="text-right text-[13px] tabular-nums text-ink-dim">{i + 1}</span>
            <span className="flex min-w-0 items-center gap-3">
              <Artwork src={song.thumb || (t as SeenTrack).thumb} className="h-10 w-10 shrink-0" rounded="rounded" iconClassName="w-4 h-4" />
              <span className="min-w-0">
                <b className="block truncate text-[14px] font-semibold text-ink-hi">{t.title}</b>
                <small className="block truncate text-[12.5px] text-ink-dim">{t.artist}</small>
              </span>
            </span>
            <span className="truncate text-[13px] text-ink-dim">{t.album ?? ""}</span>
            <span className="text-right text-[13px] tabular-nums text-ink-dim">{t.duration ? fmtTime(t.duration) : ""}</span>
            <button onClick={() => change({ remove: [t.id] })} title={T("Take it out of this list")} aria-label={T("Take it out of this list")} className="grid h-7 w-7 place-items-center rounded-full bg-ink-hi/[0.08] text-ink-hi hover:bg-red-400/20">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
      <div className="mt-5 max-w-[560px]">
        <div className="flex h-10 items-center gap-2 rounded-full bg-ink-hi/[0.07] px-4 ring-1 ring-ink-hi/[0.1] focus-within:ring-accent/60">
          <Search className="h-4 w-4 shrink-0 text-ink-dim" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={T("Add songs: search your library")} className="min-w-0 flex-1 bg-transparent text-[14px] text-ink-hi outline-none placeholder:text-ink-dim" />
        </div>
        {found.map((t) => (
          <div key={t.id} className="mt-1 flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-ink-hi/[0.06]">
            <Artwork src={t.thumb} className="h-9 w-9 shrink-0" rounded="rounded" iconClassName="w-4 h-4" />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[13.5px] font-semibold text-ink-hi">{t.title}</b>
              <small className="block truncate text-[12px] text-ink-dim">{t.artist}</small>
            </span>
            <button onClick={() => change({ add: [toWireTrack(t)] })} title={T("Add to this list")} aria-label={T("Add to this list")} className="grid h-8 w-8 place-items-center rounded-full bg-ink-hi/[0.08] text-ink-hi hover:bg-ink-hi/[0.16]">
              <Plus className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function ListPage({ id, owner, list, liked, access }: { id: string; owner: { name: string; color: string }; list: WirePlaylist; liked: boolean; access?: HomeProfile }) {
  const cover = coverOf(list);
  const playable = list.tracks.filter(playsHere).length;
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState(list.name);
  useEffect(() => setName(list.name), [list.name]);
  // Their liked songs are theirs to change; a playlist, with their password or their leave (profile protection).
  const editable = !liked && !!access?.editable;
  const askable = !liked && !editable && !!access?.protected;
  useEffect(() => {
    if (!editable) setEditing(false);
  }, [editable]);
  const rename = (): void => {
    const next = name.trim();
    if (!next || next === list.name) return setName(list.name);
    void changeTheirPlaylist(id, list.id, { name: next }).then((result) => {
      if (result !== "ok") {
        setName(list.name);
        useUI.getState().toast(result === "denied" ? T("You may not change this list any more") : T("The sync service can't be reached right now."), "warning");
      }
    });
  };
  return (
    <div className="pb-6 pt-3">
      {editing && (
        <div className="mb-5 flex items-center gap-3 rounded-xl bg-amber-300/[0.13] px-4 py-2.5 text-[13.5px] text-amber-100">
          <Unlock className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 leading-snug">{T("You may change {name}'s playlists. {name} sees every change.", { name: owner.name })}</span>
          {access?.granted && (
            <button
              onClick={() => {
                setEditing(false);
                void giveBackAccess(id);
              }}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-ink-hi/[0.1] px-3 font-bold text-ink-hi hover:bg-ink-hi/[0.16]"
            >
              <Lock className="h-3.5 w-3.5" />
              {T("Give access back")}
            </button>
          )}
        </div>
      )}
      <div className="flex items-end gap-6">
        {liked ? (
          <span className="grid h-[150px] w-[150px] shrink-0 place-items-center rounded-xl text-[#0b0b0d] shadow-[0_18px_40px_rgba(0,0,0,.5)]" style={{ background: `linear-gradient(135deg, ${owner.color}, ${owner.color}99)` }}>
            <Heart className="h-14 w-14 fill-current" />
          </span>
        ) : (
          <Artwork src={cover} className="h-[150px] w-[150px] shrink-0 shadow-[0_18px_40px_rgba(0,0,0,.5)]" rounded="rounded-xl" iconClassName="w-10 h-10" />
        )}
        <div className="min-w-0 flex-1">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">{T("Playlist · {name}'s", { name: owner.name })}</span>
          {editing ? (
            <input
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
              onBlur={rename}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setName(list.name);
              }}
              aria-label={T("The list's name")}
              className="mt-1 w-full rounded-xl bg-ink-hi/[0.06] px-2 font-display text-[44px] font-black leading-tight tracking-[-0.04em] text-ink-hi outline-none ring-1 ring-ink-hi/[0.12] focus:ring-amber-300/70"
            />
          ) : (
            <h1 className="mt-1 break-words font-display text-[52px] font-black leading-none tracking-[-0.045em] text-ink-hi">{list.name}</h1>
          )}
          <span className="mt-2 block text-[13px] text-ink-dim">
            {T("{count} songs", { count: list.tracks.length })}
            {playable < list.tracks.length ? ` · ${T("{count} play here", { count: playable })}` : ""}
          </span>
        </div>
      </div>
      <div className="mt-6 flex items-center gap-3">
        <button onClick={() => playFrom(list.tracks, 0)} disabled={!playable} aria-label={T("Play")} className="grid h-14 w-14 place-items-center rounded-full bg-accent text-black transition-transform hover:scale-105 disabled:opacity-40">
          <Play className="h-6 w-6 fill-current" />
        </button>
        <button onClick={() => copyPlaylist(list, owner)} className="flex h-10 items-center gap-2 rounded-full bg-ink-hi/[0.08] px-4 text-[13.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.14]">
          <Copy className="h-4 w-4" />
          {T("Copy to your playlists")}
        </button>
        <span className="flex-1" />
        {editable || askable ? (
          <button
            onClick={() => (editing ? setEditing(false) : editable ? setEditing(true) : setAsking(true))}
            className={`flex h-10 items-center gap-2 rounded-full px-4 text-[13.5px] font-bold ${editing ? "bg-white text-black" : "bg-ink-hi/[0.08] text-ink-hi hover:bg-ink-hi/[0.14]"}`}
          >
            {editing ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
            {editing ? T("Done") : T("Edit")}
          </button>
        ) : (
          !liked && (
            <span className="flex h-8 items-center gap-1.5 rounded-full bg-ink-hi/[0.08] px-3 text-[12.5px] font-bold text-ink-hi/80" title={T("{name} hasn't set a password, nor let others change their lists.", { name: owner.name })}>
              <Lock className="h-3.5 w-3.5" />
              {T("Only to look at")}
            </span>
          )
        )}
      </div>
      {editing ? <EditRows id={id} list={list} /> : <SongRows tracks={list.tracks} />}
      {asking && <UnlockDialog id={id} owner={owner} purpose={T("Change “{name}”", { name: list.name })} onDone={() => setEditing(true)} onClose={() => setAsking(false)} />}
    </div>
  );
}

export function ProfileView({ param }: { param: string }) {
  const [id, part] = param.split(":");
  const other = useProfiles((s) => s.others[id]);
  const guest = useProfiles((s) => s.guest);
  const homeProfile = useProfiles((s) => s.home?.profiles.find((p) => p.id === id));
  // Not at home (any more): nothing of theirs to show, kept or not.
  const gone = useProfiles((s) => !!s.home && !s.home.profiles.some((p) => p.id === id && !p.self));
  const navigate = useUI((s) => s.navigate);

  // Opened by a link while not visiting: visiting starts. Lists older than a minute come again.
  useEffect(() => {
    if (guest !== id) void visitProfile(id);
    else if (!other || Date.now() - other.at > 60_000) void loadOther(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  // Their lists were shut to this computer and aren't any more (they switched their read lock off): what was
  // taken away comes again.
  const reopened = !gone && !!other && !other.at && !!homeProfile && !homeProfile.locked;
  useEffect(() => {
    if (reopened) void loadOther(id);
  }, [reopened, id]);

  if (gone) return <div className="pt-10 text-[14px] text-ink-dim">{T("Their profile can't be reached right now")}</div>;
  // Their read lock: who it is, and their password to look (mockup A4).
  if (homeProfile?.locked) return <LockCard id={id} owner={homeProfile.profile} />;
  if (!other) return <div className="pt-10 text-[14px] text-ink-dim">{T("Loading…")}</div>;
  const owner = other.profile;
  if (part === "liked") return <ListPage id={id} owner={owner} liked list={{ id: "liked", name: T("{name}'s Liked Songs", { name: owner.name }), tracks: other.likes, createdAt: 0 }} access={homeProfile} />;
  if (part) {
    const list = other.playlists.find((p) => p.id === part);
    if (list) return <ListPage id={id} owner={owner} list={list} liked={false} access={homeProfile} />;
  }
  const presence = homeProfile ? presenceOf(homeProfile) : null;
  return (
    <div className="pb-6 pt-3">
      <div className="flex items-center gap-7">
        <Avatar profile={owner} size={132} className="shadow-[0_24px_60px_rgba(0,0,0,.45)]" />
        <div className="min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">{T("Profile")}</span>
          <h1 className="mt-1 break-words font-display text-[64px] font-black leading-none tracking-[-0.05em] text-ink-hi">{owner.name}</h1>
          <span className="mt-3 flex flex-wrap items-center gap-x-1.5 text-[13px] text-ink-dim">
            {presence && (
              <>
                <span className={`inline-block h-2 w-2 rounded-full ${presence.playing ? "bg-emerald-400" : presence.around ? "bg-ink-hi/40" : "bg-ink-hi/15"}`} />
                <span>{presence.line}</span>
                <span>·</span>
              </>
            )}
            <span>{T("{count} playlists", { count: other.playlists.length })}</span>
            <span>·</span>
            <span>{T("{count} liked songs", { count: other.likes.length })}</span>
          </span>
        </div>
      </div>

      <h2 className="mb-3 mt-10 font-display text-[21px] font-extrabold tracking-tight text-ink-hi">{T("Playlists")}</h2>
      <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))" }}>
        <button onClick={() => navigate({ name: "profile", param: `${id}:liked` })} className="flex min-w-0 flex-col gap-1.5 text-left">
          <span className="grid aspect-square w-full place-items-center rounded-lg text-[#0b0b0d]" style={{ background: `linear-gradient(135deg, ${owner.color}, ${owner.color}99)` }}>
            <Heart className="h-11 w-11 fill-current" />
          </span>
          <b className="truncate text-[14px] font-bold text-ink-hi">{T("{name}'s Liked Songs", { name: owner.name })}</b>
          <small className="truncate text-[12.5px] text-ink-dim">{T("{count} songs", { count: other.likes.length })}</small>
        </button>
        {other.playlists.map((p) => (
          <button key={p.id} onClick={() => navigate({ name: "profile", param: `${id}:${p.id}` })} className="flex min-w-0 flex-col gap-1.5 text-left">
            <Artwork src={coverOf(p)} className="aspect-square w-full" rounded="rounded-lg" iconClassName="w-8 h-8" />
            <b className="truncate text-[14px] font-bold text-ink-hi">{p.name}</b>
            <small className="truncate text-[12.5px] text-ink-dim">{T("{count} songs", { count: p.tracks.length })}</small>
          </button>
        ))}
      </div>

      {other.played.recent.length > 0 && (
        <>
          <h2 className="mb-1 mt-10 font-display text-[21px] font-extrabold tracking-tight text-ink-hi">{T("Lately with {name}", { name: owner.name })}</h2>
          <SongRows tracks={other.played.recent.slice(0, 8)} />
        </>
      )}
    </div>
  );
}
