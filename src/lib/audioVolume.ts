export interface PlayerVolume {
  volume: number;
  muted: boolean;
}

/** Use the same attenuation for tagged songs in previews and the main player. */
export function replayGain(
  track: { rg?: { trackGain?: number; albumGain?: number } },
  settings: { replayGainMode: "off" | "track" | "album"; replayGainTarget: number }
): number {
  if (settings.replayGainMode === "off" || !track.rg) return 1;
  const { trackGain, albumGain } = track.rg;
  const db = settings.replayGainMode === "album" ? albumGain ?? trackGain : trackGain ?? albumGain;
  if (db === undefined || !Number.isFinite(db)) return 1;
  return Math.min(1, Math.pow(10, (db + settings.replayGainTarget + 18) / 20));
}

/** The player's perceptual slider: half way is 0.125 gain, not 0.5. */
export function volumeGain({ volume, muted }: PlayerVolume): number {
  if (muted || !Number.isFinite(volume)) return 0;
  return Math.pow(Math.min(1, Math.max(0, volume)), 3);
}

/** A preview uses the same slider curve and follows changes until it is stopped. */
export function followPlayerVolume(
  audio: Pick<HTMLMediaElement, "volume">,
  player: {
    getState(): PlayerVolume;
    subscribe(listener: (state: PlayerVolume, before: PlayerVolume) => void): () => void;
  },
  level?: { getGain(): number; subscribe(listener: () => void): () => void }
): () => void {
  const update = (): void => { audio.volume = volumeGain(player.getState()) * (level?.getGain() ?? 1); };
  update();
  const offPlayer = player.subscribe((state, before) => {
    if (state.volume !== before.volume || state.muted !== before.muted) update();
  });
  const offLevel = level?.subscribe(update);
  return () => { offPlayer(); offLevel?.(); };
}
