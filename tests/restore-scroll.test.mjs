// A page gone back to stands where it was left (src/lib/restoreScroll.ts), also one that gets its songs a moment later.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({ entryPoints: [fileURLToPath(new URL("../src/lib/restoreScroll.ts", import.meta.url))], bundle: true, format: "esm", write: false });
const observers = new Set();
globalThis.ResizeObserver = class {
  constructor(fn) {
    this.fn = fn;
  }
  observe() {
    observers.add(this.fn);
  }
  disconnect() {
    observers.delete(this.fn);
  }
};
globalThis.window = Object.assign(new EventTarget(), { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout });
const { restoreScroll } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

/** A scroller 500 high; how tall its page is can be said. */
function box(tall) {
  let top = 0;
  const el = {
    tall,
    firstElementChild: {},
    get scrollTop() {
      return top;
    },
    set scrollTop(to) {
      top = Math.max(0, Math.min(to, this.tall - 500));
    },
    grow(to) {
      this.tall = to;
      for (const fn of [...observers]) fn();
    },
  };
  return el;
}

beforeEach(() => observers.clear());

test("a page that's long enough stands there at once, and nothing waits", () => {
  const el = box(9000);
  restoreScroll(el, 4000);
  assert.equal(el.scrollTop, 4000);
  assert.equal(observers.size, 0);
  restoreScroll(el, 0);
  assert.equal(el.scrollTop, 0);
  assert.equal(observers.size, 0);
});

test("one that gets its songs later is scrolled there as it grows, once", () => {
  const el = box(600);
  restoreScroll(el, 4000);
  assert.equal(el.scrollTop, 100);
  el.grow(3000);
  assert.equal(el.scrollTop, 2500, "as far as it goes by now");
  el.grow(20000);
  assert.equal(el.scrollTop, 4000);
  el.scrollTop = 7000;
  el.grow(21000);
  assert.equal(el.scrollTop, 7000, "there, it's let be");
});

test("somebody scrolling it, or another page opened, ends that", () => {
  const el = box(600);
  restoreScroll(el, 4000);
  window.dispatchEvent(new Event("wheel"));
  el.grow(20000);
  assert.equal(el.scrollTop, 100);
  const other = box(600);
  restoreScroll(other, 4000);
  restoreScroll(other, 0);
  other.grow(20000);
  assert.equal(other.scrollTop, 0);
  assert.equal(observers.size, 0);
  restoreScroll(null, 50);
});
