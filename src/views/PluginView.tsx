/**
 * A plugin's page (Settings → Extensions; the user's pick of 2026-12-05): what it does, how to set it up, its
 * commands, its rights, what it did and its versions; and the same page before it's installed, with what it
 * may and may not do. The two that are built in, Discord and Genius, have theirs here too.
 *
 * param: a plugin's id, "discord" or "genius", or "offer:<id>" for one just looked at.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, ExternalLink, Radio, RefreshCw, ShieldCheck, Sparkles, TriangleAlert, X, type LucideIcon } from "lucide-react";
import type { PluginOffer } from "../../electron/plugin-store";
import type { PluginShown } from "../../electron/plugins";
import { DiscordGroup } from "../components/DiscordGroup";
import { Chip, errorText, NoteRow, pillMain, pillQuiet, pillRose, PluginTile, pluginToast, RightChips, rightText, saysOf, usePluginNotes, wordsOf } from "../components/PluginParts";
import { Pills } from "../components/primitives";
import { Switch } from "../components/SettingsChrome";
import { fmtBytes } from "../lib/format";
import { T } from "../lib/i18n";
import { NET_SERVICES } from "../lib/netServices";
import { noRights, rightLines, stepsDone, type PluginField, type PluginManifest, type PluginRights, type PluginStep } from "../lib/plugins";
import { usePlugins } from "../stores/plugins";
import { useSettings } from "../stores/settings";
import { useUI } from "../stores/ui";
import { openExtensions } from "./ExtensionsView";

const open = (address: string): void => void window.open(address, "_blank", "noopener,noreferrer");

/* ============================================================ the page's frame */

function Crumbs({ discover }: { discover?: boolean }) {
  const trail = [
    { label: T("Settings"), go: () => useUI.getState().navigate({ name: "settings" }) },
    { label: T("Extensions"), go: () => openExtensions() },
    ...(discover ? [{ label: T("Discover"), go: () => openExtensions("discover") }] : []),
  ];
  return (
    <nav aria-label={T("Where you are")} className="flex flex-wrap items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-dim">
      {trail.map((c, i) => (
        <span key={c.label} className="inline-flex items-center gap-1">
          {i > 0 && <ChevronRight className="h-3 w-3 opacity-70" />}
          <button onClick={c.go} className="uppercase hover:text-ink-hi">
            {c.label}
          </button>
        </span>
      ))}
    </nav>
  );
}

function Head({ tile, name, chip, line, says, trailing }: { tile: ReactNode; name: string; chip?: ReactNode; line: ReactNode; says?: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
      {tile}
      <div className="min-w-[220px] flex-1">
        <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 font-display text-[30px] font-black leading-tight tracking-[-0.03em] text-ink-hi">
          <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
          <span className="font-sans tracking-normal">{chip}</span>
        </h1>
        <div className="mt-1 text-[13px] text-ink-dim">{line}</div>
        {says}
      </div>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl bg-panel p-4">
      <h2 className="mb-2 text-[14px] font-bold text-ink-hi">{title}</h2>
      {children}
    </section>
  );
}

const text = "text-[13px] leading-relaxed text-ink-hi/75 [overflow-wrap:anywhere]";

/** Two columns where the page has the room, one under the other where it hasn't. */
function Columns({ left, right }: { left: ReactNode; right: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(true);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const look = (): void => setWide(el.clientWidth >= 640);
    look();
    const seen = new ResizeObserver(look);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return (
    <div ref={root} className={`mt-6 grid items-start gap-4 ${wide ? "grid-cols-[1.3fr_1fr]" : ""}`}>
      <div className="grid min-w-0 gap-4">{left}</div>
      <div className="grid min-w-0 gap-4">{right}</div>
    </div>
  );
}

const Page = ({ children }: { children: ReactNode }) => <div className="mx-auto max-w-[860px] pb-14">{children}</div>;

const SourceLink = ({ page }: { page: string }) =>
  page ? (
    <button onClick={() => open(page)} className="inline-flex items-center gap-1 font-medium text-ink-hi/80 underline-offset-2 hover:text-ink-hi hover:underline">
      {/^https:\/\/github\.com\//.test(page) ? T("Source on GitHub") : T("Source")}
      <ExternalLink className="h-3 w-3" />
    </button>
  ) : null;

const CheckedChip = ({ checked }: { checked: boolean }) =>
  checked ? (
    <Chip tone="good" icon={ShieldCheck} title={T("Songsta looked through exactly this version")}>
      {T("checked")}
    </Chip>
  ) : (
    <Chip tone="warn">{T("not checked")}</Chip>
  );

const Versions = ({ manifest, words }: { manifest: PluginManifest; words: (t: string) => string }) =>
  manifest.changes.length ? (
    <Card title={T("Versions")}>
      <div className="space-y-2">
        {manifest.changes.slice(0, 5).map((c) => (
          <div key={c.version} className="flex gap-3 text-[12.5px]">
            <span className="w-[46px] shrink-0 font-semibold tabular-nums text-ink-hi">{c.version}</span>
            <span className="min-w-0 text-ink-dim [overflow-wrap:anywhere]">{words(c.text)}</span>
          </div>
        ))}
      </div>
    </Card>
  ) : null;

const What = ({ manifest, words }: { manifest: PluginManifest; words: (t: string) => string }) => (
  <Card title={T("What it does")}>
    <p className={`${text} whitespace-pre-line`}>{words(manifest.about || manifest.description)}</p>
  </Card>
);

/* ============================================================ setting it up */

function TextField({ plugin, field, words }: { plugin: PluginShown; field: PluginField; words: (t: string) => string }) {
  const secret = field.type === "secret";
  const kept = plugin.values[field.key];
  const [value, setValue] = useState(secret ? "" : String(kept ?? ""));
  const [changing, setChanging] = useState(false);
  useEffect(() => {
    if (!secret) setValue(String(kept ?? ""));
  }, [kept, secret]);
  const save = (): void => {
    if (secret ? !value.trim() : value === String(kept ?? "")) return;
    void window.bytune?.plugins
      .setValue(plugin.id, field.key, value)
      .then(() => {
        if (secret) {
          setValue("");
          setChanging(false);
        }
      })
      .catch(pluginToast);
  };
  if (secret && kept && !changing) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex h-9 min-w-[150px] items-center rounded-lg border border-ink-hi/10 bg-ink-hi/[0.05] px-3 text-[13px] tracking-[0.2em] text-ink-dim">••••••••</span>
        <button onClick={() => setChanging(true)} className={pillQuiet}>
          {T("Change")}
        </button>
      </div>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <input
        type={secret ? "password" : "text"}
        autoComplete="off"
        spellCheck={false}
        value={value}
        autoFocus={changing}
        onChange={(e) => setValue(e.target.value)}
        onBlur={secret ? undefined : save}
        placeholder={words(field.placeholder ?? field.label)}
        aria-label={words(field.label)}
        className="h-9 min-w-[150px] max-w-[320px] flex-1 rounded-lg border border-ink-hi/10 bg-ink-hi/[0.05] px-3 text-[13px] text-ink-hi outline-none placeholder:text-ink-faint focus:border-ink-hi/25"
      />
      {secret && (
        <button type="submit" disabled={!value.trim()} className={pillQuiet}>
          {T("Save")}
        </button>
      )}
      {secret && changing && (
        <button type="button" onClick={() => setChanging(false)} className={pillQuiet}>
          {T("Cancel")}
        </button>
      )}
    </form>
  );
}

const isOption = (s: PluginStep): boolean => s.field?.type === "switch" || s.field?.type === "choice";

function Setup({ plugin, manifest, words }: { plugin: PluginShown; manifest: PluginManifest; words: (t: string) => string }) {
  if (!manifest.setup.length) return null;
  const done = stepsDone(manifest.setup, plugin.values);
  const steps = manifest.setup.map((step, i) => ({ step, done: done[i] })).filter((s) => !isOption(s.step));
  const options = manifest.setup.filter(isOption);
  const set = (key: string, value: string | boolean): void => void window.bytune?.plugins.setValue(plugin.id, key, value).catch(pluginToast);
  return (
    <Card title={T("Setting it up")}>
      <ol className="space-y-3.5">
        {steps.map(({ step, done: isDone }, i) => (
          <li key={step.text} className="flex gap-3">
            <span className={`mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-bold ${isDone ? "bg-[#5eead4]/[0.16] text-[#99f6e4]" : "bg-ink-hi/[0.1] text-ink-hi"}`}>{isDone ? <Check className="h-3.5 w-3.5" /> : i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-medium leading-snug text-ink-hi [overflow-wrap:anywhere]">{words(step.text)}</div>
              {step.hint && <div className="mt-0.5 text-[12px] leading-snug text-ink-dim">{words(step.hint)}</div>}
              {(step.link || step.field || step.button) && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {step.link && (
                    <button onClick={() => open(step.link as string)} className={pillQuiet}>
                      {T("Open {host}", { host: new URL(step.link).hostname })}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {step.field && <TextField plugin={plugin} field={step.field} words={words} />}
                  {step.button && (
                    <button
                      disabled={plugin.state.state !== "running"}
                      onClick={() => void window.bytune?.plugins.press(plugin.id, (step.button as { key: string }).key).catch(pluginToast)}
                      className={pillQuiet}
                    >
                      {words(step.button.label)}
                    </button>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {options.length > 0 && (
        <div className={steps.length ? "mt-4 border-t border-ink-hi/[0.08] pt-1" : ""}>
          {options.map((s) => {
            const field = s.field as PluginField;
            return (
              <div key={field.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
                <div className="min-w-[170px] flex-1">
                  <div className="text-[13.5px] font-medium leading-snug text-ink-hi [overflow-wrap:anywhere]">{words(s.text)}</div>
                  {s.hint && <div className="mt-0.5 text-[12px] leading-snug text-ink-dim">{words(s.hint)}</div>}
                </div>
                {field.type === "switch" ? (
                  <Switch checked={plugin.values[field.key] === true} onChange={(v) => set(field.key, v)} label={words(field.label)} />
                ) : (
                  <Pills size="sm" value={String(plugin.values[field.key] ?? "")} onChange={(v) => set(field.key, v)} options={(field.options ?? []).map((o) => ({ key: o.value, label: words(o.label) }))} />
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/* ============================================================ an installed one */

function UpdateCard({ offer }: { offer: PluginOffer }) {
  const words = wordsOf(offer.manifest);
  const change = offer.manifest.changes.find((c) => c.version === offer.manifest.version);
  const [busy, setBusy] = useState(false);
  return (
    <div className={`mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl px-4 py-3.5 ${offer.more ? "bg-[#fbbf24]/[0.1]" : "bg-[#93c5fd]/[0.1]"}`}>
      <div className="min-w-[220px] flex-1">
        <div className="text-[14px] font-bold text-ink-hi">
          {T("Version {version} is here", { version: offer.manifest.version })} {!offer.checked && <Chip tone="warn">{T("not checked")}</Chip>}
        </div>
        {change && <div className="mt-0.5 text-[12.5px] leading-snug text-ink-dim">{words(change.text)}</div>}
        {offer.more && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12.5px] text-[#fcd34d]">
            {T("It wants to be allowed more:")}
            <RightChips rights={offer.more} asked />
          </div>
        )}
      </div>
      <button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void window.bytune?.plugins
            .install(offer.ticket)
            .catch(pluginToast)
            .finally(() => setBusy(false));
        }}
        className={pillMain}
      >
        {offer.more ? T("Allow and update") : T("Install the update")}
      </button>
    </div>
  );
}

function InstalledPage({ plugin }: { plugin: PluginShown & { manifest: PluginManifest } }) {
  const { manifest, id } = plugin;
  const words = wordsOf(manifest);
  const notes = usePluginNotes(id);
  const says = saysOf(plugin);
  const [looking, setLooking] = useState(false);
  const toast = useUI.getState().toast;
  const lookAgain = (): void => {
    setLooking(true);
    void window.bytune?.plugins
      .update(id)
      .then((r) => {
        if (r.installed) toast(T("Loaded again from its folder"));
        else if (!r.offer) toast(plugin.from === "folder" ? T("Nothing changed in its folder") : T("This is the newest version"));
      })
      .catch(pluginToast)
      .finally(() => setLooking(false));
  };
  const remove = (): void =>
    useUI.getState().openDialog({
      title: T("Remove {name}?", { name: manifest.name }),
      body: T("What you filled in and what it kept go too."),
      confirmLabel: T("Remove"),
      danger: true,
      onConfirm: () =>
        void window.bytune?.plugins
          .remove(id)
          .then(() => openExtensions())
          .catch(pluginToast),
    });
  return (
    <Page>
      <Crumbs />
      <Head
        tile={<PluginTile icon={plugin.icon} color={manifest.color} name={manifest.name} size={64} />}
        name={manifest.name}
        chip={<CheckedChip checked={plugin.checked} />}
        line={
          <span className="flex flex-wrap items-center gap-x-1.5">
            {T("Version {version}", { version: plugin.version })} · {T("by {name}", { name: manifest.author })}
            {plugin.page && <span>·</span>}
            <SourceLink page={plugin.page} />
          </span>
        }
        says={
          says && (
            <div className="mt-1.5 flex items-center gap-2 text-[12.5px]">
              <span className={`h-2 w-2 shrink-0 rounded-full ${says.tone === "good" ? "bg-[#5eead4]" : says.tone === "bad" ? "bg-[#fda4af]" : "bg-ink-hi/30"}`} />
              <span className={says.tone === "bad" ? "text-[#fda4af]" : "text-ink-hi/80"}>{says.text}</span>
            </div>
          )
        }
        trailing={<Switch checked={plugin.on} onChange={(on) => void window.bytune?.plugins.setOn(id, on).catch(pluginToast)} label={manifest.name} />}
      />
      {plugin.update && <UpdateCard offer={plugin.update} />}
      <Columns
        left={
          <>
            <What manifest={manifest} words={words} />
            <Setup plugin={plugin} manifest={manifest} words={words} />
            {manifest.howto.length > 0 && (
              <Card title={T("Commands and good to know")}>
                <div className="space-y-2">
                  {manifest.howto.map((line) => (
                    <p key={line} className={text}>
                      {words(line)}
                    </p>
                  ))}
                </div>
              </Card>
            )}
          </>
        }
        right={
          <>
            <Card title={T("Rights")}>
              <div className="flex flex-wrap gap-1.5">
                <RightChips rights={plugin.rights} menu={manifest.menu.length > 0} checks />
              </div>
            </Card>
            <Card title={T("Log")}>
              <div className="-my-2">
                {notes?.slice(0, 5).map((n, i) => <NoteRow key={`${n.at}-${i}`} note={n} />)}
                {notes && !notes.length && <p className="py-2 text-[12.5px] text-ink-dim">{T("Nothing yet.")}</p>}
              </div>
              {notes && notes.length > 5 && (
                <button onClick={() => openExtensions("log")} className="mt-2 text-[12.5px] font-semibold text-ink-dim hover:text-ink-hi">
                  {T("Show all")}
                </button>
              )}
            </Card>
            <Versions manifest={manifest} words={words} />
            <div className="flex flex-wrap gap-2">
              <button onClick={lookAgain} disabled={looking} className={pillQuiet}>
                <RefreshCw className={`h-3.5 w-3.5 ${looking ? "animate-spin" : ""}`} />
                {plugin.from === "folder" ? T("Load again") : T("Look for an update")}
              </button>
              <button onClick={remove} className={pillRose}>
                {T("Remove")}
              </button>
            </div>
          </>
        }
      />
    </Page>
  );
}

/* ============================================================ before it's installed */

function MayNot({ rights }: { rights: PluginRights }) {
  const lines = [
    T("Open files or start programs"),
    T("See your logins, or other plugins"),
    ...(rights.history ? [] : [T("See your listening history")]),
    ...(rights.home ? [] : [T("Reach devices in your home network")]),
    rights.internet?.length ? T("Talk to any other address") : T("Reach the internet"),
  ];
  return (
    <Card title={T("What it can't do")}>
      <ul className="space-y-1.5">
        {lines.map((line) => (
          <li key={line} className="flex items-start gap-2.5 text-[13px] text-ink-hi/75">
            <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-dim" />
            {line}
          </li>
        ))}
      </ul>
    </Card>
  );
}

const WHY: Record<string, string> = {
  playlists: "It can add to your playlists, make new ones, and change your likes. They sync to your other devices.",
  history: "It sees every song you ever played, and when.",
  home: "It can speak to anything in your home network: speakers, lights, servers.",
};

function OfferPage({ offer, lost, remove }: { offer: PluginOffer; lost?: boolean; remove?: () => void }) {
  const { manifest } = offer;
  const words = wordsOf(manifest);
  const [busy, setBusy] = useState(false);
  const install = (): void => {
    setBusy(true);
    void window.bytune?.plugins
      .install(offer.ticket)
      .then(async () => {
        await usePlugins.getState().load();
        usePlugins.getState().dropOffer(manifest.id);
        useUI.getState().toast(T("{name} is installed", { name: manifest.name }), "success");
      })
      .catch(pluginToast)
      .finally(() => setBusy(false));
  };
  const lines = rightLines(manifest.rights, manifest.menu.length > 0);
  return (
    <Page>
      <Crumbs discover />
      <Head
        tile={<PluginTile icon={offer.icon} color={manifest.color} name={manifest.name} size={64} />}
        name={manifest.name}
        chip={<CheckedChip checked={offer.checked} />}
        line={
          <span className="flex flex-wrap items-center gap-x-1.5">
            {T("Version {version}", { version: manifest.version })} · {T("by {name}", { name: manifest.author })} · {fmtBytes(offer.size)}
            {offer.page && <span>·</span>}
            <SourceLink page={offer.page} />
          </span>
        }
        trailing={
          <button onClick={install} disabled={busy} className={pillMain}>
            {lost ? T("Install again") : offer.installed ? T("Replace {version}", { version: offer.installed }) : T("Install")}
          </button>
        }
      />
      {lost && (
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-[#fbbf24]/[0.1] px-4 py-3.5 text-[13px] leading-relaxed text-[#fcd34d]">
          <span className="min-w-[220px] flex-1">{T("You had it, but its files aren't on this computer. Install it again; what you filled in stays.")}</span>
          <button onClick={remove} className={pillQuiet}>
            {T("Remove")}
          </button>
        </div>
      )}
      <Columns
        left={
          <>
            <What manifest={manifest} words={words} />
            {manifest.setup.some((s) => !isOption(s)) && (
              <Card title={T("Setting it up afterwards")}>
                <ol className="space-y-2">
                  {manifest.setup.filter((s) => !isOption(s)).map((step, i) => (
                    <li key={step.text} className="flex gap-3 text-[13px] text-ink-hi/75">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ink-hi/[0.1] text-[11px] font-bold text-ink-hi">{i + 1}</span>
                      <span className="min-w-0 [overflow-wrap:anywhere]">{words(step.text)}</span>
                    </li>
                  ))}
                </ol>
              </Card>
            )}
            {manifest.howto.length > 0 && (
              <Card title={T("What it brings along")}>
                <div className="space-y-2">
                  {manifest.howto.map((line) => (
                    <p key={line} className={text}>
                      {words(line)}
                    </p>
                  ))}
                </div>
              </Card>
            )}
            <Versions manifest={manifest} words={words} />
          </>
        }
        right={
          <>
            <Card title={T("What it may do")}>
              {noRights(manifest.rights) && !manifest.menu.length ? (
                <p className={text}>{T("It asks for nothing.")}</p>
              ) : (
                <ul className="space-y-2.5">
                  {lines.map((line) => (
                    <li key={`${line.id}${line.host ?? ""}`} className="text-[13px]">
                      <div className="flex flex-wrap items-center gap-2 font-medium text-ink-hi">
                        <Check className="h-3.5 w-3.5 shrink-0 text-ink-dim" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{rightText(line)}</span>
                        {line.careful && <Chip tone="warn">{T("think about it")}</Chip>}
                      </div>
                      {WHY[line.id] && <p className="mt-0.5 pl-[22px] text-[12px] leading-snug text-ink-dim">{T(WHY[line.id])}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <MayNot rights={manifest.rights} />
            {!offer.checked && (
              <div className="flex gap-3 rounded-2xl bg-[#fbbf24]/[0.1] p-4 text-[12.5px] leading-relaxed text-[#fcd34d]">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{T("Not checked: nobody at Songsta looked through this version. Install only what you know.")}</span>
              </div>
            )}
          </>
        }
      />
    </Page>
  );
}

/* ============================================================ the built-in ones */

function BuiltInPage({ glyph, color, name, line, on, setOn, children }: { glyph: LucideIcon; color: string; name: string; line: string; on?: boolean; setOn?: (on: boolean) => void; children: ReactNode }) {
  return (
    <Page>
      <Crumbs />
      <Head tile={<PluginTile glyph={glyph} color={color} name={name} size={64} />} name={name} chip={<Chip>{T("Built in")}</Chip>} line={line} trailing={setOn && <Switch checked={on === true} onChange={setOn} label={name} />} />
      {children}
    </Page>
  );
}

function GeniusPage() {
  const ownOnly = useSettings((s) => s.netOwnOnly);
  const on = useSettings((s) => !s.netOwnOnly && !s.netOff.includes("genius"));
  const setOn = useSettings((s) => s.setServiceOn);
  const service = NET_SERVICES.find((s) => s.id === "genius");
  return (
    <BuiltInPage glyph={Sparkles} color="#fbbf24" name="Genius" line={T("What songs are about, and who made them")} on={on} setOn={ownOnly ? undefined : (v) => setOn("genius", v)}>
      <Columns
        left={
          <Card title={T("What it does")}>
            <p className={text}>{T(service?.purpose ?? "")}</p>
            <p className={`${text} mt-2`}>{T("Answers are kept on this computer, so each thing is asked once.")}</p>
          </Card>
        }
        right={
          <Card title={T("Rights")}>
            <div className="flex flex-wrap gap-1.5">
              <Chip icon={Check}>{T("Talks to {host}", { host: "genius.com" })}</Chip>
              <Chip icon={Check}>{T("Sends: {what}", { what: T(service?.sends ?? "") })}</Chip>
            </div>
            {ownOnly && <p className="mt-2.5 text-[12.5px] leading-snug text-ink-dim">{T("Off: only your own servers are allowed (Network & privacy)")}</p>}
          </Card>
        }
      />
    </BuiltInPage>
  );
}

/* ============================================================ which one */

export function PluginView({ param }: { param: string }) {
  const offered = param.startsWith("offer:");
  const id = param.replace(/^offer:/, "");
  const plugin = usePlugins((s) => s.installed.find((p) => p.id === id));
  const offer = usePlugins((s) => s.offers[id]);
  const known = usePlugins((s) => s.known.some((k) => k.id === id));
  const loaded = usePlugins((s) => s.loaded);
  const [problem, setProblem] = useState("");
  const here = plugin?.manifest ? (plugin as PluginShown & { manifest: PluginManifest }) : null;
  const lost = !!plugin && !plugin.manifest;
  const builtIn = id === "discord" || id === "genius";
  const look = !builtIn && loaded && !here && !offer && (known || lost);

  const ask = (): void => {
    setProblem("");
    const bridge = window.bytune?.plugins;
    void (lost ? bridge?.update(id).then((r) => r.offer) : bridge?.look({ listed: id }))
      ?.then((found) => found && usePlugins.getState().keepOffer(found))
      .catch((err) => setProblem(errorText(err)));
  };
  useEffect(() => {
    if (look) ask();
  }, [look, id]);

  const remove = (): void =>
    void window.bytune?.plugins
      .remove(id)
      .then(() => openExtensions())
      .catch(pluginToast);

  if (id === "discord") {
    return (
      <BuiltInPage glyph={Radio} color="#a78bfa" name={T("Discord status")} line={T("Shows your friends what you're listening to")}>
        <div className="max-w-2xl">
          <DiscordGroup />
        </div>
      </BuiltInPage>
    );
  }
  if (id === "genius") return <GeniusPage />;
  if (offer && (offered || !here)) return <OfferPage offer={offer} lost={lost} remove={remove} />;
  if (here) return <InstalledPage plugin={here} />;
  return (
    <Page>
      <Crumbs discover />
      <div className="mt-6 rounded-2xl bg-panel p-5">
        <p className="text-[13.5px] text-ink-hi">{problem || (look || !loaded ? T("Looking…") : T("This plugin isn't here."))}</p>
        <div className="mt-3.5 flex flex-wrap gap-2">
          {problem && (
            <button onClick={ask} className={pillQuiet}>
              {T("Try again")}
            </button>
          )}
          {lost && (
            <button onClick={remove} className={pillRose}>
              {T("Remove")}
            </button>
          )}
          <button onClick={() => openExtensions("discover")} className={pillQuiet}>
            {T("Discover plugins")}
          </button>
        </div>
      </div>
    </Page>
  );
}
