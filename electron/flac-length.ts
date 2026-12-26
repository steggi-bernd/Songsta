import * as fs from "fs";

/**
 * A FLAC written as it was sent leaves its length open, and the player then knows no end to fade towards:
 * the song's own length is put in its head (STREAMINFO, 36 bits of samples behind the rate).
 */
export function writeLength(file: string, seconds: number): void {
  const fd = fs.openSync(file, "r+");
  try {
    const head = Buffer.alloc(26);
    if (fs.readSync(fd, head, 0, 26, 0) < 26 || head.toString("latin1", 0, 4) !== "fLaC" || (head[4] & 0x7f) !== 0) return;
    const rate = (head[18] << 12) | (head[19] << 4) | (head[20] >> 4);
    if ((head[21] & 0x0f) !== 0 || head.readUInt32BE(22) !== 0 || !rate || !(seconds > 0)) return; // it says so itself
    const samples = Math.round(seconds * rate);
    head[21] |= Math.floor(samples / 2 ** 32) & 0x0f;
    head.writeUInt32BE(samples % 2 ** 32, 22);
    fs.writeSync(fd, head, 21, 5, 21);
  } finally {
    fs.closeSync(fd);
  }
}
