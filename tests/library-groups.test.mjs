// Groups that fold, as Discord folds servers (src/lib/libraryGroups.ts, one copy for both apps):
// the library's (albums and playlists) and Explore's own (albums, artists, genres).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({ entryPoints: [fileURLToPath(new URL("../src/lib/libraryGroups.ts", import.meta.url))], bundle: true, platform: "node", format: "esm", write: false });
const { arrangeGroups, filedByName, groupOf, newGroupName, readExploreGroups, readGroups, withGroupNamed, withItemIn, withItemMoved, withItemOut, withNewGroup, withoutGroup } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

const ids = (groups, id) => groups.find((g) => g.id === id)?.items;

test("two things make a group; each is only ever in one", () => {
  let groups = withNewGroup([], "g1", " Live ", ["album:a", "playlist:p"]);
  assert.deepEqual(groups, [{ id: "g1", name: "Live", items: ["album:a", "playlist:p"] }]);
  groups = withNewGroup(groups, "g2", "Studio", ["playlist:p", "album:c", "album:c"]);
  assert.equal(groupOf(groups, "playlist:p")?.id, "g2", "the playlist moved over");
  assert.deepEqual(ids(groups, "g1"), ["album:a"]);
  assert.deepEqual(ids(groups, "g2"), ["playlist:p", "album:c"], "each once");
});

test("put in a group: at the end, or next to one of its items; out of the group it was in", () => {
  let groups = [
    { id: "g1", name: "One", items: ["album:a"] },
    { id: "g2", name: "Two", items: ["album:b", "album:c"] },
  ];
  groups = withItemIn(groups, "g2", "album:a");
  assert.deepEqual(groups, [{ id: "g2", name: "Two", items: ["album:b", "album:c", "album:a"] }], "the group left empty goes");
  assert.deepEqual(ids(withItemIn(groups, "g2", "playlist:p", { before: "album:c" }), "g2"), ["album:b", "playlist:p", "album:c", "album:a"]);
  assert.deepEqual(ids(withItemIn(groups, "g2", "playlist:p", { after: "album:b" }), "g2"), ["album:b", "playlist:p", "album:c", "album:a"]);
  assert.deepEqual(ids(withItemIn(groups, "g2", "playlist:p", { before: "gone" }), "g2"), ["album:b", "album:c", "album:a", "playlist:p"], "an anchor it doesn't have: the end");
  assert.deepEqual(withItemIn(groups, "nope", "album:x"), groups, "no such group");
});

test("a group's own order: moved inside it by putting it in again", () => {
  const groups = [{ id: "g", name: "G", items: ["a", "b", "c", "d"] }];
  assert.deepEqual(ids(withItemIn(groups, "g", "d", { before: "a" }), "g"), ["d", "a", "b", "c"]);
  assert.deepEqual(ids(withItemIn(groups, "g", "a", { after: "c" }), "g"), ["b", "c", "a", "d"]);
  assert.deepEqual(ids(withItemIn(groups, "g", "b", { before: "b" }), "g"), ["a", "b", "c", "d"], "dropped on itself, nothing moves");
  assert.deepEqual(ids(withItemIn(groups, "g", "a"), "g"), ["b", "c", "d", "a"], "without a place: to the end");
});

test("one place up or down, past what's shown only", () => {
  const groups = [{ id: "g", name: "G", items: ["a", "x", "b", "c"] }];
  const shown = (k) => k !== "x";
  assert.deepEqual(ids(withItemMoved(groups, "a", 1, shown), "g"), ["x", "b", "a", "c"], "past the hidden one too");
  assert.deepEqual(ids(withItemMoved(groups, "b", -1, shown), "g"), ["b", "a", "x", "c"]);
  assert.deepEqual(ids(withItemMoved(groups, "a", -1, shown), "g"), ["a", "x", "b", "c"], "first already");
  assert.deepEqual(ids(withItemMoved(groups, "c", 1, shown), "g"), ["a", "x", "b", "c"], "last already");
  assert.deepEqual(ids(withItemMoved(groups, "b", 1), "g"), ["a", "x", "c", "b"]);
});

test("taken out, renamed, dissolved", () => {
  const groups = [{ id: "g1", name: "One", items: ["a", "b"] }];
  assert.deepEqual(withItemOut(groups, "a"), [{ id: "g1", name: "One", items: ["b"] }]);
  assert.deepEqual(withItemOut(withItemOut(groups, "a"), "b"), [], "the last one out, the group goes");
  assert.equal(withGroupNamed(groups, "g1", "  Live  ")[0].name, "Live");
  assert.equal(withGroupNamed(groups, "g1", "   ")[0].name, "One", "no empty names");
  assert.deepEqual(withoutGroup(groups, "g1"), []);
});

test("a new group's name nobody has yet", () => {
  const named = (n) => `Group ${n}`;
  assert.equal(newGroupName([], named), "Group 1");
  assert.equal(newGroupName([{ id: "a", name: "Group 2", items: ["x"] }], named), "Group 3");
  assert.equal(newGroupName([{ id: "a", name: "Mine", items: ["x"] }, { id: "b", name: "Group 3", items: ["y"] }], named), "Group 4");
});

test("arranged: a group stands where its first member would, its members in the group's own order", () => {
  const entries = ["playlist:p", "album:a", "album:b", "album:c", "album:d"].map((key) => ({ key }));
  const groups = [
    { id: "g1", name: "One", items: ["album:c", "playlist:gone", "album:a"] },
    { id: "g2", name: "Two", items: ["album:zz"] },
  ];
  const order = arrangeGroups(groups, entries, (e) => e.key);
  assert.deepEqual(
    order.map((o) => ("group" in o ? `[${o.group.id}: ${o.members.map((m) => m.key).join(", ")}]` : o.entry.key)),
    ["playlist:p", "[g1: album:c, album:a]", "album:b", "album:d"],
    "g1 where album:a would be, in its own order; what the list doesn't have isn't shown, nor a group with none of it"
  );
});

test("arranged under a filter: only the members the list shows", () => {
  const groups = [{ id: "g", name: "G", items: ["album:a", "playlist:p"] }];
  const order = arrangeGroups(groups, [{ key: "playlist:p" }], (e) => e.key);
  assert.deepEqual(order, [{ group: groups[0], members: [{ key: "playlist:p" }] }]);
});

/** Entries as the tests write them: "album:a Anthem" is the album a, called Anthem. */
const listed = (...lines) => lines.map((line) => ({ key: line.split(" ")[0], name: line.slice(line.indexOf(" ") + 1) }));
const shown = (order) => order.map((o) => ("group" in o ? `[${o.group.name}: ${o.members.map((m) => m.name).join(", ")}]` : o.entry.name));

test("a list that runs A-Z files a group under its own name, not under an album put in it (the user, 2026-12-11)", () => {
  const entries = listed("album:a Anthem", "album:b Breakwater", "album:s Saltlines", "album:t Tidal", "album:u Undertow", "album:v Verses");
  const named = filedByName((e) => e.name);
  // "Touring" with Undertow in it, then with Anthem put in last: it stays at T.
  const before = [{ id: "g", name: "Touring", items: ["album:u"] }];
  const after = withItemIn(before, "g", "album:a");
  assert.deepEqual(shown(arrangeGroups(before, entries, (e) => e.key, named)), ["Anthem", "Breakwater", "Saltlines", "Tidal", "[Touring: Undertow]", "Verses"]);
  assert.deepEqual(shown(arrangeGroups(after, entries, (e) => e.key, named)), ["Breakwater", "Saltlines", "Tidal", "[Touring: Undertow, Anthem]", "Verses"]);
  // Without a way to file them they stand where their first one does, as the lists by date and by plays have them.
  assert.deepEqual(shown(arrangeGroups(after, entries, (e) => e.key)), ["[Touring: Undertow, Anthem]", "Breakwater", "Saltlines", "Tidal", "Verses"]);
});

test("several groups, at the ends, and beside something of the same name", () => {
  const entries = listed("album:b Breakwater", "album:c Cinder", "album:d Drift", "album:e Ember", "album:f Fathom");
  const groups = [
    { id: "g1", name: "Zenith", items: ["album:b"] },
    { id: "g2", name: "Acoustic", items: ["album:f"] },
    { id: "g3", name: "Drift", items: ["album:e"] },
  ];
  assert.deepEqual(shown(arrangeGroups(groups, entries, (e) => e.key, filedByName((e) => e.name))), ["[Acoustic: Fathom]", "Cinder", "[Drift: Ember]", "Drift", "[Zenith: Breakwater]"], "a group ahead of what's called the same");
  // Everything in groups: among themselves, by name.
  const all = [
    { id: "g1", name: "Zenith", items: ["album:b", "album:c"] },
    { id: "g2", name: "Acoustic", items: ["album:d", "album:e", "album:f"] },
  ];
  assert.deepEqual(shown(arrangeGroups(all, entries, (e) => e.key, filedByName((e) => e.name))), ["[Acoustic: Drift, Ember, Fathom]", "[Zenith: Breakwater, Cinder]"]);
  assert.deepEqual(arrangeGroups(all, [], (e) => e.key, filedByName((e) => e.name)), [], "nothing in the list, nothing shown");
});

test("the panel: albums run A-Z after playlists in an order of their own", () => {
  const entries = listed("playlist:1 Road trip", "playlist:2 Evenings", "album:a Anthem", "album:b Breakwater", "album:c Cinder", "album:d Drift");
  const named = filedByName((e) => e.name, { sorts: (e) => e.key.startsWith("album:") });
  const groups = [
    { id: "albums", name: "Club", items: ["album:a", "album:d"] },
    { id: "mixed", name: "Zest", items: ["album:b", "playlist:2"] },
  ];
  // The albums' group goes by its name among the albums; the one with a playlist stays where its playlist stands.
  assert.deepEqual(shown(arrangeGroups(groups, entries, (e) => e.key, named)), ["Road trip", "[Zest: Breakwater, Evenings]", "Cinder", "[Club: Anthem, Drift]"]);
  // No album left on its own: the group of albums stays where the albums are.
  const rest = [{ id: "albums", name: "Club", items: ["album:a", "album:b", "album:c", "album:d"] }];
  assert.deepEqual(shown(arrangeGroups(rest, entries, (e) => e.key, named)), ["Road trip", "Evenings", "[Club: Anthem, Breakwater, Cinder, Drift]"]);
  // Only playlists in it: where the first of them stands.
  assert.deepEqual(shown(arrangeGroups([{ id: "p", name: "Aaa", items: ["playlist:2"] }], entries, (e) => e.key, named)).slice(0, 2), ["Road trip", "[Aaa: Evenings]"]);
});

test("Recently played stays Recently played: a group stands where what was heard last of it does, whatever it's called (the user, 2026-12-11)", () => {
  const groups = [{ id: "t", name: "Tidal", items: ["album:s", "album:v", "album:a"] }];
  const heard = (...names) => listed(...names.map((n) => `album:${n[0].toLowerCase()} ${n}`));
  assert.deepEqual(shown(arrangeGroups(groups, heard("Carina", "Breakwater", "Vesper", "Drift", "Aurora", "Saltwater"), (e) => e.key)), ["Carina", "Breakwater", "[Tidal: Saltwater, Vesper, Aurora]", "Drift"]);
  // One of its albums played: all of it goes to the top, in the order it always has.
  assert.deepEqual(shown(arrangeGroups(groups, heard("Aurora", "Carina", "Breakwater", "Vesper", "Drift", "Saltwater"), (e) => e.key)), ["[Tidal: Saltwater, Vesper, Aurora]", "Carina", "Breakwater", "Drift"]);
  // Both apps file by name only in the two orders that run A–Z, and neither of them is the one they start with.
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(/\r/g, "");
  assert.match(read("src/components/Sidebar.tsx"), /libraryOrder === "alpha" \|\| libraryOrder === "artist"\n\s*\? filedByName<LibRow>\([^\n]*\n\s*: undefined;/);
  assert.match(read("mobile/src/screens/LibraryScreen.tsx"), /sort === "alpha" \|\| sort === "artist"\n\s*\? filedByName<Member>\([^\n]*\n\s*: undefined;/);
  assert.match(read("src/stores/settings.ts"), /libraryOrder: "played"/);
});

test("read with care: broken entries left out, an item in one group only, the albums-only test builds come along", () => {
  assert.deepEqual(readGroups(null), []);
  assert.deepEqual(readGroups("x"), []);
  assert.deepEqual(
    readGroups([
      { id: "old", name: "Old", albums: ["lp1", "lp2"] },
      { id: "new", name: " New ", items: ["album:lp2", "playlist:p", 3, ""] },
      { id: "new", name: "Twice", items: ["album:z"] },
      { id: "empty", name: "Empty", items: [] },
      { id: "nameless", name: "  ", items: ["album:q"] },
      { name: "No id", items: ["album:r"] },
      null,
    ]),
    [
      { id: "old", name: "Old", items: ["album:lp1", "album:lp2"] },
      { id: "new", name: "New", items: ["playlist:p"] },
    ]
  );
  assert.deepEqual(readExploreGroups({ albums: [{ id: "g", name: "G", items: ["album:a"] }], artists: "x" }), {
    albums: [{ id: "g", name: "G", items: ["album:a"] }],
    artists: [],
    genres: [],
  });
  assert.deepEqual(readExploreGroups(undefined), { albums: [], artists: [], genres: [] });
});

test("Explore's Playlists tab keeps its groups when an app from before it sends none (2026-12-05)", () => {
  const here = {
    albums: [{ id: "a", name: "A", items: ["album:x"] }],
    artists: [],
    genres: [],
    playlists: [{ id: "p", name: "Evenings", items: ["playlist:1", "liked", "smart:s"] }],
  };
  // A phone from before the tab: its albums come over, the playlists' groups here stay.
  assert.deepEqual(readExploreGroups({ albums: [], artists: [], genres: [] }, here), { albums: [], artists: [], genres: [], playlists: here.playlists });
  // An empty list sent is a choice: the groups were taken apart over there.
  assert.deepEqual(readExploreGroups({ albums: [], artists: [], genres: [], playlists: [] }, here).playlists, []);
  // Sent ones are read with the same care as the others.
  assert.deepEqual(readExploreGroups({ playlists: [{ id: "q", name: " Q ", items: ["playlist:2", "playlist:2"] }, { id: "", name: "x", items: ["liked"] }] }).playlists, [
    { id: "q", name: "Q", items: ["playlist:2"] },
  ]);
  // Saved before the tab, and nothing to keep: no playlists' groups at all.
  assert.equal("playlists" in readExploreGroups({ albums: [] }), false);
});
