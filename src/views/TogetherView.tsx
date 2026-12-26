/**
 * Listening together with another person at home (mockup D5, B3's mixes reached from the profile menu):
 * "Your mix", one song of each of you in turn from your liked songs, in flowing order; "You both like",
 * songs liked by both or liked by one and much played by the other; and their playlists to copy. Only
 * songs this computer can play go into the mixes (docs/GERAETEPROFILE-KONZEPT.md, step 6).
 *
 * param: the other person's profile id.
 */
import { useEffect, useMemo, useState } from "react";
import { Copy, Play } from "lucide-react";
import { Artwork } from "../components/primitives";
import { Avatar } from "../components/ProfileButton";
import { coversOf } from "../lib/coversOf";
import { flowOrder } from "../lib/flowOrder";
import { T } from "../lib/i18n";
import { bothLike, inTurn, presenceOf } from "../lib/profiles";
import { toWireTrack, type WireTrack } from "../lib/playlistSync";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { copyPlaylist, loadOther, ownProfile, playsHere, songHere, useProfiles } from "../stores/profiles";
import { soundOf } from "../stores/sound";
import { useUI } from "../stores/ui";
import type { Track } from "../types";

export function TogetherView({ param }: { param: string }) {
  const id = param;
  // Not at home (any more): nothing of theirs to show, kept or not.
  const gone = useProfiles((s) => !!s.home && !s.home.profiles.some((p) => p.id === id && !p.self));
  const kept = useProfiles((s) => s.others[id]);
  const other = gone ? undefined : kept;
  const homeProfile = useProfiles((s) => s.home?.profiles.find((p) => p.id === id));
  const own = useProfiles((s) => s.own) ?? ownProfile();
  const liked = useLibrary((s) => s.liked);
  const navigate = useUI((s) => s.navigate);
  const [myTop, setMyTop] = useState<WireTrack[]>([]);

  useEffect(() => {
    if (!other || Date.now() - other.at > 60_000) void loadOther(id);
    let alive = true;
    void window.bytune
      ?.statsSummary?.("year")
      .then((s: { topPlayed?: { id: string; title: string; artist: string }[] }) => {
        if (alive) setMyTop((s?.topPlayed ?? []).map((t) => ({ id: t.id, title: t.title, artist: t.artist, duration: 0 })));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // "Your mix": one each in turn, songs this computer plays, then put in flowing order.
  const mix = useMemo<Track[]>(() => {
    if (!other) return [];
    const mine = liked.map((t) => toWireTrack(t));
    const turns = inTurn(mine, other.likes, playsHere, 40).map(songHere);
    return flowOrder(turns.map((t) => ({ item: t, facts: soundOf(t), artist: t.artist })), { arc: true });
  }, [other, liked]);
  const both = useMemo<WireTrack[]>(() => (other ? bothLike(liked.map((t) => toWireTrack(t)), other.likes, other.played.top, myTop).filter(playsHere) : []), [other, liked, myTop]);

  if (!other) return <div className="pt-10 text-[14px] text-ink-dim">{gone ? T("Their profile can't be reached right now") : T("Loading…")}</div>;
  const them = other.profile;
  const presence = homeProfile ? presenceOf(homeProfile) : null;
  const play = (tracks: Track[], at = 0): void => {
    if (!tracks.length) return;
    usePlayer.getState().playQueue(tracks, at);
  };
  const covers = coversOf(mix, 3);

  return (
    <div className="pb-6 pt-3" style={{ background: `linear-gradient(180deg, ${them.color}22, transparent 340px)` }}>
      <div className="flex items-center gap-6">
        <span className="flex shrink-0 items-center">
          <Avatar profile={own} size={92} />
          <Avatar profile={them} size={92} className="-ml-5 ring-4 ring-[rgb(var(--surface))]" />
        </span>
        <div className="min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">{T("Two profiles")}</span>
          <h1 className="mt-1 break-words font-display text-[52px] font-black leading-none tracking-[-0.045em] text-ink-hi">{T("{you} and {name}", { you: own.name, name: them.name })}</h1>
          <span className="mt-2 block text-[13px] text-ink-dim">
            {presence ? `${presence.line} · ` : ""}
            {T("Each keeps their own playlists")}
          </span>
        </div>
      </div>

      <div className="mt-8 grid gap-5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))" }}>
        <div className="flex min-h-[280px] flex-col rounded-2xl p-5 text-[#0b0b0d]" style={{ background: `linear-gradient(135deg, ${own.color}, ${them.color})` }}>
          <span className="text-[11px] font-black uppercase tracking-[0.14em]">{T("Your mix")}</span>
          <b className="mt-2 font-display text-[30px] font-black leading-[1.05] tracking-tight">{T("In turn from your liked songs")}</b>
          <span className="mt-2 text-[13.5px] font-semibold">{mix.length ? T("{count} songs · one of yours, one of {name}'s", { count: mix.length, name: them.name }) : T("No liked songs that play here yet")}</span>
          <div className="mt-auto flex items-end gap-2.5 pt-4">
            {covers.map((c, i) => (
              <Artwork key={i} src={c} className="h-[54px] w-[54px]" rounded="rounded-md" />
            ))}
            <span className="flex-1" />
            <button onClick={() => play(mix)} disabled={!mix.length} aria-label={T("Play your mix")} className="grid h-14 w-14 place-items-center rounded-full bg-[#0b0b0d] text-white transition-transform hover:scale-105 disabled:opacity-40">
              <Play className="h-6 w-6 fill-current" />
            </button>
          </div>
        </div>

        <div className="flex min-h-[280px] flex-col rounded-2xl border border-ink-hi/[0.08] bg-ink-hi/[0.04] p-4">
          <span className="px-1 text-[11px] font-black uppercase tracking-[0.14em] text-ink-dim">{T("You both like · {count}", { count: both.length })}</span>
          {both.length ? (
            <div className="mt-2">
              {both.slice(0, 6).map((t, i) => {
                const song = songHere(t);
                return (
                  <button key={t.id} onClick={() => play(both.map(songHere), i)} className="flex w-full items-center gap-3 rounded-lg px-1 py-1.5 text-left hover:bg-ink-hi/[0.06]">
                    <Artwork src={song.thumb} className="h-10 w-10 shrink-0" rounded="rounded" iconClassName="w-4 h-4" />
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-[14px] font-semibold text-ink-hi">{t.title}</b>
                      <small className="block truncate text-[12px] text-ink-dim">{t.artist}</small>
                    </span>
                    <span className="flex shrink-0">
                      <Avatar profile={own} size={20} />
                      <Avatar profile={them} size={20} className="-ml-1.5" />
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="mt-3 px-1 text-[13px] leading-snug text-ink-dim">{T("Nothing yet: a song you both like, or that one of you plays a lot and the other likes, shows here.")}</p>
          )}
        </div>

        <div className="flex min-h-[280px] flex-col rounded-2xl border border-ink-hi/[0.08] bg-ink-hi/[0.04] p-4">
          <span className="px-1 text-[11px] font-black uppercase tracking-[0.14em] text-ink-dim">{T("{name}'s playlists", { name: them.name })}</span>
          <div className="mt-2">
            {other.playlists.slice(0, 5).map((p) => {
              const cover = p.cover || p.tracks.slice(0, 8).map((t) => songHere(t).thumb).find(Boolean) || "";
              return (
                <div key={p.id} className="flex items-center gap-3 rounded-lg px-1 py-1.5 hover:bg-ink-hi/[0.06]">
                  <button onClick={() => navigate({ name: "profile", param: `${id}:${p.id}` })} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <Artwork src={cover} className="h-10 w-10 shrink-0" rounded="rounded" iconClassName="w-4 h-4" />
                    <span className="min-w-0">
                      <b className="block truncate text-[14px] font-semibold text-ink-hi">{p.name}</b>
                      <small className="block truncate text-[12px] text-ink-dim">{T("{count} songs", { count: p.tracks.length })}</small>
                    </span>
                  </button>
                  <button onClick={() => copyPlaylist(p, them)} className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-ink-hi/[0.08] px-3 text-[12.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.14]">
                    <Copy className="h-3.5 w-3.5" />
                    {T("Copy")}
                  </button>
                </div>
              );
            })}
            {!other.playlists.length && <p className="mt-1 px-1 text-[13px] text-ink-dim">{T("{name} has no playlists yet.", { name: them.name })}</p>}
          </div>
          <p className="mt-auto px-1 pt-3 text-[12px] leading-snug text-ink-dim">{T("A copy is yours; the original stays with {name}.", { name: them.name })}</p>
        </div>
      </div>
    </div>
  );
}
