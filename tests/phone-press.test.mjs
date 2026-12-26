/** A press on the phone counts where the finger came down, whatever has moved under it since (mobile/src/pressFix.ts). */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({ entryPoints: ["mobile/src/pressFix.ts"], bundle: true, format: "cjs", write: false, platform: "node", external: ["react-native/*"] });
const RN = "mobile/node_modules/react-native/Libraries/Pressability/Pressability.js";

/** The app's fix over a stand-in for React Native's class, whose layout still has the button where it was before the list rolled. */
function fixed(Pressability) {
  const module = { exports: {} };
  const need = createRequire(import.meta.url);
  new Function("module", "exports", "require", outputFiles[0].text)(module, module.exports, (name) => (name.startsWith("react-native/") ? { default: Pressability } : need(name)));
  return module.exports;
}
class Stale {
  _isTouchWithinResponderRegion(touch, region) {
    return touch.pageX > region.left - 20 && touch.pageX < region.right + 20 && touch.pageY > region.top - 20 && touch.pageY < region.bottom + 30;
  }
}
// The tabs stood 41 dp further down before the head went up with its list.
const before = { left: 130, right: 250, top: 190, bottom: 222 };

test("a finger that trembles on a button the layout has elsewhere stays on it", () => {
  class Press extends Stale {}
  const { installPressFix } = fixed(Press);
  const press = new Press();
  press._touchActivatePosition = { pageX: 160, pageY: 152 };
  assert.equal(press._isTouchWithinResponderRegion({ pageX: 161, pageY: 153 }, before), false, "as React Native has it, the press is lost");
  installPressFix();
  assert.equal(press._isTouchWithinResponderRegion({ pageX: 161, pageY: 153 }, before), true);
  assert.equal(press._isTouchWithinResponderRegion({ pageX: 160, pageY: 172 }, before), true, "as far as React Native lets a finger stray over the edge");
});

test("a finger drawn away still leaves the button", () => {
  class Press extends Stale {}
  fixed(Press).installPressFix();
  const press = new Press();
  press._touchActivatePosition = { pageX: 160, pageY: 200 };
  assert.equal(press._isTouchWithinResponderRegion({ pageX: 240, pageY: 205 }, before), true, "far off, and still on it by the layout");
  assert.equal(press._isTouchWithinResponderRegion({ pageX: 160, pageY: 320 }, before), false);
  press._touchActivatePosition = null;
  assert.equal(press._isTouchWithinResponderRegion({ pageX: 160, pageY: 320 }, before), false, "no press begun: only the layout counts");
});

test("installed once, and without the function it changes nothing", () => {
  class Press extends Stale {}
  const { installPressFix } = fixed(Press);
  installPressFix();
  const first = Press.prototype._isTouchWithinResponderRegion;
  installPressFix();
  assert.equal(Press.prototype._isTouchWithinResponderRegion, first);
  class Other {}
  fixed(Other).installPressFix();
  assert.equal("_isTouchWithinResponderRegion" in Other.prototype, false);
  fixed(undefined).installPressFix();
});

// The fix leans on three names inside React Native. A new version that renames one would quietly bring the lost taps back.
test("React Native still has what the fix leans on", { skip: !existsSync(RN) && "the phone app's packages aren't installed" }, () => {
  const source = readFileSync(RN, "utf8");
  assert.match(source, /export default class Pressability/);
  assert.match(source, /this\._isTouchWithinResponderRegion\(touch, responderRegion\)/);
  assert.match(source, /this\._touchActivatePosition = \{pageX, pageY\}/);
  const offsets = /DEFAULT_PRESS_RECT_OFFSETS = \{([^}]*)\}/.exec(source)?.[1] ?? "";
  assert.equal(Math.min(...[...offsets.matchAll(/: (\d+)/g)].map((m) => Number(m[1]))), fixed(undefined).NEAR);
});
