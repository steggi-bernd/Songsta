import { useEffect, useRef, useState } from "react";
import type { PassageSource, PassageStatus } from "../../electron/passage-worker";
import { T } from "../lib/i18n";
import { useCatalog } from "../stores/catalog";
import { useSettings } from "../stores/settings";
import { AudioAnalysis } from "./AudioAnalysis";

import { passageChanged, runPassageScan, setAutomatic } from "../lib/autoPassages";
import { retryServerSongs } from "../lib/serverSound";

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
      if (status.running) { useSettings.getState().setSoundAnalysis(false); setAutomatic(source, false); await api.stopPassages(source); return; }
      if (status.failed) { await api.soundRetry(); retryServerSongs(); }
      const settings = useSettings.getState();
      if (settings.soundAnalysisStarted) settings.setSoundAnalysis(true); else settings.startSoundAnalysis();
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

/** A library's audio analysis: one card for tempo, key and energy and the shared passages (components/AudioAnalysis.tsx). */
export function LibraryAudioAnalysis({ source }: { source: PassageSource }) {
  const index = usePassageIndex(source);
  return <AudioAnalysis source={source} index={index} />;
}
