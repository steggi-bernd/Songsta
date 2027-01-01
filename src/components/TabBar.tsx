import { Disc3, Home, Library, ListMusic, Music2 } from "lucide-react";
import { T } from "../lib/i18n";
import { useUI } from "../stores/ui";

/**
 * The tabs at the foot of a small window (lib/windowStage.ts), as on the phone: with no room for the side
 * panels, the library, the song and the queue are pages here. They stand under the player bar.
 */
export function TabBar() {
  const view = useUI((s) => s.view.name);
  const pane = useUI((s) => s.pane);
  const panel = useUI((s) => s.rightPanel);
  const navigate = useUI((s) => s.navigate);
  const showPane = useUI((s) => s.showPane);
  const tabs = [
    { key: "home", label: T("Home"), icon: Home, on: !pane && view === "home", go: () => navigate({ name: "home" }) },
    { key: "explore", label: T("Explore"), icon: Disc3, on: !pane && (view === "explore" || view === "genre"), go: () => navigate({ name: "explore" }) },
    { key: "library", label: T("Library"), icon: Library, on: pane === "library", go: () => showPane("library") },
    { key: "song", label: T("Song"), icon: Music2, on: pane === "panel" && panel === "details", go: () => showPane("details") },
    { key: "queue", label: T("Queue"), icon: ListMusic, on: pane === "panel" && panel === "queue", go: () => showPane("queue") },
  ];
  return (
    <nav aria-label="Songsta" className="grid h-[58px] shrink-0 grid-cols-5 border-t border-white/[0.08] bg-black animate-rise-in">
      {tabs.map(({ key, label, icon: Icon, on, go }) => (
        <button
          key={key}
          onClick={go}
          aria-current={on ? "page" : undefined}
          className={`flex min-w-0 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
            on ? "text-white" : "text-white/60 hover:text-white"
          }`}
        >
          <Icon className="h-[21px] w-[21px] shrink-0" strokeWidth={on ? 2.4 : 2} />
          <span className="max-w-full truncate">{label}</span>
        </button>
      ))}
    </nav>
  );
}
