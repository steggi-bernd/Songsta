/** What Node-RED, n8n, ioBroker and scripts paste (src/lib/haOther.ts), and that the service understands each of it. */
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";
import { ENTITY, haHarness } from "./qa-ha-harness.mjs";

const { outputFiles } = await build({ entryPoints: ["src/lib/haOther.ts"], bundle: true, format: "esm", write: false, platform: "node" });
const { OTHER_ACTIONS, OTHER_COMMANDS, homeBase, otherSnippet } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);

const KEY = "ab".repeat(32);
const plain = (value) => JSON.parse(JSON.stringify(value));

/** Splits a command as a shell does: single and double quotes, a backslash, a line that goes on. */
function shellWords(line) {
  const words = [];
  let word = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\" && line[i + 1] === "\n") i++;
    else if (c === "\\") word = (word ?? "") + line[++i];
    else if (c === "'") {
      const end = line.indexOf("'", i + 1);
      assert.ok(end > 0, "a single quote stays open");
      word = (word ?? "") + line.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      let said = "";
      for (i++; line[i] !== '"'; i++) {
        assert.ok(i < line.length && !"$`".includes(line[i]), "a double quote stays open, or the shell would read more into it");
        said += line[i] === "\\" ? line[++i] : line[i];
      }
      word = (word ?? "") + said;
    } else if (/\s/.test(c)) {
      if (word !== null) words.push(word);
      word = null;
    } else word = (word ?? "") + c;
  }
  return word === null ? words : [...words, word];
}

/** The request each system makes out of its snippet: { method, url, bearer, body }. */
const read = {
  curl(text) {
    const words = shellWords(text);
    assert.equal(words.shift(), "curl");
    const call = { method: "GET", url: "", bearer: "", body: null };
    while (words.length) {
      const w = words.shift();
      if (w === "-X") call.method = words.shift();
      else if (w === "-d") call.body = JSON.parse(words.shift());
      else if (w === "-H") {
        const [name, value] = words.shift().split(/: (.*)/s);
        if (name === "Authorization") call.bearer = value;
        else assert.deepEqual([name, value], ["Content-Type", "application/json"]);
      } else {
        assert.equal(call.url, "", `one address, not also ${w}`);
        call.url = w;
      }
    }
    return call;
  },
  iobroker(text) {
    const calls = [];
    const http = (method) => (...args) => {
      const [url, body, options] = method === "POST" ? args : [args[0], null, args[1]];
      calls.push({ method, url, bearer: options.headers.Authorization, body: body === null ? null : plain(body) });
      // What the script says about an answer, good and bad: neither may throw.
      args.at(-1)(null, { statusCode: 200, data: "{}" });
      args.at(-1)(null, { statusCode: 401, data: "no" });
      args.at(-1)("timeout", undefined);
    };
    vm.runInNewContext(text, { httpPost: http("POST"), httpGet: http("GET"), log() {} });
    assert.equal(calls.length, 1);
    return calls[0];
  },
  "node-red"(text) {
    const nodes = JSON.parse(text);
    const [inject, ask, show] = nodes;
    assert.deepEqual(nodes.map((n) => n.type), ["inject", "http request", "debug"]);
    assert.deepEqual([inject.wires, ask.wires, show.wires], [[[ask.id]], [[show.id]], []]);
    assert.equal(new Set([inject.z, ...nodes.map((n) => n.id)]).size, 4, "each node and the flow have a name of their own");
    assert.ok(nodes.every((n) => /^[0-9a-f]{16}$/.test(n.id) && n.z === inject.z));
    const body = inject.payloadType === "json" ? JSON.parse(inject.payload) : null;
    return { method: ask.method, url: ask.url, bearer: ask.headers[0].keyType === "Authorization" ? ask.headers[0].valueValue : "", body };
  },
};

test("every snippet asks the same thing, whatever the names hold", () => {
  for (const [room, what] of [["Küche", "Lieblingssongs"], [`Kid's "room" $(id) \`x\``, `It's ${"\\"} a "test"\u2028 100%`]]) {
    for (const action of OTHER_ACTIONS) {
      const call = { base: "http://192.168.1.50:8196", key: KEY, action, room, what };
      const wanted = { play: { room, what }, pause: { room }, next: { room }, volume: { room, level: 0.4 }, now: null }[action];
      for (const system of Object.keys(read))
        assert.deepEqual(read[system](otherSnippet(system, call)), { method: wanted ? "POST" : "GET", url: `http://192.168.1.50:8196/v1/ha/${action}`, bearer: `Bearer ${KEY}`, body: wanted }, `${system} ${action}`);
    }
  }
});

test("the service understands every snippet and every command of the list, with a key made for it", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  const made = await h.request("POST", "/v1/ha/clients", { name: "Node-RED", scopes: ["read", "control"] });
  assert.equal(made.status, 201);
  const ask = (call, bearer = call.bearer) => h.request(call.method, call.url.replace("http://home", ""), call.body ?? undefined, { token: null, headers: { Authorization: bearer } });
  const room = (await h.integration("GET", "/v1/ha/now")).body.rooms.find((r) => r.entity === ENTITY).name;
  for (const system of Object.keys(read))
    for (const action of OTHER_ACTIONS) {
      const call = read[system](otherSnippet(system, { base: "http://home", key: made.body.key, action, room, what: "QA song 1" }));
      const said = await ask(call);
      assert.equal(said.status, 200, `${system} ${action}: ${JSON.stringify(said.body)}`);
      assert.equal((await ask(call, "Bearer " + "0".repeat(64))).status, 401);
    }
  for (const { method, path } of OTHER_COMMANDS) {
    const [first, ...others] = path.replace(/\?.*/, "").split(" · ");
    for (const route of [first, ...others.map((o) => first.replace(/\/[^/]+$/, o))]) {
      const query = { "/v1/ha/search": "?q=QA", "/v1/ha/events": "?since=0&wait=0" }[route] ?? "";
      const said = await ask({ method, url: `http://home${route}${query}`, body: method === "POST" ? { room, what: "QA song 1", level: 0.3 } : null }, `Bearer ${made.body.key}`);
      assert.ok(said.status !== 404 && said.status !== 403 && said.status !== 401, `${method} ${route}: ${said.status} ${JSON.stringify(said.body)}`);
    }
  }
});

test("the address to paste goes to who linked Home Assistant, and to administrators, only", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  const status = async (token) => (await h.request("GET", "/v1/ha", undefined, { token })).body;
  assert.equal((await status("owner")).base, "http://192.168.1.50:8196");
  assert.equal((await status("other")).base, "http://192.168.1.50:8196");
  const guest = await status("guest");
  assert.deepEqual([guest.linked, "base" in guest], [true, false]);
});

test("only an address of the home network stands in a snippet", () => {
  for (const [raw, wanted] of [
    ["http://192.168.1.50:8196", "http://192.168.1.50:8196"],
    ["http://192.168.1.50:8196/", "http://192.168.1.50:8196"],
    ["https://10.1.2.3/sync/", "https://10.1.2.3/sync"],
    ["http://172.16.0.9:8196", "http://172.16.0.9:8196"],
    ["http://nas:8196", "http://nas:8196"],
    ["http://nas.fritz.box:8196", "http://nas.fritz.box:8196"],
    ["http://[fd00::5]:8196", "http://[fd00::5]:8196"],
    ["http://172.32.0.9:8196", null],
    ["http://127.0.0.1:8196", null],
    ["http://localhost:8196", null],
    ["https://sync.example.org", null],
    ["ftp://192.168.1.50", null],
    ["", null],
    [null, null],
    [undefined, null],
  ])
    assert.equal(homeBase(raw), wanted, String(raw));
});
