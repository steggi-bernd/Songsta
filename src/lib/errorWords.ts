/**
 * What went wrong, in the interface's language. The computer's other half, the phone's downloads and the
 * parts both share throw their errors in English: they're put into words here, where they are shown.
 */
import { T } from "./i18n";

/** Sentences with a number or a name in them, and what a system or a dead connection says in its own terms. */
const SHAPES: [RegExp, (part: string) => string][] = [
  [/^Jellyfin answered HTTP (\d+)/, (code) => T("Jellyfin answered HTTP {code}", { code })],
  [/^AutoEQ answered HTTP (\d+)/, (code) => T("AutoEQ answered HTTP {code}", { code })],
  [/^The sync service answered (\d+)/, (code) => T("The sync service answered {code}", { code })],
  [/^The server answered(?: HTTP)? (\d+)/, (status) => T("The server answered HTTP {status}", { status })],
  [/^That archive holds more than (\d+) files/, (count) => T("That archive holds more than {count} files — not an album", { count })],
  [/^That doesn't look like a Songsta backup|^Malformed .*backup/, () => T("That doesn't look like a Songsta backup")],
  [/^(.+) can only be reached over Bluetooth$/, (name) => T("{name} can only be reached over Bluetooth", { name })],
  [/^Switched off in Settings → Network & privacy/, () => T("Switched off in Settings → Network & privacy")],
  [/\bENOSPC\b/, () => T("There's no room left on the disk")],
  [/\b(?:EACCES|EPERM|EROFS)\b/, () => T("Songsta may not write there")],
  [/^(?:fetch failed|Failed to fetch|Network request failed|terminated)$|\b(?:ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ENOTFOUND)\b/, () => T("The server did not answer")],
  [/^(?:This|The) operation was aborted|\bETIMEDOUT\b/, () => T("The server did not answer in time")],
];

/** `fallback` is said when the error has no words of its own. */
export function errorWords(err: unknown, fallback = ""): string {
  // From the computer's other half they arrive wrapped up: "Error invoking remote method '…': Error: <what went wrong>".
  const said = (err instanceof Error ? err.message : typeof err === "string" ? err : "").replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, "").trim();
  if (!said) return fallback;
  for (const [shape, words] of SHAPES) {
    const found = shape.exec(said);
    if (found) return words(found[1] ?? "");
  }
  return T(said);
}
