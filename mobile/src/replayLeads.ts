/** Which story opened Replay on the last days (src/lib/replayLead.ts) and which slides it had (src/lib/replayPool.ts), remembered on this phone: tomorrow others do. */
import { leadToday, windowId, type LeadKind, type LeadStory, type LeadsShown } from "../../src/lib/replayLead";
import { chooseSlides, type SlideChoice, type SlidesShown } from "../../src/lib/replayPool";
import type { ReplayWindow, RollingPeriod, RollingSummary } from "../../src/lib/replayWindow";
import { readJson, writeJson } from "./storage";

const FILE = "replay-stories.json";
const SLIDES_FILE = "replay-slides.json";
let shown: Partial<Record<RollingPeriod, LeadsShown>> = {};
let slides: Partial<Record<RollingPeriod, SlidesShown>> = {};
const kept = (saved: unknown): saved is object => !!saved && typeof saved === "object" && !Array.isArray(saved);
void readJson<typeof shown>(FILE).then((saved) => {
  if (kept(saved)) shown = { ...saved, ...shown };
});
void readJson<typeof slides>(SLIDES_FILE).then((saved) => {
  if (kept(saved)) slides = { ...saved, ...slides };
});

/** Where today's story stands in the list. */
export function storyOfToday(w: ReplayWindow, stories: readonly LeadStory[]): number {
  const list = shown[w.period];
  const next = leadToday(stories, Array.isArray(list) ? list : [], windowId(w));
  if (next.shown !== list) {
    shown = { ...shown, [w.period]: next.shown };
    writeJson(FILE, shown);
  }
  return next.first;
}

/** Today's slides out of the ones there could be; a stretch gone by has the same ones every day. */
export function slidesOfToday(s: RollingSummary, pool: readonly SlideChoice[], opening?: LeadKind): ReturnType<typeof chooseSlides> {
  const { period, back } = s.window;
  const list = slides[period];
  const chosen = chooseSlides(pool, { period, totalMs: s.totalMs, today: windowId(s.window), shown: back === 0 && Array.isArray(list) ? list : [], opening });
  if (back === 0 && chosen.shown !== list) {
    slides = { ...slides, [period]: chosen.shown };
    writeJson(SLIDES_FILE, slides);
  }
  return chosen;
}
