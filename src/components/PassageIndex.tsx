import { useEffect, useRef, useState } from "react";
import type { PassageSource, PassageStatus } from "../../electron/passage-worker";
import { fmtBytes } from "../lib/format";
import { T } from "../lib/i18n";
import { useCatalog } from "../stores/catalog";

import { autoEnabled, passageChanged, runPassageScan, setAutomatic } from "../lib/autoPassages";

export function usePassageIndex(source: PassageSource = "local") {
  const api = window.bytune;
  const tracks = useCatalog(s => s.byId);
  const [status, setStatus] = useState<PassageStatus>();
  const [error, setError] = useState("");
  const alive = useRef(false);
  const version = useRef(0);
  useEffect(() => {
    version.current++;
    setStatus(undefined);
    setError("");
  }, [source]);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    if (!api) return;
    let active = true;
    async function refresh() {
      const last = version.current;
      try {
        const next = await api!.passageStatus(source);
        if (active && version.current === last) setStatus(next);
      } catch {
        if (active && version.current === last) setError(T("Could not open the passage index."));
      }
    }
    window.addEventListener(passageChanged, refresh);
    void refresh();
    const timer = status?.running || status?.busyElsewhere ? setInterval(() => void refresh(), 1000) : undefined;
    return () => { active = false; clearInterval(timer); window.removeEventListener(passageChanged, refresh); };
  }, [api, tracks, source, status?.running, status?.busyElsewhere]);
  async function toggle() {
    if (!api || !status) return;
    setError("");
    try {
      if (status.running) { setAutomatic(source, false); await api.stopPassages(source); return; }
      const started = ++version.current;
      setStatus({ ...status, running: true });
      const next = await runPassageScan(source);
      if (started !== version.current) return;
      version.current++;
      if (alive.current) setStatus(next);
    } catch {
      version.current++;
      if (alive.current) {
        setStatus({ ...status, running: false });
        setError(T(source === "local" ? "Indexing failed. Check FFmpeg and the local music folders." : "Indexing failed. Check the server connection and FFmpeg."));
      }
    }
  }
  return { source, status, error, toggle };
}

export function PassageIndex({ index }: { index: ReturnType<typeof usePassageIndex> }) {
  const { source, status, error, toggle } = index;
  const start = { local: "Index local songs", jf: "Index Jellyfin songs", ss: "Index Navidrome songs" };
  const label = status?.running ? "Pause indexing" : status?.indexed && status.indexed < status.total ? "Resume indexing" : start[source];
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-3 items-center">
      <button className="rounded-full bg-ink-hi/[0.08] hover:bg-ink-hi/[0.16] px-3 py-1.5 text-sm font-semibold disabled:opacity-45"
        disabled={!status?.total || status.busyElsewhere || (!status.running && status.total === status.indexed)} onClick={() => void toggle()}>
        {T(label)}
      </button>
      {status && <span className="text-sm text-ink-dim">{T("{done} of {total} indexed", { done: status.indexed, total: status.total })} · {fmtBytes(status.bytes)}
        {status.failed > 0 && " · " + T("{count} failed", { count: status.failed })}</span>}
    </div>
    <label className="flex items-center gap-2 text-sm text-ink-dim"><input type="checkbox" checked={autoEnabled(source)} onChange={e => { setAutomatic(source, e.target.checked); if (!e.target.checked && status?.running) void window.bytune?.stopPassages(source); }} />{T("Automatically index new songs")}</label>
    {!!status?.total && <progress className="block w-full max-w-lg h-1.5 accent-accent" max={status.total} value={status.indexed}
      aria-label={T("Audio analysis")} />}
    {status?.running && status.currentTitle && <p className="text-sm text-ink-dim">{T("Analyzing {title}", { title: status.currentTitle })}</p>}
    {status?.busyElsewhere && <p className="text-sm text-ink-dim">{T("Another library is being indexed.")}</p>}
    {error && <p role="status" className="text-sm text-ink-dim">{error}</p>}
  </div>;
}

export function LibraryAudioAnalysis({ source }: { source: PassageSource }) {
  const index = usePassageIndex(source);
  return <section className="space-y-2 rounded-xl border border-ink-hi/15 p-4">
    <h2 className="text-lg font-bold">{T("Audio analysis")}</h2>
    <p className="text-sm text-ink-dim">{T(source === "local" ? "Index your local files once to recognize recordings and compare passages." : "Songsta streams each song once and saves its audio analysis on this computer.")}</p>
    <PassageIndex index={index} />
  </section>;
}
