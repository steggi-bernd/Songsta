/** The Discord status' settings, on its page under Settings → Extensions (views/PluginView.tsx). */
import { useEffect, useState } from "react";
import { ExternalLink, KeyRound, Link2, Radio } from "lucide-react";
import type { DiscordStatus } from "../../electron/discord";
import { discordAppId, SONGSTA_DISCORD_APP_ID } from "../lib/discordPresence";
import { T } from "../lib/i18n";
import { useSettings } from "../stores/settings";
import { Divider, SettingsGroup, SettingsRow, Switch } from "./SettingsChrome";

const DISCORD_PORTAL = "https://discord.com/developers/applications";

/**
 * Discord status (electron/discord.ts): the switch, the button, an application
 * of the user's own if they want another name than Songsta's, and how the
 * connection is doing, polled while the switch is on.
 */
export function DiscordGroup() {
  const enabled = useSettings((s) => s.discordPresence);
  const clientId = useSettings((s) => s.discordOwnAppId);
  const setEnabled = useSettings((s) => s.setDiscordPresence);
  const setClientId = useSettings((s) => s.setDiscordOwnAppId);
  const button = useSettings((s) => s.discordButton);
  const setButton = useSettings((s) => s.setDiscordButton);
  const [status, setStatus] = useState<DiscordStatus | null>(null);
  useEffect(() => {
    const bridge = window.bytune;
    if (!enabled || !bridge?.discordStatus) {
      setStatus(null);
      return;
    }
    let alive = true;
    const poll = (): void => {
      void bridge.discordStatus().then((s) => alive && setStatus(s)).catch(() => undefined);
    };
    poll();
    const timer = window.setInterval(poll, 1500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [enabled, clientId]);

  const builtIn = !!SONGSTA_DISCORD_APP_ID;
  // What the main process says (electron/discord.ts) comes in English; the known lines have their translation.
  const said = status?.message ? T(status.message) : undefined;
  const validId = /^\d{15,22}$/.test(discordAppId(clientId));
  const subtitle = !enabled
    ? T("Show the song playing now as your Discord status")
    : !validId
      ? T("Add your Application ID below to connect")
      : status?.state === "connected"
        ? `${status.user ? T("Connected as {user}", { user: status.user }) : T("Connected")} · ${said ?? T("shows while music plays")}`
        : status?.state === "unavailable"
          ? T("{message} — connects once Discord is open", { message: said ?? T("Discord isn't running") })
          : status?.state === "error"
            ? T("{message} — check the ID", { message: said ?? T("Discord refused the connection") })
            : T("Connecting to Discord…");

  return (
    <SettingsGroup
      header={T("Discord")}
      footer={
        builtIn
          ? T("While Songsta runs on this computer, Discord also shows what plays on your other devices. Only the Discord app here gets title, artist and album. Covers come from MusicBrainz and iTunes, never from your server or your files.")
          : `${T("Discord shows your application's name in “Listening to …”, so call it Songsta, for example.")} ${T("While Songsta runs on this computer, Discord also shows what plays on your other devices. Only the Discord app here gets title, artist and album. Covers come from MusicBrainz and iTunes, never from your server or your files.")}`
      }
    >
      <SettingsRow
        icon={Radio}
        title={T("Discord status")}
        subtitle={subtitle}
        trailing={<Switch checked={enabled} onChange={setEnabled} />}
        onClick={() => setEnabled(!enabled)}
      />
      {enabled && (
        <>
          <Divider />
          <SettingsRow
            icon={Link2}
            title={T("Button to Songsta's page")}
            subtitle={T("Others see a button under your status that leads to Songsta on GitHub")}
            trailing={<Switch checked={button} onChange={setButton} />}
            onClick={() => setButton(!button)}
          />
          <Divider />
          <SettingsRow
            icon={KeyRound}
            title={builtIn ? T("Your own application") : T("Application ID")}
            subtitle={builtIn ? T("Optional: its name shows instead of Songsta's") : T("From your application's General Information page")}
            trailing={
              <input
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder={builtIn ? T("Songsta's folder") : T("e.g. 1234567890123456789")}
                inputMode="numeric"
                spellCheck={false}
                aria-label={T("Discord Application ID")}
                className={`w-56 h-9 px-3 rounded-lg bg-ink-hi/[0.05] border text-[13px] text-ink-hi tabular-nums placeholder:text-ink-faint outline-none focus:border-ink-hi/25 ${
                  clientId && !validId ? "border-red-400/60" : "border-ink-hi/10"
                }`}
              />
            }
          />
          {!builtIn && (
            <>
              <Divider />
              <SettingsRow
                icon={ExternalLink}
                title={T("Create an application")}
                subtitle={T("Discord Developer Portal → New Application → name it → copy its Application ID (free)")}
                onClick={() => window.open(DISCORD_PORTAL, "_blank", "noopener,noreferrer")}
              />
            </>
          )}
        </>
      )}
    </SettingsGroup>
  );
}
