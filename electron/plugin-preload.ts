/**
 * The only script in a plugin's page (plugin-host.ts): it starts the worker the plugin's code runs in and
 * carries words between it and the main process: its calls out, the answers and what happens in. It hands on
 * nothing else, and the main process looks at every call again.
 */
import { ipcRenderer } from "electron";

/** A worker that doesn't even take a message for this long is stuck in a loop of its own. */
const STUCK_MS = 20_000;
/** It's asked whether it still listens this often, also while nothing happens: a loop at its very start is noticed too. */
const ASK_MS = 30_000;

interface FromWorker {
  call?: number;
  what?: unknown;
  args?: unknown;
  problem?: unknown;
  seen?: number;
  ready?: boolean;
}

window.addEventListener("DOMContentLoaded", () => {
  const worker = new Worker("songsta.js", { type: "module" });
  let sent = 0;
  let seen = 0;
  let watch: number | undefined;

  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    if (!data || typeof data !== "object") return;
    if (typeof data.call === "number") {
      const n = data.call;
      void ipcRenderer.invoke("plugin:call", data.what, data.args).then(
        (answer: { value?: unknown; error?: string }) => worker.postMessage({ answer: n, ...answer }),
        () => worker.postMessage({ answer: n, error: "Songsta didn't answer" })
      );
    } else if (data.problem !== undefined) ipcRenderer.send("plugin:say", "problem", String(data.problem));
    else if (typeof data.seen === "number") seen = Math.max(seen, data.seen);
    else if (data.ready) ipcRenderer.send("plugin:say", "ready");
  };
  // Its code didn't even load: an error in the writing of it.
  worker.onerror = (event) => {
    event.preventDefault();
    ipcRenderer.send("plugin:say", "problem", `${event.message}${event.lineno ? ` (${event.filename.split("/").pop()}:${event.lineno})` : ""}`);
  };

  const send = (name?: string, payload?: unknown): void => {
    const n = ++sent;
    worker.postMessage({ event: name, payload, n });
    watch ??= window.setTimeout(() => {
      watch = undefined;
      if (seen < n) ipcRenderer.send("plugin:say", "stuck");
    }, STUCK_MS);
  };
  ipcRenderer.on("plugin:event", (_event, name: string, payload: unknown) => send(name, payload));
  window.setInterval(() => send(), ASK_MS);
});
