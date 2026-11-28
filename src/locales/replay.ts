/** Complete Replay headlines, adapted from the localization editorial draft. */
import type { Language } from "../lib/i18n";

export type ReplayFlavor =
  | "introBalanced"
  | "topSongs"
  | "topArtist"
  | "genreFocus"
  | "peakHour"
  | "weekHighlight"
  | "outro"
  | "pulse"
  | "calendar"
  | "artists";

type ReplayCatalog = Record<ReplayFlavor, string>;
export const REPLAY_HEADLINES: Record<Language, ReplayCatalog> = {
  en: {
    pulse: "Your listening rhythm.",
    calendar: "Your year, day by day.",
    artists: "The artists you listened to.",
    introBalanced: "Your music. Your story.",
    topSongs: "Your most played songs.",
    topArtist: "{artist} was in the spotlight.",
    genreFocus: "Your most listened-to genre: {genre}.",
    peakHour: "Your music hour was {time}.",
    weekHighlight: "{weekday} was your biggest music day.",
    outro: "Ready for another round?",
  },
  de: {
    pulse: "Dein Hör-Rhythmus.",
    calendar: "Dein Jahr, Tag für Tag.",
    artists: "Diese Künstler waren dabei.",
    introBalanced: "Deine Musik. Deine Geschichte.",
    topSongs: "Deine meistgehörten Songs.",
    topArtist: "{artist} stand im Rampenlicht.",
    genreFocus: "Dein meistgehörtes Genre: {genre}.",
    peakHour: "Deine Musik-Primetime: {time}.",
    weekHighlight: "{weekday} war dein musikreichster Tag.",
    outro: "Lust auf eine weitere Runde?",
  },
  fr: {
    pulse: "Ton rythme d’écoute.",
    calendar: "Ton année, jour après jour.",
    artists: "Les artistes que tu as écoutés.",
    introBalanced: "Ta musique. Ton histoire.",
    topSongs: "Tes titres les plus écoutés.",
    topArtist: "{artist} était à l’honneur.",
    genreFocus: "Ton genre le plus écouté : {genre}.",
    peakHour: "Ton heure de musique préférée : {time}.",
    weekHighlight: "Ton jour le plus musical : {weekday}.",
    outro: "On remet ça ?",
  },
  es: {
    pulse: "Tu ritmo de escucha.",
    calendar: "Tu año, día a día.",
    artists: "Los artistas que escuchaste.",
    introBalanced: "Tu música. Tu historia.",
    topSongs: "Tus canciones más escuchadas.",
    topArtist: "{artist} estuvo en el centro de atención.",
    genreFocus: "El género que más escuchaste: {genre}.",
    peakHour: "Tu hora punta musical: {time}.",
    weekHighlight: "Tu día con más música: {weekday}.",
    outro: "¿Otra vuelta más?",
  },
  it: {
    pulse: "Il ritmo dei tuoi ascolti.",
    calendar: "Il tuo anno, giorno per giorno.",
    artists: "Gli artisti che hai ascoltato.",
    introBalanced: "La tua musica. La tua storia.",
    topSongs: "I tuoi brani più ascoltati.",
    topArtist: "Sotto i riflettori: {artist}.",
    genreFocus: "Il genere che hai ascoltato di più: {genre}.",
    peakHour: "La tua ora di musica: {time}.",
    weekHighlight: "Il giorno più musicale? {weekday}.",
    outro: "Pronto per un altro giro?",
  },
  "pt-BR": {
    pulse: "O ritmo das suas músicas.",
    calendar: "Seu ano, dia após dia.",
    artists: "Os artistas que você ouviu.",
    introBalanced: "Sua música. Sua história.",
    topSongs: "Suas músicas mais ouvidas.",
    topArtist: "Quem brilhou por aqui foi {artist}.",
    genreFocus: "Seu gênero mais ouvido: {genre}.",
    peakHour: "Seu horário de ouvir música: {time}.",
    weekHighlight: "O dia mais musical foi {weekday}.",
    outro: "Bora ouvir mais?",
  },
  ru: {
    pulse: "Ритм твоей музыки.",
    calendar: "Твой год, день за днём.",
    artists: "Исполнители, которых ты слушал.",
    introBalanced: "Твоя музыка. Твоя история.",
    topSongs: "Твои самые прослушиваемые треки.",
    topArtist: "В центре внимания — {artist}.",
    genreFocus: "Твой самый прослушиваемый жанр — {genre}.",
    peakHour: "Твоё музыкальное время — {time}.",
    weekHighlight: "Самым музыкальным днём стал {weekday}.",
    outro: "Ещё один круг?",
  },
  "zh-Hans": {
    pulse: "你的听歌节奏。",
    calendar: "你的这一年，每一天都有记录。",
    artists: "你听过的艺人。",
    introBalanced: "你的音乐，你的故事。",
    topSongs: "你最常听的歌曲。",
    topArtist: "焦点艺人：{artist}。",
    genreFocus: "你听得最多的流派：{genre}。",
    peakHour: "你的音乐高峰时段：{time}。",
    weekHighlight: "{weekday} 是你听歌最多的一天。",
    outro: "再来一轮？",
  },
  ja: {
    pulse: "あなたの音楽のリズム。",
    calendar: "あなたの一年を、一日ずつ。",
    artists: "よく聴いたアーティスト。",
    introBalanced: "あなたの音楽、あなたの物語。",
    topSongs: "いちばんよく聴いた曲。",
    topArtist: "注目アーティスト：{artist}。",
    genreFocus: "いちばんよく聴いたジャンル：{genre}。",
    peakHour: "いちばん音楽を聴いた時間：{time}。",
    weekHighlight: "いちばんよく聴いた曜日は{weekday}。",
    outro: "もう一度聴いてみる？",
  },
};
