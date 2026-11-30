/**
 * Songs that live on another device of the person (mockup D3, profiles 2026-11-28: "Ein Profil: wo jeder
 * Song liegt, was übersprungen wird"): a phone's own file in the computer's Liked Songs, a computer's own
 * file in the phone's. What a list says about one, and the list's filters: all, what plays now, what's
 * only there. Pure, one copy for the desktop and the phone.
 */
import { T, textLocale } from "./i18n";

/** The other device as the sync says it: its name, whether it's around, when it was last heard of. */
export interface OtherDevice {
  name: string;
  around: boolean;
  seenAt: number;
}

/** "Pixel 8 · away since 14:20", "Only on Pixel 8", "From Pixel 8": a song of the other device's, in a list. */
export function elsewhereLine(device: OtherDevice | null, playable: boolean, now = Date.now()): string {
  if (!device) return T("On another device");
  if (playable) return T("From {device}", { device: device.name });
  if (device.around) return T("Only on {device}", { device: device.name });
  const seen = new Date(device.seenAt);
  const sameDay = seen.toDateString() === new Date(now).toDateString();
  const time = sameDay ? seen.toLocaleTimeString(textLocale(), { hour: "2-digit", minute: "2-digit" }) : seen.toLocaleDateString(textLocale(), { day: "numeric", month: "short" });
  return T("{device} · away since {time}", { device: device.name, time });
}

export type PlaceFilter = "all" | "playable" | "elsewhere";

/** A list through one of the filters: everything, what can play now, or what's only on the other device. */
export function byPlace<T>(list: readonly T[], filter: PlaceFilter, playable: (t: T) => boolean, elsewhere: (t: T) => boolean): T[] {
  if (filter === "playable") return list.filter(playable);
  if (filter === "elsewhere") return list.filter(elsewhere);
  return [...list];
}

/** The filters' words, with how many each lets through. */
export function placeFilterLabels<T>(list: readonly T[], playable: (t: T) => boolean, elsewhere: (t: T) => boolean, device: string): Record<PlaceFilter, string> {
  return {
    all: T("All · {count}", { count: list.length }),
    playable: T("Playable · {count}", { count: list.filter(playable).length }),
    elsewhere: T("Only on {device} · {count}", { device, count: list.filter(elsewhere).length }),
  };
}

/**
 * Liked Songs with the ones only another device of the person has among them (mockup D3): the songs liked
 * here stay as they stand, in their order, and each of the others comes right after the song it follows in
 * the order all devices share (before the first of them when it leads). For showing only: nothing of it
 * becomes a like here.
 */
export function withLikesElsewhere<T extends { id: string }>(liked: readonly T[], order: readonly T[], keyOf: (id: string) => string, elsewhere: (t: T) => boolean): T[] {
  const mine = new Set(liked.map((t) => keyOf(t.id)));
  const after = new Map<string | null, T[]>();
  const taken = new Set<string>();
  let anchor: string | null = null;
  for (const t of order) {
    const key = keyOf(t.id);
    if (mine.has(key)) {
      anchor = key;
      continue;
    }
    if (taken.has(key) || !elsewhere(t)) continue;
    taken.add(key);
    after.set(anchor, [...(after.get(anchor) ?? []), t]);
  }
  if (!taken.size) return [...liked];
  const shared = new Set(order.map((t) => keyOf(t.id)));
  const out: T[] = [];
  let leading = after.get(null) ?? [];
  for (const t of liked) {
    const key = keyOf(t.id);
    if (leading.length && shared.has(key)) {
      out.push(...leading);
      leading = [];
    }
    out.push(t);
    const next = after.get(key);
    if (next) {
      out.push(...next);
      after.delete(key);
    }
  }
  return [...out, ...leading];
}
