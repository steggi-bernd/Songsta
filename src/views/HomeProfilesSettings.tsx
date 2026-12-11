/**
 * Settings → Connections → Profiles at home. The profile button at the top right shows only once somebody
 * else is at home (the user's wish, 2026-12-04); until then a device is paired, or a home joined, from here,
 * as connecting always was. Shown while the sync (the sync service or this computer's Phones at home)
 * knows profiles.
 */
import { useState } from "react";
import { LogIn, Users } from "lucide-react";
import { Divider, SettingsGroup, SettingsRow } from "../components/SettingsChrome";
import { PairDialog } from "../components/PairDialog";
import { JoinHomeDialog } from "../components/ProfileButton";
import { T } from "../lib/i18n";
import { useProfiles } from "../stores/profiles";

export function HomeProfilesGroup() {
  const supported = useProfiles((s) => s.supported);
  const invites = useProfiles((s) => !!s.home?.invites);
  const [dialog, setDialog] = useState<"pair" | "join" | null>(null);
  if (!supported) return null;
  return (
    <>
      <SettingsGroup
        header={T("Profiles at home")}
        footer={T("Each person keeps their own playlists, liked songs and history. Once somebody else is at home, your profile shows at the top right.")}
      >
        <SettingsRow icon={Users} title={T("Pair a device …")} subtitle={T("One of yours, or somebody else's with a profile of their own")} onClick={() => setDialog("pair")} />
        {invites && (
          <>
            <Divider />
            <SettingsRow icon={LogIn} title={T("Join a home …")} subtitle={T("With the code another person's device shows")} onClick={() => setDialog("join")} />
          </>
        )}
      </SettingsGroup>
      {dialog === "pair" && <PairDialog onClose={() => setDialog(null)} />}
      {dialog === "join" && <JoinHomeDialog onClose={() => setDialog(null)} />}
    </>
  );
}
