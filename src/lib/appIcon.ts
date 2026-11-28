/**
 * Settings → Display → App icon (the user's wish, 2026-11-23): Songsta's icon with its logo, or the tile
 * behind it, in the accent colour, so it's quick to find in the taskbar. Drawn here from the brand's
 * icon at the sizes Windows asks for and handed to the main process (electron/app-icon.ts), which puts
 * it on the window and the installed app's shortcuts. Again at every start, and whenever the look or
 * the accent changes.
 */
import iconSvg from "../assets/brand/songsta-icon.svg?raw";
import { useSettings, type Accent, type AppIconLook } from "../stores/settings";

/** The accents as colours, as their dots in Settings show them. */
export const ACCENT_HEX: Record<Accent, string> = {
  violet: "#a78bfa",
  blue: "#60a5fa",
  teal: "#2dd4bf",
  green: "#4ade80",
  amber: "#fbbf24",
  coral: "#fb7185",
  pink: "#f472b6",
  white: "#ffffff",
};
const TILE = "#2a2b2c";
const MARK = "#ffffff";
/** Every accent is light enough for a dark mark on it (index.css). */
const DARK_MARK = "#111214";
const SIZES = [16, 20, 24, 32, 40, 48, 64, 256];

/** The icon's SVG in a look: its tile and its mark recoloured. */
export function iconSvgFor(look: AppIconLook, accent: Accent): string {
  if (look === "standard") return iconSvg;
  const colour = ACCENT_HEX[accent];
  const tile = look === "tile" ? colour : TILE;
  const mark = look === "logo" ? colour : DARK_MARK;
  return iconSvg.split(`fill="${TILE}"`).join(`fill="${tile}"`).split(`fill="${MARK}"`).join(`fill="${mark}"`);
}

/** The SVG as a picture for an <img>. */
export const iconUrlFor = (look: AppIconLook, accent: Accent): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconSvgFor(look, accent))}`;

async function pictureOf(url: string, size: number): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, size, size);
  return canvas.toDataURL("image/png");
}

let wanted = "";

async function apply(look: AppIconLook, accent: Accent): Promise<void> {
  const bridge = window.bytune;
  if (!bridge?.setAppIcon) return;
  const key = look === "standard" ? "standard" : `${look}-${accent}`;
  if (key === wanted) return;
  wanted = key;
  if (look === "standard") {
    await bridge.setAppIcon(null);
    return;
  }
  const url = iconUrlFor(look, accent);
  const pictures = await Promise.all(SIZES.map(async (size) => ({ size, data: await pictureOf(url, size) })));
  // Changed again while it was drawn: the newer one goes on instead.
  if (wanted === key) await bridge.setAppIcon({ key, pictures });
}

/** Puts the chosen icon on once the settings are read (the standard one too: it sets shortcuts left over right), then on every change. */
export function watchAppIcon(): () => void {
  const go = (): void => {
    const { appIcon, accent } = useSettings.getState();
    void apply(appIcon, accent).catch(() => {
      wanted = "";
    });
  };
  const off = useSettings.subscribe((s, before) => {
    if (s.appIcon !== before.appIcon || (s.appIcon !== "standard" && s.accent !== before.accent)) go();
  });
  if (useSettings.persist.hasHydrated()) go();
  const offHydrated = useSettings.persist.onFinishHydration(go);
  return () => {
    off();
    offHydrated();
  };
}
