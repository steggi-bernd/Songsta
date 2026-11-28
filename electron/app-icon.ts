/**
 * The app's icon in the accent colour (Settings → Display → App icon; the user's wish, 2026-11-23: they
 * look for green in the taskbar). The renderer draws the icon at a few sizes, since it knows the colours
 * and has a canvas (src/lib/appIcon.ts). Here it becomes the window's icon and, on Windows, an .ico that
 * the shortcuts point to: the Start menu's, the desktop's and the one pinned to the taskbar. A pinned
 * button shows its shortcut's icon, not the window's. The standard icon puts everything back to the
 * icon inside Songsta.exe.
 */
import { app, nativeImage, shell, type BrowserWindow } from "electron";
import fs from "node:fs";
import path from "node:path";

const SIZES = new Set([16, 20, 24, 32, 40, 48, 64, 128, 256]);
/** base64 characters a picture may have: a 256 px icon is a few dozen kB */
const MAX_PICTURE = 400_000;

export interface IconRequest {
  /** names the colours ("logo-green"): each look gets a file of its own, since the shell caches an icon by its file's name */
  key: string;
  pictures: { size: number; png: Buffer }[];
}

/** What the renderer sent, checked: null for the standard icon, the pictures otherwise, undefined when it's neither. */
export function readIconRequest(input: unknown): IconRequest | null | undefined {
  if (input === null) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const { key, pictures } = input as { key?: unknown; pictures?: unknown };
  if (typeof key !== "string" || !/^[a-z0-9-]{1,40}$/.test(key)) return undefined;
  if (!Array.isArray(pictures) || pictures.length < 1 || pictures.length > SIZES.size) return undefined;
  const out: IconRequest["pictures"] = [];
  for (const p of pictures) {
    if (!p || typeof p !== "object") return undefined;
    const { size, data } = p as { size?: unknown; data?: unknown };
    if (typeof size !== "number" || !SIZES.has(size) || out.some((o) => o.size === size)) return undefined;
    if (typeof data !== "string" || !data.startsWith("data:image/png;base64,") || data.length > MAX_PICTURE) return undefined;
    const png = Buffer.from(data.slice("data:image/png;base64,".length), "base64");
    if (png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) return undefined;
    out.push({ size, png });
  }
  return { key, pictures: out.sort((a, b) => a.size - b.size) };
}

/** An .ico made of PNG pictures, one per size (Windows reads PNG entries since Vista). */
export function icoOf(pictures: IconRequest["pictures"]): Buffer {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  const entries = Buffer.alloc(16 * pictures.length);
  let offset = head.length + entries.length;
  pictures.forEach(({ size, png }, i) => {
    const at = i * 16;
    entries.writeUInt8(size >= 256 ? 0 : size, at);
    entries.writeUInt8(size >= 256 ? 0 : size, at + 1);
    entries.writeUInt16LE(1, at + 4);
    entries.writeUInt16LE(32, at + 6);
    entries.writeUInt32LE(png.length, at + 8);
    entries.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, entries, ...pictures.map((p) => p.png)]);
}

/** The shortcuts to this Songsta.exe the shell shows: in the Start menu, pinned to the taskbar, on the desktop. */
function shortcuts(): string[] {
  const appData = app.getPath("appData");
  const programs = path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs");
  const folders = [programs, path.join(appData, "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar"), app.getPath("desktop")];
  // A Start menu folder of its own, one level down.
  try {
    for (const entry of fs.readdirSync(programs, { withFileTypes: true })) if (entry.isDirectory()) folders.push(path.join(programs, entry.name));
  } catch {
    /* no Start menu */
  }
  const exe = process.execPath.toLowerCase();
  const found: string[] = [];
  for (const dir of folders) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.toLowerCase().endsWith(".lnk")) continue;
      const file = path.join(dir, name);
      try {
        if (shell.readShortcutLink(file).target.toLowerCase() === exe) found.push(file);
      } catch {
        /* not one it can read */
      }
    }
  }
  return found;
}

/** Points each shortcut at the icon, unless it does already (this runs at every start). */
function pointShortcuts(icon: string): void {
  for (const file of shortcuts()) {
    try {
      const now = shell.readShortcutLink(file);
      if ((now.icon ?? "").toLowerCase() === icon.toLowerCase() && (now.iconIndex ?? 0) === 0) continue;
      shell.writeShortcutLink(file, "update", { ...now, icon, iconIndex: 0 });
    } catch {
      /* a shortcut it may not change stays as it was */
    }
  }
}

/**
 * The icon the renderer drew, or the standard one (`null`): on the window, the Dock on a Mac, and on
 * Windows the installed app's shortcuts. `standard` is the icon file the window starts with.
 */
export function setAppIcon(win: BrowserWindow | null, input: unknown, standard: string | undefined): boolean {
  const request = readIconRequest(input);
  if (request === undefined) return false;
  try {
    const dir = path.join(app.getPath("userData"), "app-icon");
    let image: Electron.NativeImage | null = null;
    let ico: string | null = null;
    if (request) {
      fs.mkdirSync(dir, { recursive: true });
      ico = path.join(dir, `songsta-${request.key}.ico`);
      fs.writeFileSync(ico, icoOf(request.pictures));
      const largest = request.pictures[request.pictures.length - 1].png;
      image = process.platform === "win32" ? nativeImage.createFromPath(ico) : nativeImage.createFromBuffer(largest);
    }
    const shown = image ?? (standard ? nativeImage.createFromPath(standard) : null);
    if (shown && !shown.isEmpty()) {
      win?.setIcon(shown);
      if (process.platform === "darwin") app.dock?.setIcon(shown);
    }
    // Only the installed app's own shortcuts, never while it runs from the source.
    if (process.platform === "win32" && app.isPackaged) pointShortcuts(ico ?? process.execPath);
    // The pictures of other looks go: nothing points at them any more.
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      /* none yet */
    }
    for (const name of names) if (!ico || name !== path.basename(ico)) fs.rmSync(path.join(dir, name), { force: true });
    return true;
  } catch {
    return false;
  }
}
