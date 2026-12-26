/**
 * Settings → Extensions → Home Assistant → Other systems (mockup d-ha-b2): Node-RED, n8n, ioBroker and scripts
 * steer Songsta's rooms with a key of their own. A key is shown once, when it's made; the service keeps only its
 * hash, and taking it back ends it at once (sync-server/playback.mjs, /clients).
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Copy, KeyRound, RefreshCw } from "lucide-react";
import type { HaClient } from "../../electron/home-sync";
import { Chip, errorText, pillMain, pillQuiet, pillRose } from "../components/PluginParts";
import { Pills } from "../components/primitives";
import { homeBase, OTHER_ACTIONS, OTHER_COMMANDS, otherSnippet, type OtherAction, type OtherSystem } from "../lib/haOther";
import { useHomeSync } from "../lib/homeSync";
import { T } from "../lib/i18n";
import { useUI } from "../stores/ui";

type Scope = "read" | "control";

const GUIDE = "https://github.com/steggi-bernd/Songsta/blob/main/sync-server/INTEGRATIONS.md";
const toast = (message: string, tone?: "info" | "success" | "error"): void => useUI.getState().toast(message, tone);

function copy(text: string, said: string): void {
  void navigator.clipboard
    .writeText(text)
    .then(() => toast(said))
    .catch(() => toast(T("That didn't work"), "error"));
}

function Card({ title, children, trailing }: { title: string; children: ReactNode; trailing?: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl bg-panel p-4">
      <div className="mb-2 flex min-h-[28px] flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 text-[14px] font-bold text-ink-hi">{title}</h2>
        {trailing}
      </div>
      {children}
    </section>
  );
}

const ACTION_NAMES: Record<OtherAction, string> = { play: "Play", pause: "Pause", next: "Next song", volume: "Volume", now: "What's playing" };

export function OtherSystemsPage({ linked, canManage, base, rooms }: { linked: boolean; canManage: boolean; base?: string | null; rooms: string[] }) {
  const syncAddress = useHomeSync((s) => s.address);
  const [clients, setClients] = useState<HaClient[] | null>(null);
  const [problem, setProblem] = useState("");
  const [name, setName] = useState("");
  const [scope, setScope] = useState<Scope>("control");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ id: string; name: string; key: string } | null>(null);
  const [system, setSystem] = useState<OtherSystem>("node-red");
  const [action, setAction] = useState<OtherAction>("play");
  const usable = linked && canManage;

  const read = useCallback((): void => {
    setProblem("");
    void window.bytune
      ?.homeSyncHaClients()
      .then(setClients)
      .catch((err) => setProblem(errorText(err)));
  }, []);
  useEffect(() => {
    if (usable) read();
  }, [usable, read]);

  // (Node-RED's nodes get names of their own: the same ones until something about the call changes.)
  const address = base ?? homeBase(syncAddress) ?? `http://${T("address-of-your-sync-service")}:8196`;
  const room = rooms[0] ?? T("Kitchen");
  const key = made?.key ?? T("your-key");
  const snippet = useMemo(() => otherSnippet(system, { base: address, key, action, room, what: T("Liked Songs") }), [system, address, key, action, room]);

  if (!usable) {
    return (
      <div className="mt-5 rounded-2xl bg-panel p-5">
        <div className="text-[15px] font-bold text-ink-hi">{linked ? T("Only the person who linked Home Assistant makes keys") : T("Link Home Assistant first")}</div>
        <p className="mt-1 max-w-[620px] text-[13px] leading-relaxed text-ink-dim">
          {linked ? T("They need to be a Jellyfin administrator as well.") : T("It brings the rooms and their speakers. Node-RED, n8n, ioBroker and your own scripts then steer them with a key of their own.")}
        </p>
      </div>
    );
  }

  const make = async (): Promise<void> => {
    const bridge = window.bytune;
    if (busy || !bridge) return;
    setBusy(true);
    try {
      const wanted = name.trim() || T("Another system");
      const { id, key } = await bridge.homeSyncHaMakeClient(wanted, scope === "control");
      setMade({ id, name: wanted, key });
      if (scope === "read") setAction("now");
      setName("");
      read();
    } catch (err) {
      toast(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const takeBack = (client: HaClient): void =>
    useUI.getState().openDialog({
      title: T("Take back the key of {name}?", { name: client.name }),
      body: T("It stops working at once. Whatever uses it needs a new one."),
      confirmLabel: T("Take it back"),
      danger: true,
      onConfirm: () =>
        void window.bytune
          ?.homeSyncHaDropClient(client.id)
          .then((left) => {
            setClients(left);
            setMade((m) => (m?.id === client.id ? null : m));
          })
          .catch((err) => toast(errorText(err), "error")),
    });

  return (
    <div className="mt-5 grid gap-4">
      <p className="max-w-[660px] text-[13px] leading-relaxed text-ink-dim">
        {T("Node-RED, n8n, ioBroker, openHAB, Homey or a script of your own: whatever can send a web request steers your rooms. It only works on your home network.")}
      </p>

      <Card title={T("Keys")}>
        {problem && (
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px] text-ink-dim">
            {problem}
            <button onClick={read} className={pillQuiet}>
              <RefreshCw className="h-3.5 w-3.5" />
              {T("Try again")}
            </button>
          </div>
        )}
        {clients?.length === 0 && !made && <p className="text-[13px] leading-relaxed text-ink-dim">{T("None yet. Give each system a key of its own, so you can take back one without the others.")}</p>}
        {clients?.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-ink-hi/[0.06] py-2.5 first:border-t-0">
            <KeyRound className="h-4 w-4 shrink-0 text-ink-dim" />
            <span className="min-w-[120px] flex-1 text-[13.5px] font-semibold text-ink-hi [overflow-wrap:anywhere]">{c.name}</span>
            <Chip>{c.control ? T("Sees and steers") : T("Only sees")}</Chip>
            <button onClick={() => takeBack(c)} className={pillRose}>
              {T("Take back")}
            </button>
          </div>
        ))}
        {made && (
          <div className="mt-3 rounded-xl bg-[#5eead4]/[0.1] p-3.5">
            <div className="text-[13px] font-bold text-ink-hi">{T("The key for {name}", { name: made.name })}</div>
            <p className="mt-0.5 text-[12.5px] leading-snug text-ink-dim">{T("Copy it now: it's shown only this once.")}</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <code className="min-w-0 select-text rounded-lg bg-black/30 px-2.5 py-1.5 text-[12px] text-ink-hi [overflow-wrap:anywhere]">{made.key}</code>
              <button onClick={() => copy(made.key, T("Copied"))} className={pillQuiet}>
                <Copy className="h-3.5 w-3.5" />
                {T("Copy")}
              </button>
            </div>
          </div>
        )}
        <form
          className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink-hi/[0.06] pt-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void make();
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            placeholder={T("What it's for, such as Node-RED")}
            aria-label={T("What it's for, such as Node-RED")}
            className="h-9 min-w-[180px] flex-1 rounded-lg border border-ink-hi/10 bg-ink-hi/[0.05] px-3 text-[13px] text-ink-hi outline-none placeholder:text-ink-faint focus:border-ink-hi/25"
          />
          <Pills<Scope>
            size="sm"
            value={scope}
            onChange={setScope}
            options={[
              { key: "control", label: T("Sees and steers") },
              { key: "read", label: T("Only sees") },
            ]}
          />
          <button type="submit" disabled={busy} className={pillMain}>
            {T("Make a key")}
          </button>
        </form>
      </Card>

      <Card
        title={T("Ready to paste")}
        trailing={
          <button onClick={() => copy(snippet, T("Copied"))} className={pillQuiet}>
            <Copy className="h-3.5 w-3.5" />
            {T("Copy")}
          </button>
        }
      >
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <Pills<OtherSystem>
            size="sm"
            value={system}
            onChange={setSystem}
            options={[
              { key: "node-red", label: "Node-RED" },
              { key: "curl", label: T("n8n, scripts") },
              { key: "iobroker", label: "ioBroker" },
            ]}
          />
          <Pills<OtherAction> size="sm" value={action} onChange={setAction} options={OTHER_ACTIONS.map((a) => ({ key: a, label: T(ACTION_NAMES[a]) }))} />
        </div>
        <p className="mt-3 text-[12.5px] leading-snug text-ink-dim">
          {system === "node-red" ? T("Import it in Node-RED (menu → Import), then deploy.") : system === "curl" ? T("In n8n: HTTP Request → Import cURL. It runs in a terminal as it is.") : T("For a script in the JavaScript adapter.")}
        </p>
        <pre className="mt-2 max-h-[260px] select-text overflow-auto whitespace-pre-wrap rounded-xl bg-black/30 p-3 text-[12px] leading-relaxed text-ink-hi/85 [overflow-wrap:anywhere]">{snippet}</pre>
        {!made && <p className="mt-2 text-[12px] leading-snug text-ink-dim">{T("Make a key above, and it stands in here by itself.")}</p>}
      </Card>

      <Card
        title={T("All commands")}
        trailing={
          <button onClick={() => window.open(GUIDE, "_blank", "noopener,noreferrer")} className={pillQuiet}>
            {T("In detail")}
          </button>
        }
      >
        <div className="grid gap-y-2.5">
          {OTHER_COMMANDS.map((c) => (
            <div key={c.path} className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2 text-[12.5px]">
                <span className="w-[38px] shrink-0 text-[11px] font-bold tracking-wide text-ink-dim">{c.method}</span>
                <code className="min-w-0 select-text font-semibold text-ink-hi [overflow-wrap:anywhere]">{c.path}</code>
                {c.body && <span className="text-ink-dim">{`{ ${c.body} }`}</span>}
              </div>
              <p className="pl-[46px] text-[12.5px] leading-snug text-ink-dim">{T(c.text)}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
