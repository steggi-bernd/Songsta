/**
 * "What you can say" on the Home Assistant page: sentences Songsta's integration answers to
 * (custom_components/songsta/voice.py) and Home Assistant's own media search, built from your own rooms and
 * songs. The sentences are what you say to Home Assistant, so they come in the languages its sentences exist
 * in, German and English, whatever the app's language; the lines under them are the app's own texts.
 */
import { currentLanguage, T } from "./i18n";

export interface HaSentence {
  said: string;
  /** a line under it: where it plays, what it needs */
  note?: string;
}

/** The part of the day as Songsta's mix of the moment is called by voice ("den Morgen-Mix", voice.py MOMENT). */
function dayPart(hour: number, german: boolean): string {
  if (hour < 5) return german ? "Nacht" : "night";
  if (hour < 11) return german ? "Morgen" : "morning";
  if (hour < 14) return german ? "Mittags" : "midday";
  if (hour < 18) return german ? "Nachmittags" : "afternoon";
  if (hour < 22) return german ? "Abend" : "evening";
  return german ? "Nacht" : "night";
}

/**
 * "in der Küche", "im Schlafzimmer": a German room with the words it usually takes. Only for showing:
 * the integration takes any of them ("in", "im", "in der", "auf dem" …).
 */
export function inRoomGerman(area: string): string {
  const name = area.trim();
  const low = name.toLowerCase();
  if (/(?:zimmer|bad|büro|buero|flur|keller|garten|studio|atelier|geschoss|haus|raum|saal)$/.test(low)) return `im ${name}`;
  if (/(?:balkon|dachboden|speicher)$/.test(low)) return `auf dem ${name}`;
  if (/(?:terrasse|veranda|loggia)$/.test(low)) return `auf der ${name}`;
  if (/(?:e|ung|ei|heit|keit)$/.test(low)) return `in der ${name}`;
  return `in ${name}`;
}

const inRoomEnglish = (area: string): string => `in the ${area.trim().toLowerCase()}`;

/**
 * Three examples, as in the mockup: the mix of the moment in a room, any song where you're speaking, and the
 * short ones that steer what plays. `area` and `otherArea` are rooms with a speaker.
 */
export function haSentences({ area, otherArea, song, hour = new Date().getHours() }: { area?: string; otherArea?: string; song?: string; hour?: number }): HaSentence[] {
  const german = currentLanguage() === "de";
  const part = dayPart(hour, german);
  const where = otherArea || area;
  if (german) {
    return [
      { said: `„Spiel den ${part}-Mix${area ? ` ${inRoomGerman(area)}` : ""}“`, note: T("Songsta's mix of the moment, whatever the part of the day") },
      { said: `„Spiel ${song?.trim() || "‹Titel›"}“`, note: T("Any song on your server, where you're speaking. Needs a voice that understands free text (Whisper).") },
      { said: `„Nächstes Lied“ · „Pause${where ? ` ${inRoomGerman(where)}` : ""}“ · „Was läuft?“` },
    ];
  }
  return [
    { said: `“Play the ${part} mix${area ? ` ${inRoomEnglish(area)}` : ""}”`, note: T("Songsta's mix of the moment, whatever the part of the day") },
    { said: `“Play ${song?.trim() || "‹title›"}”`, note: T("Any song on your server, where you're speaking. Needs a voice that understands free text (Whisper).") },
    { said: `“Next song” · “Pause${where ? ` ${inRoomEnglish(where)}` : ""}” · “What's playing?”` },
  ];
}
