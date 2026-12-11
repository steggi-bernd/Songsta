import type { MonthBucket } from "./stats";
import { combineBuckets, mergeReplayDocs, readReplayDoc, retainedReplay, snapshotBuckets, type ReplayDoc, type ReplaySnapshot } from "../src/lib/replayStats";

/** Local retained observations keep epoch identity even after a source removes shared history. */
export function rememberRestoredReplay(before: ReplayDoc, incoming: ReplayDoc, origins: ReplayDoc): ReplayDoc {
  let seen = readReplayDoc(before);
  if (!Object.keys(origins.devices).length) return seen;
  for (const [id, source] of Object.entries(readReplayDoc({ devices: Object.fromEntries(Object.entries(incoming.devices).filter(([id]) => Object.hasOwn(origins.devices, id))) }).devices)) {
    if (!Object.hasOwn(origins.devices, id)) continue;
    const segments = Object.entries(source.previous ?? {}).map(([epoch, buckets]) => ({ epoch: Number(epoch), at: source.previousAt?.[epoch] || 1, buckets }));
    if (!source.removed) segments.push({ epoch: source.epoch ?? 0, at: source.at, buckets: source.buckets });
    for (const segment of segments) seen = mergeReplayDocs(seen, { devices: { [id]: { ...segment, name: source.name } } });
  }
  return seen;
}
function segmentsOf(source: ReplaySnapshot): Map<string, import("./stats").MonthBucket[]> {
  return new Map([...Object.entries(source.previous ?? {}), ...(!source.removed ? [[String(source.epoch ?? 0), source.buckets] as const] : [])]);
}

/** A restored own copy already contains its original public epochs. Add only later growth of each
 * exact epoch; flattening epochs would accidentally consume private time after a shared removal. */
export function replayAfterRestore(remote: ReplayDoc, archives: Record<string, MonthBucket[]> | undefined, origins: ReplayDoc, observations: ReplayDoc): ReplayDoc {
  const effective = retainedReplay(remote, archives);
  if (!Object.keys(origins.devices).length) return effective;
  const seen = rememberRestoredReplay(observations, remote, origins);
  for (const [id, baseline] of Object.entries(origins.devices)) {
    const observed = seen.devices[id]; if (!observed) continue;
    const backed = segmentsOf(baseline); let extra: MonthBucket[] = [];
    for (const [epoch, buckets] of segmentsOf(observed)) extra = combineBuckets(extra, combineBuckets(buckets, backed.get(epoch) ?? [], -1));
    effective.devices[id] = { at: observed.at, name: observed.name, buckets: extra };
  }
  return effective;
}

