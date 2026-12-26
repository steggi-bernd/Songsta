/**
 * A copy that plays, for a song whose file breaks off in the player. One damaged spot in a FLAC ends
 * Chromium's decoding for good ("DEMUXER_ERROR_COULD_NOT_PARSE: PTS is not defined"; 200 bad bytes are
 * enough), while FFmpeg reads on behind it. So the song is written anew once: by the server it lies on,
 * or by this computer's FFmpeg for a file of its own. Whole and on disk, so it can be sought in like any
 * other (the user, 2026-12-20: songs skipped in the middle, and not playable afterwards).
 */
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { fetchRewritten as fromJellyfin } from "./jellyfin";
import { fetchRewritten as fromSubsonic } from "./subsonic";
import { localStreamPath } from "./local-library";
import { cacheDir, pruneCache, rewrite } from "./transcode";
import { keepRepaired } from "./repaired-files";
import { writeLength } from "./flac-length";

/** The listener waits meanwhile: past this the song counts as not playable. */
const PATIENCE_MS = 60_000;
/** Less than this is no song. */
const LEAST_BYTES = 16 * 1024;

const inflight = new Map<string, Promise<boolean>>();

/** Whether a copy that plays now lies ready for this song. Made anew each time: the file may have been replaced. */
export function repairTrack(trackId: string, seconds = 0): Promise<boolean> {
  const running = inflight.get(trackId);
  if (running) return running;
  const job = make(trackId, seconds)
    .catch((err: unknown) => {
      console.warn("[bytune] no repaired copy:", err instanceof Error ? err.message : err);
      return false;
    })
    .finally(() => inflight.delete(trackId));
  inflight.set(trackId, job);
  return job;
}

async function make(trackId: string, seconds: number): Promise<boolean> {
  const name = `fix-${crypto.createHash("sha1").update(trackId).digest("hex").slice(0, 24)}`;
  const server = trackId.startsWith("jf:") ? fromJellyfin : trackId.startsWith("ss:") ? fromSubsonic : null;
  const part = path.join(cacheDir(), `${name}.${process.pid}.part`);
  try {
    let ext = "flac";
    if (server) {
      const signal = AbortSignal.timeout(PATIENCE_MS);
      const res = await server(trackId.slice(3), signal);
      const type = res?.headers.get("content-type") ?? "";
      if (!res?.ok || !res.body || !/audio|octet-stream/.test(type)) {
        void res?.body?.cancel().catch(() => undefined);
        return false;
      }
      if (/mpeg|mp3/.test(type)) ext = "mp3";
      await pipeline(Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]), fs.createWriteStream(part), { signal });
    } else {
      const original = localStreamPath(trackId);
      if (!original || !(await rewrite(original, part))) return false;
    }
    if (fs.statSync(part).size < LEAST_BYTES) return false;
    writeLength(part, seconds);
    const target = path.join(cacheDir(), `${name}.${ext}`);
    fs.renameSync(part, target);
    keepRepaired(trackId, target);
    pruneCache(target);
    return true;
  } finally {
    fs.rmSync(part, { force: true });
  }
}
