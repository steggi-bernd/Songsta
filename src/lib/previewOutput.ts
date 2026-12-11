/** A local preview follows the chosen output, including changes while a device switch is pending. */
export function followPreviewOutput(
  audio: { readonly sinkId?: string; setSinkId?(id: string): Promise<void> },
  settings: { getState(): { audioSinkId: string }; subscribe(listener: (state: { audioSinkId: string }, before: { audioSinkId: string }) => void): () => void }
): { ready(): Promise<void>; release(): void } {
  if (!audio.setSinkId) return { ready: async () => undefined, release() {} };
  let released = false;
  let settled = audio.sinkId ?? "";
  let version = 0;
  let work: { version: number; promise: Promise<void> } | null = null;
  const route = async (): Promise<void> => {
    while (!released) {
        const target = settings.getState().audioSinkId || "";
        if (target === settled) return;
        let selected = target;
        try { await audio.setSinkId!(target); }
        catch {
          if (released) return;
          if ((settings.getState().audioSinkId || "") !== target) continue;
          // A transient endpoint failure is retried once before using the system default.
          try { await audio.setSinkId!(target); }
          catch {
            if (released) return;
            if ((settings.getState().audioSinkId || "") !== target) continue;
            if (!target) throw new Error("Audio output unavailable");
            await audio.setSinkId!(""); selected = "";
          }
        }
        settled = selected;
        // A fallback is temporary: the next passage may find the chosen device working again.
        if (selected !== target && (settings.getState().audioSinkId || "") === target) return;
    }
  };
  const ready = async (): Promise<void> => {
    while (!released) {
      let job = work;
      if (!job) {
        job = { version, promise: Promise.resolve() }; work = job;
        job.promise = route().finally(() => { if (work === job) work = null; });
      }
      await job.promise;
      if (job.version === version) return;
    }
  };
  const off = settings.subscribe((state, before) => { if (state.audioSinkId !== before.audioSinkId) { version++; void ready().catch(() => undefined); } });
  return { ready, release() { released = true; off(); } };
}
