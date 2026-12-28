<p align="center">
  <img src="docs/banner.jpg" alt="Songsta on a computer and a phone, in sync through your own server, with speakers in every room">
</p>

<h1 align="center">Songsta</h1>
<p align="center"><strong>Your music. Your library. Wherever you listen.</strong></p>
<p align="center">A free, open-source music player for Windows, Linux and Android.<br>It plays the files on your devices and the music on your own server, side by side in one library.<br><strong>No account. No ads. No subscription.</strong></p>

<p align="center">
  <a href="https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-Setup.exe"><img src="https://img.shields.io/badge/Windows-Download-7c5cd6?style=for-the-badge" alt="Download for Windows"></a>
  <a href="https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-amd64.deb"><img src="https://img.shields.io/badge/Linux-.deb-7c5cd6?style=for-the-badge" alt="Download the Linux .deb"></a>
  <a href="https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-x86_64.AppImage"><img src="https://img.shields.io/badge/Linux-AppImage-7c5cd6?style=for-the-badge" alt="Download the Linux AppImage"></a>
  <a href="https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta.apk"><img src="https://img.shields.io/badge/Android-APK-7c5cd6?style=for-the-badge" alt="Download the Android APK"></a>
</p>
<p align="center">
  <a href="https://github.com/steggi-bernd/Songsta/releases/latest"><img src="https://img.shields.io/github/v/release/steggi-bernd/Songsta?label=release&color=7c5cd6" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-a8324a" alt="GPL-3.0 license"></a>
  <a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/steggi-bernd/Songsta"><img src="https://img.shields.io/badge/Obtainium-Add%20Songsta-7c5cd6" alt="Add Songsta to Obtainium"></a>
</p>
<p align="center"><a href="https://steggi-bernd.github.io/Songsta/">Website</a> · <a href="#install">Install</a> · <a href="docs/GUIDE.md">User guide</a> · <a href="#questions">Questions</a> · <a href="https://github.com/steggi-bernd/Songsta/releases">Releases</a></p>

## What brings you here?

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="#just-play-my-music"><img src="docs/screenshots/cards/play.jpg" alt="An album with its cover, a play button and its songs"></a>
      <h3>I just want to play my music</h3>
      <p>Choose a folder, press play. MP3, FLAC and nearly everything else, with covers, lyrics and playlists. Works offline, needs no server, and never changes your files.</p>
      <p><a href="#just-play-my-music"><b>A player for your files →</b></a></p>
    </td>
    <td width="50%" valign="top">
      <a href="#leaving-spotify"><img src="docs/screenshots/cards/spotify.jpg" alt="Import from Spotify: 85 songs already in the library, 2 to check"></a>
      <h3>I'm leaving Spotify</h3>
      <p>Bring your playlists and Liked Songs along, with a list of what you still need. Mixes, lyrics, a yearly review and music on every device, from a library that stays yours.</p>
      <p><a href="#leaving-spotify"><b>What moves, and what doesn't →</b></a></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="#your-server-and-your-smart-home"><img src="docs/screenshots/cards/rooms.jpg" alt="Home Assistant rooms in Songsta: music in the studio, the dining room ready"></a>
      <h3>I run my own server or a smart home</h3>
      <p>Jellyfin and Navidrome in one library with your files. Music on receivers, speakers and TVs, and in Home Assistant's rooms: “Play the evening mix in the kitchen.”</p>
      <p><a href="#your-server-and-your-smart-home"><b>Servers, rooms and voice →</b></a></p>
    </td>
    <td width="50%" valign="top">
      <a href="#away-from-big-tech"><img src="docs/screenshots/cards/free.jpg" alt="Network and privacy settings with “Only my own servers” switched on"></a>
      <h3>I'm getting away from Big Tech</h3>
      <p>GPL-3.0, no account, no tracking. At home on Linux and on Android without Google services. One switch keeps Songsta off the internet, except for your own servers.</p>
      <p><a href="#away-from-big-tech"><b>What leaves your network →</b></a></p>
    </td>
  </tr>
</table>

Any of these is enough on its own. You can start with a folder and add a server, a phone or a speaker whenever you like.

## Just play my music

1. [Install Songsta](#install).
2. Choose the folder with your music.
3. Press play.

Covers, artists and years come from your files, and albums you add to the folder later show up by themselves.

![Songsta's home page: a greeting over a wall of covers, what you heard lately, and new albums](docs/screenshots/local/home.jpg)

- **Plays what you have.** MP3, AAC, FLAC up to 24-bit/192 kHz, WAV, Ogg and Opus. With FFmpeg installed, also ALAC, AIFF, WMA, WavPack, APE and DSD on the computer.
- **Sounds right.** Gapless albums, volume leveling, crossfade, and an equalizer with ready-made curves for your headphones from AutoEQ.
- **Finds it.** By title, artist or a line of the lyrics; by tempo (`120–130 bpm`) or key (`8A`) once your music is measured.
- **Shows the words.** Lyrics run along with the song: from your files, or from the internet if you allow it.
- **Leaves your files alone.** Rename albums, merge the ones your tags split, change covers and genres. The changes stay in Songsta.
- **Thinks along.** The same song twice shows up once. Swap an MP3 for a FLAC, and your playlists follow the better file. A drive that's unplugged keeps its songs in the library until it's back.

![Explore: albums sorted by format, so the ones worth upgrading stand together](docs/screenshots/local/explore.jpg)

## Leaving Spotify

One thing first: **Songsta has no music of its own.** It plays what you own, from your CDs or from shops such as Bandcamp and Qobuz. What it gives you is the comfort you're used to, without the subscription.

| You know it as | In Songsta |
| --- | --- |
| **Playlists and Liked Songs** | Come along from Spotify's own data export or from [Exportify](https://github.com/watsonbox/exportify), several at once and in their order. What you don't own yet becomes a shopping list, and your playlists fill up as the songs arrive. |
| **Mixes made for you** | On Repeat, Rediscover, and mixes by genre, decade, mood and time of day, put together on your computer from your own library. |
| **Wrapped** | Replay, whenever you want: your week, your month, your year, or everything, counted back from today. |
| **Connect** | Take the music along from the computer to the phone to the speakers, queue and all. |
| **Autoplay** | When an album ends, the music goes on, with songs from your library. |
| **Downloads** | Your files are yours. Albums and playlists on your server download with a tap, and songs you've heard stay on the device. |

![Import from Spotify: which songs are in your library, which need a look, and which are missing](docs/screenshots/local/spotify-import.jpg)

![Replay: your year as a story, with hours, plays, songs and artists](docs/screenshots/local/replay.jpg)

## Your server and your smart home

| | |
| --- | --- |
| **Jellyfin** | On the computer and the phone. If you want, likes stay the same on both sides and your plays count there too. A second address takes over when you're away from home. |
| **Navidrome, Subsonic** | On the computer. |
| **One library** | Songs from your folders and your servers stand together. A song that's in both shows up once and plays from the disk. |
| **In sync** | A small [sync service](sync-server/README.md) beside Jellyfin keeps playlists, likes, history and playback the same on all your devices. One Docker container for amd64 or arm64, a Raspberry Pi is enough. Without it, a phone pairs with your computer directly. |
| **Speakers and TVs** | DLNA/UPnP receivers and speakers, Chromecast, Google TV and Nest. Let them play together, or give each room its own music. |
| **Home Assistant** | A Songsta player for every speaker you choose, for dashboards, automations and voice. It works while your computer is off. |
| **Everything else** | Node-RED, n8n, ioBroker, openHAB, Homey or your own script, through a [web API](sync-server/INTEGRATIONS.md#read-and-control) with a key for each. |
| **Plugins** | [Write one](plugins/README.md) in JavaScript. Each runs in a sandbox and gets only the rights you grant. |

![The devices panel: one playlist on three speakers, with Home Assistant's rooms above](docs/screenshots/local/devices.jpg)

```mermaid
flowchart LR
  files["Your music folders"] --> pc["Songsta<br>on the computer"]
  server["Jellyfin<br>or Navidrome"] --> pc
  jelly["Jellyfin"] --> phone["Songsta<br>on the phone"]
  pc <-->|at home| phone
  pc --> out["Speakers, receivers, TVs"]
  phone --> out
  pc <--> sync["Sync service<br>(optional)"]
  phone <--> sync
  sync <--> ha["Home Assistant's rooms"]
```

With one of Home Assistant's voice assistants in the room, you just say it: “Play the night mix in the studio.” “Next song.” “Music in the kitchen too.” “What's playing?”

![Home Assistant's page in Songsta: rooms, what plays in them, and what you can say](docs/screenshots/local/home-assistant.jpg)

[Connect devices, rooms and Home Assistant →](docs/GUIDE.md#devices-and-multiroom)

## Away from Big Tech

- **Free software.** All of it is here under the GPL-3.0: the apps, the sync service and the Home Assistant integration.
- **Nobody watches.** No account, no ads, no usage analytics. Your library, playlists and history stay on your devices and, if you set one up, on your own server.
- **Your data moves with you.** A backup is one file, and playlists export as M3U or CSV.
- **You decide what goes out.** Songsta can look up covers, facts and lyrics on the internet. Every service is listed with what it's for and what it's told, each has its switch, and **Only my own servers** turns all of them off at once. The computer asks at the first start which ones you want; on the phone, they're under **Settings → Network & privacy**.

![Network and privacy: every service on the internet, what it gets to know, and its switch](docs/screenshots/local/privacy.jpg)

<details>
<summary><b>Everything Songsta may ask on the internet</b></summary>
<br>

| Service | What for | What it's told |
| --- | --- | --- |
| MusicBrainz, Cover Art Archive | Facts, years, genres, missing covers | Album, artist and song names |
| iTunes Search | Covers and details the others lack | Album and artist names |
| Wikipedia, Wikidata | Artist bios and photos, genres | Artist and album names |
| Genius | The story behind a song, credits | Song and artist names |
| Lyrics providers | Lyrics your files don't have | Song and artist names |
| Canvas index, Tidal | Looping video covers | Song, artist and album names |
| GitHub | New versions, headphone curves | Nothing about you or your music |
| Discord (off until you turn it on) | Your status there | What's playing |

</details>

**Where it runs without Google, Apple or Microsoft:**

| | |
| --- | --- |
| Linux on the desktop | The `.deb` for Debian, Ubuntu and Mint, the AppImage for the others. Media keys work through MPRIS, logins are kept in GNOME Keyring or KWallet. |
| Android without Google | The APK, or [Obtainium](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/steggi-bernd/Songsta), which fetches updates straight from this page. Songsta needs no Google services, so GrapheneOS, LineageOS or /e/OS should do. It asks for no contacts, location, camera or microphone. |
| Linux on the phone | Ubuntu Touch, Mobian, Droidian and Sailfish OS can run Android apps (Waydroid, AppSupport). Songsta hasn't been tried there yet: [tell us how it goes](https://github.com/steggi-bernd/Songsta/issues). |

## On your phone

Songsta for Android is a player of its own, not a remote. It plays folders on the phone, your Jellyfin server, or the music on your computer at home.

![Songsta on Android: home, player, devices and Replay](docs/screenshots/phone/phone.jpg)

- **Ready for the road.** Download albums and playlists, keep what you've heard, and choose how much data streaming uses.
- **Quick with a thumb.** Swipe a song into the queue, hold it to go off on a tangent and come back later, or run your finger down the alphabet.
- **Everywhere on the phone.** Lock screen, headphones, a widget in the cover's colors, and Android Auto.

![Explore with the alphabet under the finger, lyrics, and two Replay pages](docs/screenshots/phone/phone-more.jpg)

The Android app is younger than the one for the computer and has seen more emulators than real phones. If something is off on yours, [an issue](https://github.com/steggi-bernd/Songsta/issues) helps a lot. [More about the Android app →](mobile/README.md)

## Hear your library anew

If you like, Songsta measures the tempo, key and energy of your songs, on your own computer.

- **Sounds like** finds passages your songs share: the same melody in another key, a motif that comes back, another take. Switch between the two in time, or carry on in the other song mid-passage.
- **Song DNA** finds songs that go together by tempo, key and energy, and the Camelot wheel shows which keys do.
- **Mixes that flow** from song to song by tempo and key, and smart playlists that follow your rules.
- **Lyrics in full screen**, with a visualizer that listens along.

![Sounds like: a song's tempo, key and energy, the Camelot wheel, and where the song is like others](docs/screenshots/local/sounds-like.jpg)

![Now Playing in full screen, with the lyrics running along](docs/screenshots/local/now-playing.jpg)

## What Songsta doesn't do

- **Stream a catalog.** No Spotify, no YouTube, no podcasts. Only music you have.
- **Run on iPhone, iPad or Mac.** There are no downloads for them.
- **Connect the phone to Navidrome.** That works on the computer only so far.
- **Play to an Amazon Echo directly.** It takes Home Assistant or Bluetooth.

## Install

| | |
| --- | --- |
| **Windows 10/11** (64-bit) | [Songsta-Setup.exe](https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-Setup.exe). The installer isn't signed, so SmartScreen asks before it runs: **More info → Run anyway**, if you got it from here. |
| **Linux** (64-bit) | [Songsta-amd64.deb](https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-amd64.deb) for Debian, Ubuntu and Mint, or [Songsta-x86_64.AppImage](https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-x86_64.AppImage) for other distributions |
| **Android 7 or later** (64-bit) | [Songsta.apk](https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta.apk), or add this page to [Obtainium](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/steggi-bernd/Songsta) |

```bash
# Debian, Ubuntu, Mint
sudo apt install ./Songsta-amd64.deb

# Other distributions (needs FUSE 2)
chmod +x Songsta-x86_64.AppImage
./Songsta-x86_64.AppImage
```

ALAC, WMA, DSD and a few other formats need FFmpeg. The `.deb` brings it along; elsewhere, install it yourself, on Windows with `winget install ffmpeg`. The guide has [the details for each system](docs/GUIDE.md#install-and-update), with the fingerprint the APK is signed with.

<details>
<summary><b>The sync service, for people with a Jellyfin server</b></summary>
<br>

Download `songsta-sync.zip` from [Releases](https://github.com/steggi-bernd/Songsta/releases/latest) and start it on the machine Jellyfin runs on:

```bash
JELLYFIN_NETWORK=<network Jellyfin is on> DATA_PATH=/path/for/its/data docker compose up -d
```

It uses your Jellyfin login and keeps Songsta's lists, not your music. The apps find it by themselves. [All settings →](sync-server/README.md)

You don't need it to play files or a server's music, to cast, or to pair a phone with your computer at home. Home Assistant needs it.

</details>

<details>
<summary><b>The Home Assistant integration</b></summary>
<br>

1. Set up the sync service above.
2. In Home Assistant 2026.11 or later, open **Settings → Marketplace → Add from link** and enter `steggi-bernd/Songsta`. From 2026.9 on, unpack `songsta-home-assistant.zip` from [Releases](https://github.com/steggi-bernd/Songsta/releases/latest) into Home Assistant's configuration folder and restart it once.
3. In Songsta, open **Settings → Extensions → Home Assistant**, enter the code it shows in Home Assistant, and choose the speakers it may play on.

[Rooms, voice and what you can say →](docs/GUIDE.md#home-assistant)

</details>

## Questions

<details>
<summary><b>Do I need a server?</b></summary>
<br>
No. A folder with music is enough, on the computer and on the phone. A server is for people who have one or want one.
</details>

<details>
<summary><b>Does Songsta change my music files?</b></summary>
<br>
No. New names, covers, genres and merged albums are Songsta's own notes. Your files and your server stay as they are.
</details>

<details>
<summary><b>Where do I get music if I leave Spotify?</b></summary>
<br>
From the CDs you already have, second-hand ones, and shops that sell downloads, such as Bandcamp, Qobuz or 7digital. Songsta's list of missing songs can link to them; that's off until you turn it on, and Songsta earns nothing from it.
</details>

<details>
<summary><b>Can I use it next to Jellyfin's or Navidrome's own apps?</b></summary>
<br>
Yes. Songsta only reads your music there. If you allow it, likes stay the same on both sides and your plays count there too.
</details>

<details>
<summary><b>There are two of us at home. Does that work?</b></summary>
<br>
Yes. Each person can have a profile with their own playlists, liked songs and history. You can play each other's music, and <b>Listen together</b> mixes both tastes.
</details>

<details>
<summary><b>What does it cost?</b></summary>
<br>
Nothing, and there is no paid version. If you'd like to support it, there's <a href="https://ko-fi.com/besteck">Ko-fi</a>.
</details>

<details>
<summary><b>Which languages does it speak?</b></summary>
<br>
English, German, Spanish, French, Italian, Japanese, Brazilian Portuguese, Russian and Simplified Chinese. Corrections are welcome.
</details>

## Documentation, feedback and development

- [User guide](docs/GUIDE.md): setup, library, devices, sync and troubleshooting
- [Report a problem or suggest something](https://github.com/steggi-bernd/Songsta/issues)
- [Android app](mobile/README.md) · [Sync service](sync-server/README.md) · [Web API](sync-server/INTEGRATIONS.md) · [Plugins](plugins/README.md)
- [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Smart-home tests](docs/SMART-HOME-TESTS.md) · [Test documentation](docs/TESTDOKUMENTATION.md) (German)

```bash
git clone https://github.com/steggi-bernd/Songsta.git
cd Songsta
npm install
npm run dev        # the app, with live reload
npm test
npm run dist:win   # an installer
```

You need Node.js LTS and Git. The desktop app is built with Electron, React, TypeScript, Tailwind CSS and Zustand, the Android app with Expo, React Native and Media3.

If Songsta is what you were looking for, a star helps others find it.

## Made with AI

Most of what Songsta has gained since the fork was written with AI coding tools, Claude and OpenAI Codex. [steggi-bernd](https://github.com/steggi-bernd) decides what gets built and tries new versions before they're released. If you find something that's off, please [open an issue](https://github.com/steggi-bernd/Songsta/issues).

## Credits and license

Songsta started as a fork of [ByTune](https://github.com/rishiteja21/ByTune) by [rishiteja21](https://github.com/rishiteja21), an open-source desktop port of the BitChord Android player, and was rebuilt for local and self-hosted music. It is licensed under the [GNU GPL v3](LICENSE) and is not affiliated with Spotify, Discord, Jellyfin, Navidrome or Home Assistant.

The screenshots show the real app with an invented library. The photos on its covers are CC0, from Unsplash through Wikimedia Commons: [image credits](docs/screenshots/CREDITS.md).
