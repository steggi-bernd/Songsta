// The sync service runs the apps' own queue rules, from a file made of them: it has to be the present ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import { roomRules, written } from "../scripts/room-rules.mjs";

test("sync-server/queue-rules.mjs is made from the present rules (node scripts/room-rules.mjs)", async () => {
  assert.equal(written() === (await roomRules()), true, "the rules changed: run node scripts/room-rules.mjs");
});

test("the service's rules need nothing but themselves", () => {
  assert.doesNotMatch(written(), /^\s*import\s/m);
});
