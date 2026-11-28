import { currentLanguage, T, textLocale } from "./i18n";
import { COUNT_STATUS } from "../locales/countStatus";

// Stable noun IDs for new callers; the legacy plural(n, T(one), T(many)) helper
// also uses these messages while screens are migrated to complete sentences.
const NOUNS = {
  song: "songs", album: "albums", artist: "artists", play: "plays", listen: "listens",
  genre: "genres", playlist: "playlists", folder: "folders", file: "files",
  device: "devices", release: "releases", group: "groups", "edited album": "edited albums",
  "other song": "other songs", "song waits": "songs wait",
} as const;
export type CountNoun = keyof typeof NOUNS;

/** Unit grammar comes from Intl, including Russian cases and CJK word order. */
export function unitCount(n: number, unit: "minute" | "hour"): string {
  try {
    return new Intl.NumberFormat(textLocale(), { style: "unit", unit, unitDisplay: "long" }).format(n);
  } catch {
    // The phone's JavaScript engine (Hermes) knows no unit style.
    return `${n.toLocaleString(textLocale())} ${unit === "minute" ? "min" : "h"}`;
  }
}

/**
 * The plural category for `n` in the current language. The phone's JavaScript engine (Hermes) has no
 * Intl.PluralRules, and `new` on it stopped the phone app on its first count (found 2026-11-27): there
 * the rules are worked out here, Russian's included.
 */
export function pluralCategory(n: number): Intl.LDMLPluralRule {
  if (typeof Intl !== "undefined" && typeof Intl.PluralRules === "function") {
    try {
      return new Intl.PluralRules(textLocale()).select(n);
    } catch {
      /* a locale the engine doesn't have: the rules below */
    }
  }
  if (currentLanguage() === "ru" && Number.isInteger(n)) {
    const last = n % 10;
    const lastTwo = n % 100;
    if (last === 1 && lastTwo !== 11) return "one";
    if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return "few";
    return "many";
  }
  return n === 1 ? "one" : "other";
}

const RUSSIAN: Record<CountNoun, [string, string, string]> = {
  song: ["трек", "трека", "треков"], album: ["альбом", "альбома", "альбомов"],
  artist: ["исполнитель", "исполнителя", "исполнителей"],
  play: ["прослушивание", "прослушивания", "прослушиваний"],
  listen: ["прослушивание", "прослушивания", "прослушиваний"],
  genre: ["жанр", "жанра", "жанров"], playlist: ["плейлист", "плейлиста", "плейлистов"],
  folder: ["папка", "папки", "папок"], file: ["файл", "файла", "файлов"],
  device: ["устройство", "устройства", "устройств"], release: ["релиз", "релиза", "релизов"],
  group: ["группа", "группы", "групп"], "edited album": ["изменённый альбом", "изменённых альбома", "изменённых альбомов"],
  "other song": ["другой трек", "других трека", "других треков"],
  "song waits": ["трек ожидает", "трека ожидают", "треков ожидают"],
};
const ASIAN: Record<"ja" | "zh-Hans", Partial<Record<CountNoun, string>>> = {
  ja: { song: "{count}曲", album: "{count}枚のアルバム", artist: "{count}組のアーティスト", play: "{count}回再生", listen: "{count}回再生", genre: "{count}ジャンル", playlist: "{count}件のプレイリスト", folder: "{count}個のフォルダー", file: "{count}個のファイル", device: "{count}台のデバイス", release: "{count}件のリリース", group: "{count}個のグループ", "edited album": "{count}枚の編集済みアルバム", "other song": "ほかの{count}曲", "song waits": "{count}曲が待機中" },
  "zh-Hans": { song: "{count} 首歌曲", album: "{count} 张专辑", artist: "{count} 位艺人", play: "播放 {count} 次", listen: "播放 {count} 次", genre: "{count} 种流派", playlist: "{count} 个播放列表", folder: "{count} 个文件夹", file: "{count} 个文件", device: "{count} 台设备", release: "{count} 个发行作品", group: "{count} 个分组", "edited album": "{count} 张已编辑的专辑", "other song": "另外 {count} 首歌曲", "song waits": "{count} 首歌曲正在等待" },
};

export function countText(n: number, noun: CountNoun): string {
  const language = currentLanguage();
  const number = n.toLocaleString(textLocale());
  const category = pluralCategory(n);
  if (language === "ru") {
    const [one, few, many] = RUSSIAN[noun];
    return `${number} ${category === "one" ? one : category === "many" ? many : few}`;
  }
  if (language === "ja" || language === "zh-Hans") {
    const pattern = ASIAN[language][noun];
    if (pattern) return pattern.replace("{count}", number);
  }
  return `${number} ${T(category === "one" ? noun : NOUNS[noun])}`;
}

export function legacyCount(n: number, one: string, many: string): string {
  const noun = (Object.keys(NOUNS) as CountNoun[]).find((key) => T(key) === one && T(NOUNS[key]) === many);
  if (noun) return countText(n, noun);
  return `${n.toLocaleString(textLocale())} ${pluralCategory(n) === "one" ? one : many}`;
}

export function songCountStatus(kind: keyof typeof COUNT_STATUS.en, count: number, values: Record<string, string | undefined> = {}): string {
  const fields = { ...values, songs: countText(count, "song") };
  return COUNT_STATUS[currentLanguage()][kind].replace(/\{(\w+)\}/g, (whole, key: string) => fields[key as keyof typeof fields] ?? whole);
}
