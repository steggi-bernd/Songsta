import { createPlaybackCore } from "./playback.mjs";

/** Fixed, host-configured adapter slots. This is a protocol router, not a code/plugin loader. */
export function createIntegrations({ adapters, dataDir, jellyfinUrl, core }) {
  if (!Array.isArray(adapters) || adapters.length > 16) throw new TypeError("At most 16 adapter ids are allowed");
  const ids = [...new Set(adapters)];
  if (ids.some(id => typeof id !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(id) || id === "ha")) throw new TypeError("Invalid adapter id (ha is reserved)");
  const engines = new Map(ids.map(id => [id, createPlaybackCore({ dataDir, jellyfinUrl, core, adapter: {
    id, name: id, route: `/v1/integrations/${id}`, roomPrefix: `smart.${id}.`,
    playerPattern: /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/, stateFile: `integration-${id}.json`,
  } })]));
  return {
    async handle(req, res, url, pathname) {
      if (pathname === "/v1/integrations") {
        if (req.method !== "GET") throw new core.HttpError(405, "Method not allowed");
        await core.whoIs(req);
        return core.send(res, 200, { api: 1, adapters: ids.map(id => ({ id, route: `/v1/integrations/${id}` })) });
      }
      const id = /^\/v1\/integrations\/([^/]+)(?:\/|$)/.exec(pathname)?.[1];
      const engine = engines.get(id);
      if (!engine) throw new core.HttpError(404, "No such adapter");
      return engine.handle(req, res, url, pathname);
    },
    isRoom: id => [...engines.values()].some(engine => engine.isRoom(id)),
    commandsArrived(owner, id) {
      const engine = [...engines.values()].find(engine => engine.isRoom(id));
      return engine?.commandsArrived(owner, id);
    },
    deviceSaid: (owner, device, doc) => Promise.all([...engines.values()].map(engine => engine.deviceSaid(owner, device, doc))),
    rest: () => Promise.all([...engines.values()].map(engine => engine.rest())),
    close() { for (const engine of engines.values()) engine.close(); },
  };
}
