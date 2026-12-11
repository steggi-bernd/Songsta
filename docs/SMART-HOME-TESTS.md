# Smart-home integration review — 6 December 2026

## Result and scope

The final full run passed **1,750/1,750 Node tests in 200 files**, including **79 HA/integration cases**. There were no skipped, cancelled or TODO tests. Runtime was approximately 212 seconds. All 674 captured source/test hashes matched before/after the run and were checked again against the working source. The hash inventory now includes the Python HA component and its tests.

Separate checks passed:

| Check | Result | What it establishes |
|---|---:|---|
| Real Home Assistant 2026.9.1 on the Raspberry Pi | 33/33 | Component setup, actual HA services/entities/voice framework, real Songsta HTTP service and focused failure cases |
| Node HA/adapter tests on Linux/ARM64 | 51/51 | Repeat of the portable API, activity, room-retirement and adapter-isolation cases on the actual Pi |
| HA page in native Chromium | 16/16 | Real React view; controlled service/store boundaries, permissions, errors, service changes and polling cleanup |
| Built desktop application | 23/23 | Actual renderer, preload, IPC and routing, including Extensions and the HA page without a Jellyfin login |
| Desktop production build | Passed | TypeScript, Electron bundles and renderer build |
| Android TypeScript check | Passed | Mobile source compatibility; no new APK or physical Android acceptance in this round |
| HA dictionaries | Passed | All 30 HA string-schema entries exist in English/German with matching placeholders |

The 79 smart-home cases are a subset of the full Node total; 51 were repeated on the Pi and are not additional distinct tests. The 33 Python cases and native UI checks are separate from that total; the broad HA end-to-end scenario is one test with many assertions, not a physical-speaker test.

## What is now present

The checkout now contains the companion integration in `custom_components/songsta`, the desktop page in `src/views/HomeAssistantView.tsx`, privileged pairing/unlink IPC, and the shared playback engine behind HA and generic adapter slots. The earlier report that the HA component/UI were absent is a historical snapshot, superseded by this review.

The HA component provides room media players, browsing/search, voice and automation actions, physical-speaker state reporting, output command execution, a now-playing sensor and reauthentication after unlinking. The desktop page provides setup, speaker approval, volume/format configuration, room state, recent HA activity and voice examples.

Generic slots expose an automation/output-adapter API with independent owners, keys, queues and tickets; read/control clients have scoped, individually revocable credentials. Names such as `mqtt` and `music-assistant` reserve protocol slots. The checkout does not contain an MQTT broker client or Music Assistant transport implementation, and the Extensions page is not a general-purpose plugin loader.

## Confirmed defects and corrections

| Area | Reproduced issue | Correction and evidence |
|---|---|---|
| Desktop pairing | A slow key operation could continue after changing server, account or sync destination and send an old server key to the new destination. | Pairing remains bound to its starting login/destination. Three before/after cases in `ha-desktop-session.test.mjs`. |
| Desktop unlink | A delayed unlink response could trigger key deletion against the newly selected server. | Session identity is checked before cleanup. A delayed-response regression fails before the correction and passes afterward. |
| HA page | An old status request could populate the new service's page with the previous service's speaker data. | Polling effects are scoped to connection changes, old replies are discarded and old player-update closures cannot populate a replacement scope. Native before/after DOM evidence retained. |
| Authorization display | A denied request could be treated like a temporary connection error and retain the previous room view. | 401/403 clears that view and shows the login notice. Ordinary temporary network errors retain the current authorized data. Native checks exercise both paths. |
| Setup address validation | Invalid ports/IPv6 could raise instead of showing validation errors; credentials were silently discarded. | Invalid addresses return validation failure. Embedded credentials, query/fragment and invalid authorities are rejected. |
| Local service URLs | The configured path was lost; loopback-to-LAN conversion also omitted IPv6 brackets. | Service paths survive normalization and LAN conversion; IPv6 authorities are bracketed correctly. |
| Pending speaker commands | A stopped link or approval withdrawn while a receiver was waking did not prevent the pending play from continuing. | Execution checks the live link/approval before output and again after asynchronous preparation; stopped service calls are rejected. |
| Speaker reports | NaN/Infinity and malformed position timestamps could crash reporting. | Only finite numeric values and valid aware timestamps contribute. Invalid values are omitted without breaking reports for other speakers. |
| Voice targets | Replacing a playlist but retaining its name left a stale target ID in the registered voice mapping. | The refresh identity includes target IDs as well as names. |
| Large voice libraries | Standard moment-mix and liked-song commands disappeared after the first 80 playlist names. | Standard commands retain space within the bounded inventory while preserving explicit name precedence. |
| API recovery | Successful responses containing invalid JSON, a list, a boolean or null could break a background loop. | Invalid success payloads raise the recoverable API error handled by the existing reconnect loops. |
| Cast format | Every original format other than an explicitly transcoded MP3 was declared as FLAC. | Cast resolves the actual MIME type through a HEAD request to the configured Songsta service. The check downloads no audio and forwards no integration credential; MP3/AAC/M4A/FLAC cases pass. |
| Virtual HA player state | Planned playback appeared as playing before physical confirmation; buffering and unavailable speakers were misrepresented. | Playing/buffering reflect reported physical state. A queued idle title remains paused, and an unavailable physical speaker makes its HA entity unavailable. |
| Final listening interval | Disabling/removing a speaker, unlinking or replacing the owner discarded the last unflushed interval. | Room clocks are frozen at retirement and counting is serialized independently from slow catalogue commands. Time is committed once, including same-owner re-pairing, while credentials are revoked immediately. |

Before-fix evidence includes four desktop session failures, four room-retirement failures, 25 failing Python edge cases across the recorded stages, and the late-status native UI failure. These are regression cases, not a count of unrelated root causes. Other new cases check valid behavior or safeguard the correction.

## Real HA end-to-end scenario

The test starts Home Assistant's actual integration/config-entry machinery and the real Songsta service with a synthetic Jellyfin server. It registers synthetic physical speakers through HA's media-player platform, assigns areas and follows the integration through:

1. Finding the service and exchanging a pairing code through its config flow.
2. Discovering speakers/areas without automatically authorizing outputs.
3. Enabling a speaker in Songsta and creating its virtual HA media player in the corresponding area.
4. Starting the moment mix through an HA action, receiving/executing the actual bridge command and updating the room and sensor.
5. Searching media and resolving a playlist by name.
6. HA's `HassMediaSearchAndPlay` flow, German conversation commands, current-playing replies and activity attribution.
7. Pausing through the virtual HA player and observing the physical-speaker fixture receive the call.
8. Unlinking and opening HA's reauthentication flow.

Additional Python cases test address parsing, pending execution/revocation, reporting, voice inventory changes, malformed replies, MIME types and physical-vs-planned state. The focused Node tests retain real HTTP/persistence checks for adapter isolation, scoped keys, queues, transport results, retries, status events, restart and Replay contributions.

## Isolation, runtime and cleanup

The Pi run used the existing HA image at version **2026.9.1**, Python **3.14.6**, the matching `pytest-homeassistant-custom-component` **0.13.364**, and an existing Node **24.22.3** runtime. Tests ran as the SSH user's unprivileged UID in a separate container with no external network, no published ports, a read-only source mount and no production configuration mounts. Only dependency preparation had package-network access. No image was pulled and no production container was updated or restarted.

Synthetic speakers recorded HA calls and returned controlled states. They did not open physical outputs, play household audio or read real profiles. The standalone desktop tests used their own hidden, muted profiles. The normal Android app was not accessed in this round.

The helper records source hashes and image IDs and removes its named container and validated `/tmp/songsta-smarthome-qa-…` directory in the cleanup phase. Final runtime/cleanup evidence is in `.test-build/qa-smarthome-ha/1796567104341-54ff54c5/report.json`; logs and JUnit results remain locally beside it.

The additional Node-only Linux run used a separate offline container and passed all 51 cases. Its report is `.test-build/qa-ha-pi/1796568616126-412320bb/report.json`; the production sync service's public status matched before/after, and its test container and files were removed. Reproduce with `node scripts/qa-ha-pi.mjs --target <user>@<pi>`.

Two initial dependency-provisioning attempts failed on package-index resolution and the size of the container's temporary filesystem. Those scratch environments were removed. The final environment reused the image's HA/native dependencies and installed only the required test tooling. Initial test-harness fixes for socket access, fixed UI language and code-display spacing are recorded separately and are not product fixes.

## Translation audit

The updated app audit finds **2,481 directly identified UI keys**. **155 keys lack entries in each of seven languages** (es, fr, it, ja, pt-BR, ru, zh-Hans): 1,085 app entries. No required German entry is missing under the static inventory's documented exceptions; dictionary placeholders match.

The native HA component has a separate **30-key** schema, complete in its supplied English/German dictionaries. The other seven language files are not supplied there; the audit lists those 30 source entries separately rather than mixing them into the app count. Runtime protocol/voice errors and dynamically selected messages retain additional review limits.

Full keys and locations: [FEHLENDE-UEBERSETZUNGEN.md](FEHLENDE-UEBERSETZUNGEN.md).

## Evidence and reproduction

| Evidence | Local artifact |
|---|---|
| Full Node run / source hashes | `.test-build/qa-smarthome-final-results.json`, `qa-smarthome-full-tests.log` |
| Recorded full test catalogue | [TESTKATALOG.md](TESTKATALOG.md) |
| Initial Node smart-home baseline | `qa-smarthome-baseline.log` (66 cases) |
| Desktop key/session before and after | `qa-smarthome-session-before.log`, `qa-smarthome-session-fixed.log` |
| Room-retirement before and focused final run | `qa-smarthome-room-end-before.log`, `qa-smarthome-targeted-final.log` |
| Python stages and final | `qa-smarthome-python-*-before.log`, `qa-smarthome-python-accepted.log`; detailed per-run logs/JUnit in the HA directory above |
| Native page before/after | `qa-smarthome-ui-before-report.json`, `qa-ha-ui-native/report.json`, `qa-smarthome-ui-final.log` |
| Built app / build / mobile types | `qa-smarthome-built-app.log`, `qa-smarthome-build-final.log`, `qa-smarthome-mobile-types.log` |

All artifact paths in the table are under `.test-build/` unless stated otherwise. The older `qa-plugins-…` and Android reports remain historical evidence and are not counted again.

```powershell
node --test tests/ha-*.test.mjs tests/integrations.test.mjs
node scripts/qa-ha-ui-native.mjs
npm run build
node scripts/qa-app-native.mjs
npm run test:report
node scripts/qa-i18n-audit.mjs
```

For real HA tests, the isolated Pi helper has explicit phases:

```powershell
node scripts/qa-smarthome-ha-pi.mjs --phase prepare --target <user>@<pi>
node scripts/qa-smarthome-ha-pi.mjs --phase test --target <user>@<pi>
node scripts/qa-smarthome-ha-pi.mjs --phase cleanup --target <user>@<pi>
```

The helper expects trusted SSH access and the existing HA/Node images; it does not deploy Songsta. Run `npx tsc --noEmit` from `mobile` for the separate Android source check.

## Still not accepted

- Physical speakers/receivers/Cast devices: decoder compatibility, audible level, device wake-up, actual streaming and interruption behavior.
- Actual MQTT/Music Assistant transport implementations. (Other HA versions: see the addendum.)
- A production update with existing personal sync/HA data, and the final signed Android upgrade/system-file-selection checks.
- A previous round's sporadic paced-analysis HTTP timeout remains unexplained. It did not recur in this full run; that is not evidence that its cause was fixed.

Official API references used during review: [media-player entity contract](https://contributors.home-assistant.io/core/entities/media-player/) and the [HA 2026.9.1 Cast implementation](https://github.com/home-assistant/core/blob/2026.9.1/homeassistant/components/cast/media_player.py). Passing fixture tests do not establish physical-device compatibility.

## Addendum, 11 December 2026

A second review of the component and the playback engine found eleven faults, each first reproduced by a failing test (`tests/ha_integration/test_restart.py`, `test_speakers.py`, `test_edges.py`, `tests/ha-restarts.test.mjs`). They are listed in the release notes.

| Home Assistant | Python tests | Where |
| --- | ---: | --- |
| 2026.9.1 | 47/47 | Windows, the real framework with stand-in speakers and the real sync service |
| 2026.12.2 | 47/47 | the same |
| 2026.10.4 | 46/46 | the same, before the last fix (Pause on speakers that can only stop) |

- `tests/ha-package.test.mjs` checks what Home Assistant's Marketplace needs: `hacs.json`, one component folder, equal versions, the icons and the release's ZIP. The Marketplace itself was only tried with Home Assistant 2026.12.2's own code on an archive of this folder, not with a published release.
- The service was started as a test version on a Raspberry Pi next to Jellyfin with existing documents: all of them read as before, the component is found by Home Assistant 2026.9.1 and the service answers it. Pairing and music on real speakers are still to be done.
