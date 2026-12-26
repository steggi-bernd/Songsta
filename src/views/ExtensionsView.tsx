/**
 * Settings → Extensions (the user's pick of 2026-12-05, look B): what Songsta works with, built in and from
 * others, what there is to discover, who may do what, and what they did. A click opens a page of its own
 * for each (views/PluginView.tsx), also before it's installed.
 */
import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, ExternalLink, FolderOpen, House, Link2, Radio, Sparkles, X } from "lucide-react";
import type { PluginShown } from "../../electron/plugins";
import { Chip, errorText, NoteRow, pillMain, pillQuiet, PluginTile, pluginToast, rightText, saysOf, usePluginNotes, wordsOf } from "../components/PluginParts";
import { Pills } from "../components/primitives";
import { SettingsGroup, Switch } from "../components/SettingsChrome";
import { useHomeSync } from "../lib/homeSync";
import { T } from "../lib/i18n";
import { rightLines, type ListedPlugin } from "../lib/plugins";
import { usePlugins } from "../stores/plugins";
import { useSettings } from "../stores/settings";
import { useUI, type View } from "../stores/ui";
import { readStatus, type HaLoad } from "./HomeAssistantView";

const navigate = (view: View): void => useUI.getState().navigate(view);
const openPlugin = (id: string): void => navigate({ name: "plugin", param: id });

type Tab = "installed" | "discover" | "rights" | "log";
/** The part open last: coming back from a plugin's page finds it again. */
let lastTab: Tab = "installed";

export function openExtensions(tab: Tab = "installed"): void {
  lastTab = tab;
  navigate({ name: "settings", param: "extensions" });
}

/** A row that opens a page: tile, name and a line, then what's worth knowing at a glance, a switch and an arrow. */
function Row({ tile, title, small, line, tone, chips, on, setOn, open }: { tile: ReactNode; title: string; small?: string; line: string; tone?: "good" | "bad" | "plain"; chips?: ReactNode; on?: boolean; setOn?: (on: boolean) => void; open: () => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      data-search={`${title} ${line}`.toLowerCase()}
      onClick={open}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          open();
        }
      }}
      className="flex min-h-[62px] cursor-pointer items-center gap-3.5 px-4 py-3 transition-colors hover:bg-ink-hi/[0.04] active:bg-ink-hi/[0.07] [&+&]:border-t [&+&]:border-ink-hi/[0.08]"
    >
      {tile}
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-bold text-ink-hi [overflow-wrap:anywhere]">
          {title}
          {small && <span className="ml-1.5 text-[12px] font-medium text-ink-dim">{small}</span>}
        </div>
        <div className={`mt-0.5 text-[12.5px] leading-snug [overflow-wrap:anywhere] ${tone === "bad" ? "text-[#fda4af]" : "text-ink-dim"}`}>{line}</div>
        {chips && <div className="mt-1.5 flex flex-wrap gap-1.5">{chips}</div>}
      </div>
      {setOn && <Switch checked={on === true} onChange={setOn} label={title} />}
      <ChevronRight className="h-5 w-5 shrink-0 text-ink-dim/70" />
    </div>
  );
}

/** How Songsta and Home Assistant stand, in a line. */
function useHaLine(): string {
  const [load, setLoad] = useState<HaLoad>({ state: "loading" });
  const service = useHomeSync((s) => s.service);
  const home = useHomeSync((s) => s.home);
  const address = useHomeSync((s) => s.address);
  const needsUser = useHomeSync((s) => s.needsUser);
  useEffect(() => {
    let alive = true;
    setLoad({ state: "loading" });
    void readStatus().then((next) => alive && setLoad(next));
    return () => {
      alive = false;
    };
  }, [address, home, needsUser]);
  if (home) return T("Needs the sync service next to your Jellyfin server");
  if (load.state === "ok") {
    if (!load.status.linked) return T("Songsta in your rooms, by voice and in automations");
    return load.status.connected ? T("Connected through the sync service") : T("Linked, but Home Assistant isn't answering");
  }
  if (load.state === "missing" || (service && !service.features?.includes("ha"))) return T("Needs a newer sync service");
  return load.state === "loading" ? T("Songsta in your rooms, by voice and in automations") : T("Needs the sync service next to your Jellyfin server");
}

function BuiltIn() {
  const ha = useHaLine();
  const discord = useSettings((s) => s.discordPresence);
  const setDiscord = useSettings((s) => s.setDiscordPresence);
  const ownOnly = useSettings((s) => s.netOwnOnly);
  const genius = useSettings((s) => !s.netOwnOnly && !s.netOff.includes("genius"));
  const setService = useSettings((s) => s.setServiceOn);
  return (
    <SettingsGroup header={T("Built in")}>
      <Row tile={<PluginTile glyph={House} color="#5eead4" name="Home Assistant" />} title="Home Assistant" line={ha} open={() => navigate({ name: "homeassistant" })} />
      <Row tile={<PluginTile glyph={Radio} color="#a78bfa" name="Discord" />} title={T("Discord status")} line={T("Shows your friends what you're listening to")} on={discord} setOn={setDiscord} open={() => openPlugin("discord")} />
      <Row
        tile={<PluginTile glyph={Sparkles} color="#fbbf24" name="Genius" />}
        title="Genius"
        line={ownOnly ? T("Off: only your own servers are allowed (Network & privacy)") : T("What songs are about, and who made them")}
        on={genius}
        setOn={ownOnly ? undefined : (on) => setService("genius", on)}
        open={() => openPlugin("genius")}
      />
    </SettingsGroup>
  );
}

function PluginRow({ plugin: p }: { plugin: PluginShown }) {
  const words = wordsOf(p.manifest);
  const name = p.manifest?.name ?? p.id;
  const says = saysOf(p);
  const update = p.update;
  return (
    <Row
      tile={<PluginTile icon={p.icon} color={p.manifest?.color ?? "#a78bfa"} name={name} />}
      title={name}
      small={p.version}
      line={says ? says.text : words(p.manifest?.description ?? "")}
      tone={says?.tone}
      chips={
        update || !p.checked ? (
          <>
            {!p.checked && <Chip>{T("not checked")}</Chip>}
            {update && !update.more && <Chip tone="news">{T("Update {version}", { version: update.manifest.version })}</Chip>}
            {update?.more && <Chip tone="warn">{T("Update {version} wants more: {what}", { version: update.manifest.version, what: rightLines(update.more).map(rightText).join(", ") })}</Chip>}
          </>
        ) : undefined
      }
      on={p.on}
      setOn={p.manifest ? (on) => void window.bytune?.plugins.setOn(p.id, on).catch(pluginToast) : undefined}
      open={() => openPlugin(p.id)}
    />
  );
}

function InstalledTab({ discover }: { discover: () => void }) {
  const installed = usePlugins((s) => s.installed);
  const without = usePlugins((s) => s.without);
  return (
    <>
      {without && (
        <div className="mt-5 rounded-2xl bg-[#fbbf24]/[0.1] px-4 py-3 text-[13px] leading-relaxed text-[#fcd34d]">
          {T("Songsta was started without plugins. Start it the usual way, and they run again.")}
        </div>
      )}
      <BuiltIn />
      {installed.length ? (
        <SettingsGroup header={T("By others")} footer={T("A click opens a plugin's page: what it does, how to set it up, its commands and its rights.")}>
          {installed.map((p) => (
            <PluginRow key={p.id} plugin={p} />
          ))}
        </SettingsGroup>
      ) : (
        <SettingsGroup header={T("By others")}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4">
            <p className="min-w-[220px] flex-1 text-[13px] leading-relaxed text-ink-dim">{T("None yet. Plugins add what Songsta itself doesn't do, and only what you allow them.")}</p>
            <button onClick={discover} className={pillQuiet}>
              {T("Discover plugins")}
            </button>
          </div>
        </SettingsGroup>
      )}
    </>
  );
}

function ListedRow({ plugin }: { plugin: ListedPlugin }) {
  const words = wordsOf(plugin);
  return (
    <Row
      tile={<PluginTile icon={plugin.icon} color={plugin.color} name={plugin.name} />}
      title={plugin.name}
      small={plugin.version}
      line={`${words(plugin.description)} · ${T("by {name}", { name: plugin.author })}`}
      open={() => openPlugin(plugin.id)}
    />
  );
}

const DOCS = "https://github.com/steggi-bernd/Songsta/tree/HEAD/plugins#readme";

/** An address on GitHub, or a folder here for whoever writes one: looked at first, installed from its page. */
function FromElsewhere() {
  const [address, setAddress] = useState("");
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState("");
  const look = (how: () => Promise<Parameters<ReturnType<typeof usePlugins.getState>["keepOffer"]>[0] | null | undefined>): void => {
    if (looking) return;
    setLooking(true);
    setProblem("");
    void how()
      .then((offer) => {
        if (!offer) return;
        usePlugins.getState().keepOffer(offer);
        openPlugin(`offer:${offer.manifest.id}`);
      })
      .catch((err) => setProblem(errorText(err)))
      .finally(() => setLooking(false));
  };
  return (
    <SettingsGroup header={T("From elsewhere")} footer={T("You see what it does and what it wants to be allowed before anything is installed.")}>
      <form
        className="flex flex-wrap items-center gap-2 px-4 py-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (address.trim()) look(async () => window.bytune?.plugins.look({ github: address }));
        }}
      >
        <Link2 className="h-[18px] w-[18px] shrink-0 text-ink-dim" />
        <input
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setProblem("");
          }}
          placeholder="github.com/name/plugin"
          aria-label={T("A plugin's address on GitHub")}
          spellCheck={false}
          className="h-9 min-w-[180px] flex-1 rounded-lg border border-ink-hi/10 bg-ink-hi/[0.05] px-3 text-[13px] text-ink-hi outline-none placeholder:text-ink-faint focus:border-ink-hi/25"
        />
        <button type="submit" disabled={looking || !address.trim()} className={pillMain}>
          {looking ? T("Looking…") : T("Look at it")}
        </button>
        {problem && <p className="w-full pl-7 text-[12.5px] text-[#fda4af]">{problem}</p>}
      </form>
      <div className="flex flex-wrap items-center gap-2 border-t border-ink-hi/[0.08] px-4 py-3.5">
        <p className="min-w-[200px] flex-1 text-[12.5px] leading-snug text-ink-dim">{T("Do you write one yourself? Songsta runs it straight from its folder.")}</p>
        <button onClick={() => look(async () => window.bytune?.plugins.pickFolder())} disabled={looking} className={pillQuiet}>
          <FolderOpen className="h-3.5 w-3.5" />
          {T("Choose a folder")}
        </button>
        <button onClick={() => window.open(DOCS, "_blank", "noopener,noreferrer")} className={pillQuiet}>
          <ExternalLink className="h-3.5 w-3.5" />
          {T("How to write one")}
        </button>
      </div>
    </SettingsGroup>
  );
}

function DiscoverTab() {
  const known = usePlugins((s) => s.known);
  const installed = usePlugins((s) => s.installed);
  const refresh = usePlugins((s) => s.refresh);
  useEffect(() => void refresh(), [refresh]);
  const fresh = known.filter((k) => !installed.some((p) => p.id === k.id && p.manifest));
  return (
    <>
      <SettingsGroup header={T("Looked through by Songsta")}>
        {fresh.length ? (
          fresh.map((p) => <ListedRow key={p.id} plugin={p} />)
        ) : (
          <p className="px-4 py-4 text-[13px] text-ink-dim">{T("You have all of them already.")}</p>
        )}
      </SettingsGroup>
      <FromElsewhere />
    </>
  );
}

/** Right by right: which plugins have it. */
function RightsTab() {
  const installed = usePlugins((s) => s.installed);
  const byRight = new Map<string, { text: string; careful: boolean; who: PluginShown[] }>();
  for (const p of installed) {
    for (const line of rightLines(p.rights, !!p.manifest?.menu.length)) {
      const key = `${line.id}${line.host ?? ""}`;
      const had = byRight.get(key) ?? { text: rightText(line), careful: line.careful, who: [] };
      had.who.push(p);
      byRight.set(key, had);
    }
  }
  return (
    <>
      <SettingsGroup header={T("Who may do what")} footer={T("A right is given when you install a plugin, and goes when you remove it. A newer version that wants more asks again.")}>
        {byRight.size ? (
          [...byRight.entries()].map(([key, r]) => (
            <div key={key} data-search={r.text.toLowerCase()} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 [&+&]:border-t [&+&]:border-ink-hi/[0.08]">
              <span className="min-w-[180px] flex-1 text-[13.5px] text-ink-hi">{r.text}</span>
              <span className="flex flex-wrap gap-1.5">
                {r.who.map((p) => (
                  <button key={p.id} onClick={() => openPlugin(p.id)} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink-hi/[0.08] pl-1 pr-3 text-[12px] font-semibold text-ink-hi hover:bg-ink-hi/[0.14]">
                    <PluginTile icon={p.icon} color={p.manifest?.color ?? "#a78bfa"} name={p.manifest?.name ?? p.id} size={20} />
                    {p.manifest?.name ?? p.id}
                  </button>
                ))}
              </span>
            </div>
          ))
        ) : (
          <p className="px-4 py-4 text-[13px] text-ink-dim">{T("No plugin has any rights here.")}</p>
        )}
      </SettingsGroup>
      <SettingsGroup header={T("What no plugin can do")}>
        <ul className="space-y-2 px-4 py-3.5 text-[13px] text-ink-hi/80">
          {[T("Open files or start programs"), T("See your logins, or other plugins"), T("Load more code later than what you installed"), T("Talk to addresses it didn't name")].map((line) => (
            <li key={line} className="flex items-start gap-2.5">
              <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-dim" />
              {line}
            </li>
          ))}
        </ul>
      </SettingsGroup>
    </>
  );
}

function LogTab() {
  const notes = usePluginNotes();
  const installed = usePlugins((s) => s.installed);
  const known = usePlugins((s) => s.known);
  const nameOf = (id: string): string => installed.find((p) => p.id === id)?.manifest?.name ?? known.find((k) => k.id === id)?.name ?? id;
  return (
    <SettingsGroup header={T("What they did")} footer={T("Kept on this computer only, the newest 300 lines.")}>
      <div className="px-4 py-2">
        {notes?.map((n, i) => <NoteRow key={`${n.at}-${i}`} note={n} name={nameOf(n.id)} />)}
        {notes && !notes.length && <p className="py-2 text-[13px] text-ink-dim">{T("Nothing yet.")}</p>}
        {!!notes?.length && (
          <button onClick={() => void window.bytune?.plugins.clearNotes()} className={`${pillQuiet} my-2`}>
            {T("Clear")}
          </button>
        )}
      </div>
    </SettingsGroup>
  );
}

export function ExtensionsBlock() {
  const [tab, setTab] = useState<Tab>(lastTab);
  const count = usePlugins((s) => s.installed.length);
  const refresh = usePlugins((s) => s.refresh);
  const pick = (to: Tab): void => {
    lastTab = to;
    setTab(to);
  };
  // Newer versions of what's here: looked for when this page shows, a few times a day at most.
  useEffect(() => {
    if (count) void refresh();
  }, [count > 0, refresh]);
  return (
    <>
      <div className="px-1 pt-5">
        <Pills<Tab>
          value={tab}
          onChange={pick}
          options={[
            { key: "installed", label: T("Installed"), count: count || undefined },
            { key: "discover", label: T("Discover") },
            { key: "rights", label: T("Rights") },
            { key: "log", label: T("Log") },
          ]}
        />
      </div>
      {tab === "installed" && <InstalledTab discover={() => pick("discover")} />}
      {tab === "discover" && <DiscoverTab />}
      {tab === "rights" && <RightsTab />}
      {tab === "log" && <LogTab />}
    </>
  );
}

