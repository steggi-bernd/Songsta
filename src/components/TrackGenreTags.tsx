import { genreProfileOf, useAlbumGenres } from "../lib/albumGenres";
import { soundTags } from "../lib/genreProfile";
import { T } from "../lib/i18n";
import { openGenreEditor } from "../stores/genreEditor";
import { soundOf, useSound } from "../stores/sound";
import type { Track } from "../types";

const origin = { user: "Your choice", track: "Track metadata", siblings: "Other tracks on this album", musicbrainz: "MusicBrainz", wikidata: "Wikidata" };

/**
 * A song's genres in Klingt wie: what they are and why. Choosing them by hand, with suggestions from the tags,
 * the album, close genres and the sound, happens in the genre editor (components/SongGenreEditor.tsx, 2026-12-05).
 */
export function TrackGenreTags({ track }: { track: Track; recording?: Track; indexed?: boolean }) {
  const profiles = useAlbumGenres(s => s.profiles);
  const profile = genreProfileOf(track, profiles);
  const sound = useSound(s => soundOf(track, s.facts));
  const tags = soundTags(track.year, sound);
  const btn = "text-sm font-semibold text-accent hover:underline";
  return <div className="space-y-2 border-t border-ink-hi/10 pt-3">
    <h3 className="text-sm font-bold">{T("Genres and tags")}</h3>
    <div className="text-sm">{profile.ranked.map(g => g.name).join(" · ") || T("Genre uncertain")}</div>
    {tags.length > 0 && <div className="text-sm text-ink-dim">{tags.map(tag => T(tag)).join(" · ")}</div>}
    <details className="text-sm text-ink-dim">
      <summary className="cursor-pointer">{T("Why this genre?")}</summary>
      <ul className="mt-1">{profile.ranked.map(g => <li key={g.id}><strong>{g.name}</strong>{" · "}
        {g.evidence.map(e => T(origin[e.source]) + " (“" + e.raw + "”)").join(" + ")}</li>)}</ul>
      {profile.unmapped.length > 0 && <p>{T("Unmapped file tags")} · {profile.unmapped.join(" · ")}</p>}
    </details>
    <button className={btn} onClick={() => openGenreEditor([track])}>{T("Edit genres…")}</button>
  </div>;
}
