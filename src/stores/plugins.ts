/** The plugins as the pages and menus show them (Settings → Extensions); the main process keeps them (electron/plugins.ts). */
import { create } from "zustand";
import type { PluginOffer } from "../../electron/plugin-store";
import type { PluginsShown } from "../../electron/plugins";

interface PluginsState extends PluginsShown {
  loaded: boolean;
  /** looked at, not installed yet, by their id */
  offers: Record<string, PluginOffer>;
  keepOffer(offer: PluginOffer): void;
  dropOffer(id: string): void;
  load(): Promise<void>;
  /** the same, once Songsta's list and newer versions were looked for */
  refresh(): Promise<void>;
}

export const usePlugins = create<PluginsState>()((set) => ({
  installed: [],
  known: [],
  without: false,
  listening: false,
  loaded: false,
  offers: {},
  keepOffer: (offer) => set((s) => ({ offers: { ...s.offers, [offer.manifest.id]: offer } })),
  dropOffer: (id) => set((s) => ({ offers: Object.fromEntries(Object.entries(s.offers).filter(([had]) => had !== id)) })),
  async load() {
    const shown = await window.bytune?.plugins?.list().catch(() => null);
    if (shown) set({ ...shown, loaded: true });
  },
  async refresh() {
    const shown = await window.bytune?.plugins?.refresh().catch(() => null);
    if (shown) set({ ...shown, loaded: true });
  },
}));
