/**
 * Songs whose own file the player couldn't decode, and the rewritten copy it plays instead while this
 * app runs (repaired.ts makes them, stream-proxy.ts hands them out). Pure.
 */
const files = new Map<string, string>();

export const keepRepaired = (trackId: string, file: string): void => void files.set(trackId, file);
export const repairedFile = (trackId: string): string | null => files.get(trackId) ?? null;
