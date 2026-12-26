/**
 * What was kept on the disk joins the app's own state again. The file may be damaged, or somebody's hands were in
 * it: a single entry that isn't a song took the whole window down, and did so again at every start. So a field of
 * another kind than the app's own is left out, and song lists let go of what isn't a song.
 */
import type { Track } from "../types";

const kindOf = (value: unknown): string => (Array.isArray(value) ? "list" : value === null ? "nothing" : typeof value);

/** The kept fields that fit the app's own state. One the app starts without (null) takes whatever was kept. */
export function savedState<S extends object>(kept: unknown, own: S): Partial<S> {
  if (kindOf(kept) !== "object") return {};
  return Object.fromEntries(
    Object.entries(kept as object).filter(([name, value]) => {
      const mine = kindOf(own[name as keyof S]);
      return mine === "undefined" || mine === "nothing" || mine === kindOf(value);
    })
  ) as Partial<S>;
}

/** For a store without rules of its own about what comes back. */
export const takeBack = <S extends object>(kept: unknown, own: S): S => ({ ...own, ...savedState(kept, own) });

/** Only entries that have these fields, each a text. */
export const withTexts = <E extends object>(list: unknown, ...fields: (keyof E & string)[]): E[] =>
  (Array.isArray(list) ? list : []).filter((entry): entry is E => kindOf(entry) === "object" && fields.every((name) => typeof (entry as E)[name] === "string"));

const text = (value: unknown): string => (typeof value === "string" ? value : "");
/** What has an id is a song: one without its title or artist keeps its place, the library may know it by its id. */
export const onlySongs = (list: unknown): Track[] =>
  withTexts<Track>(list, "id").map((song) =>
    typeof song.title === "string" && typeof song.artist === "string" ? song : { ...song, title: text(song.title), artist: text(song.artist) }
  );
