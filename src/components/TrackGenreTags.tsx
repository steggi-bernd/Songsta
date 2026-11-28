import { useState } from "react";
import type { AcousticGenre } from "../../electron/acoustic-genre";
import { genreProfileOf, useAlbumGenres } from "../lib/albumGenres";
import { genreTerm, soundTags } from "../lib/genreProfile";
import { T } from "../lib/i18n";
import { useCatalog, versionsOf } from "../stores/catalog";
import { useGenreEdits } from "../stores/genreEdits";
import { soundOf, useSound } from "../stores/sound";
import type { Track } from "../types";

const origin = { user: "Your choice", track: "Track metadata", siblings: "Other tracks on this album", musicbrainz: "MusicBrainz", wikidata: "Wikidata" };

export function TrackGenreTags({ track, recording, indexed }: { track: Track; recording?: Track; indexed: boolean }) {
  const profiles = useAlbumGenres(s => s.profiles);
  const profile = genreProfileOf(track, profiles);
  const sound = useSound(s => soundOf(track, s.facts));
  const byId = useCatalog(s => s.byId);
  const edits = useGenreEdits(s => s.setGenres);
  const copies = versionsOf(track);
  const tags = soundTags(track.year, sound);
  const [suggestion, setSuggestion] = useState<AcousticGenre | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [input, setInput] = useState("");
  const manual = profile.ranked.some(g => g.evidence.some(e => e.source === "user"));
  const btn = "text-sm font-semibold text-accent hover:underline disabled:text-ink-dim";
  function save(ids: string[] | null) {
    edits(copies.map(t => t.id), ids);
    setSuggestion(undefined);
    setError("");
    setInput("");
  }
  async function predict() {
    if (!recording || !window.bytune) return;
    setBusy(true);
    setError("");
    try { setSuggestion(await window.bytune.acousticGenre(recording.id)); }
    catch { setError(T("Could not compare this song.")); }
    finally { setBusy(false); }
  }
  return <div className="space-y-2 border-t border-ink-hi/10 pt-3">
    <h3 className="text-sm font-bold">{T("Genres and tags")}</h3>
    <div className="text-sm">{profile.ranked.map(g => g.name).join(" · ") || T("Genre uncertain")}</div>
    {tags.length > 0 && <div className="text-sm text-ink-dim">{tags.map(tag => T(tag)).join(" · ")}</div>}
    <details className="text-sm text-ink-dim">
      <summary className="cursor-pointer">{T("Why this genre?")}</summary>
      <ul className="mt-1">{profile.ranked.map(g => <li key={g.id}><strong>{g.name}</strong>{" · "}
        {g.evidence.map(e => T(origin[e.source]) + " (“" + e.raw + "”)").join(" + ")}</li>)}</ul>
      {profile.unmapped.length > 0 && <p>{T("Unmapped file tags")} · {profile.unmapped.join(" · ")}</p>}
      <form className="mt-2 flex flex-wrap gap-2" onSubmit={e => {
        e.preventDefault();
        const labels = input.split(";").map(s => genreTerm(s.trim()));
        if (!labels.length || labels.length > 5 || labels.some(l => !l)) { setError(T("Enter up to five known genres, separated by semicolons.")); return; }
        save([...new Set(labels.map(l => l!.id))]);
      }}>
        <input className="rounded bg-ink-hi/10 px-2 py-1" aria-label={T("Your genres")} placeholder={T("Your genres")} value={input}
          onChange={e => setInput(e.target.value)} maxLength={300} />
        <button className={btn} disabled={!input.trim()}>{T("Save genres")}</button>
        {manual && <button className={btn} type="button" onClick={() => save(null)}>{T("Use automatic genres")}</button>}
      </form>
    </details>
    {recording && <button className={btn} disabled={busy || !indexed} onClick={() => void predict()}>{busy ? T("Comparing recordings…") : T("Suggest genre from audio")}</button>}
    {suggestion && <div className="text-sm"><strong>{suggestion.name}</strong> · {T("Similar tagged recordings")}
      <ul>{suggestion.examples.map(id => { const t = byId.get(id); return t && <li key={id}>{t.artist} · {t.title}</li>; })}</ul>
      <button className={btn} onClick={() => save([suggestion.id, ...profile.ranked.filter(g => g.id !== suggestion.id).map(g => g.id)].slice(0, 5))}>{T("Apply suggestion")}</button>
    </div>}
    {suggestion === null && <p className="text-sm text-ink-dim">{T("Too little agreement among indexed recordings by different artists.")}</p>}
    {error && <p role="status">{error}</p>}
  </div>;
}
