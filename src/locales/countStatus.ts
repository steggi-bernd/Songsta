import type { Language } from "../lib/i18n";

// Complete status messages. {songs} is a locale-aware count, never an English suffix.
export const COUNT_STATUS: Record<Language, { ready: string; imported: string; all: string }> = {
  en: { ready: "Ready offline: {songs}", imported: "Added {songs} — “{album}” in {name}", all: "Everything imported · {songs}" },
  de: { ready: "Offline verfügbar: {songs}", imported: "Hinzugefügt: {songs} — „{album}“ in {name}", all: "Alles importiert · {songs}" },
  es: { ready: "Sin conexión: {songs}", imported: "Importación: {songs} — «{album}» en {name}", all: "Todo lo importado · {songs}" },
  fr: { ready: "Hors ligne : {songs}", imported: "Ajout : {songs} — « {album} » dans {name}", all: "Tous les imports · {songs}" },
  it: { ready: "Offline: {songs}", imported: "Importazione: {songs} — «{album}» in {name}", all: "Tutto ciò che hai importato · {songs}" },
  "pt-BR": { ready: "Offline: {songs}", imported: "Adição: {songs} — “{album}” em {name}", all: "Tudo que você importou · {songs}" },
  ru: { ready: "Доступно офлайн: {songs}", imported: "Добавлено: {songs} — «{album}» в {name}", all: "Все импортированные · {songs}" },
  "zh-Hans": { ready: "已可离线播放：{songs}", imported: "已添加 {songs} — {name} 中的《{album}》", all: "全部导入的音乐 · {songs}" },
  ja: { ready: "オフラインで再生可能：{songs}", imported: "{name}に「{album}」から{songs}を追加", all: "インポートしたすべての音楽 · {songs}" },
};
