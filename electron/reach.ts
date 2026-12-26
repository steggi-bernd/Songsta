/**
 * Whether a folder can be reached, asked so that nothing waits for the answer: a network share that is away
 * takes Windows up to 21 seconds to say so, and asked the plain way (fs.statSync) the whole app stands still
 * for as long, music included. Music folders are asked for every 15 seconds while one is away.
 */
import * as fs from "fs";
import * as path from "path";
import { isUnderPath } from "./local-paths";

/** A folder that hasn't answered by then counts as away; a disk that has to wake up is there at the next look. */
const PATIENCE_MS = 3000;
/** Questions still hanging: each keeps one of the system's four workers for files busy, and a playing song needs one. */
const MOST_HANGING = 2;

const asked = new Map<string, { answer: Promise<boolean>; since: number }>();
const known = new Map<string, boolean>();
const listeners = new Set<(dir: string) => void>();

function note(dir: string, there: boolean): void {
  const back = there && known.get(dir) === false;
  known.set(dir, there);
  if (back) for (const tell of listeners) tell(dir);
}

/** Whether the folder is there, within three seconds. */
export function reachable(dir: string): Promise<boolean> {
  let question = asked.get(dir);
  if (!question) {
    const root = path.parse(dir).root;
    const hanging = [...asked].filter(([, q]) => Date.now() - q.since >= PATIENCE_MS);
    // Its drive or share is still being waited for, or too many are: it stays away until they have answered.
    if ((root !== "/" && hanging.some(([d]) => path.parse(d).root === root)) || (hanging.length >= MOST_HANGING && known.get(dir) === false)) {
      note(dir, false);
      return Promise.resolve(false);
    }
    const answer = fs.promises
      .stat(dir)
      .then((s) => s.isDirectory(), () => false)
      .then((there) => {
        asked.delete(dir);
        note(dir, there);
        return there;
      });
    question = { answer, since: Date.now() };
    asked.set(dir, question);
  }
  const { answer, since } = question;
  return new Promise((resolve) => {
    const late = setTimeout(() => {
      note(dir, false);
      resolve(false);
    }, Math.max(0, since + PATIENCE_MS - Date.now()));
    void answer.then((there) => {
      clearTimeout(late);
      resolve(there);
    });
  });
}

/** Whether this file lies in a folder that was away at the last look: opening it would hold the app up. */
export function knownAway(file: string): boolean {
  for (const [dir, there] of known) if (!there && isUnderPath(file, dir)) return true;
  return false;
}

/** Told when a folder that was away is there again. */
export function whenBack(tell: (dir: string) => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}
