<p align="center">
  <img src="docs/banner.jpg" alt="Songsta on desktop and Android, with your music library and playback controls">
</p>

<h1 align="center">Songsta</h1>
<p align="center"><strong>Your music. Your library. Wherever you listen.</strong></p>
<p align="center">A free, open-source music player for Windows, Linux and Android.<br>Play your own files, connect your music servers, or combine both in one library. Listen on your device, move playback between devices, or fill your home with music.<br><strong>No music server required. No Songsta account. No ads.</strong></p>

<p align="center">
  <a href="https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-Setup.exe"><img src="https://img.shields.io/badge/Windows-Download-7c5cd6?style=for-the-badge" alt="Download Windows installer"></a>
  <a href="https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-amd64.deb"><img src="https://img.shields.io/badge/Linux-.deb-7c5cd6?style=for-the-badge" alt="Download Linux DEB"></a>
  <a href="https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-x86_64.AppImage"><img src="https://img.shields.io/badge/Linux-AppImage-7c5cd6?style=for-the-badge" alt="Download Linux AppImage"></a>
  <a href="https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta.apk"><img src="https://img.shields.io/badge/Android-APK-7c5cd6?style=for-the-badge" alt="Download Android APK"></a>
</p>
<p align="center">
  <a href="https://github.com/steggi-bernd/Songsta/releases/latest"><img src="https://img.shields.io/github/v/release/steggi-bernd/Songsta?label=release&color=7c5cd6" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-a8324a" alt="GPL-3.0 license"></a>
  <a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/steggi-bernd/Songsta"><img src="https://img.shields.io/badge/Obtainium-Add%20Songsta-7c5cd6" alt="Add Songsta to Obtainium"></a>
</p>
<p align="center"><a href="https://steggi-bernd.github.io/Songsta/">Website</a> · <a href="#install">Install</a> · <a href="docs/GUIDE.md">User guide</a> · <a href="https://github.com/steggi-bernd/Songsta/releases">Releases</a></p>

## One player, however you keep your music

Songsta brings the comfort of a streaming app to the music you already own, without making you depend on a streaming service or a self-hosted setup.

| Your setup | What Songsta does |
| --- | --- |
| **Just your music folders** | Add local MP3s, FLACs and other audio files. Listen offline on your computer or Android phone. No server needed. |
| **Your own music server** | Connect Jellyfin on desktop or Android, or Navidrome / a compatible Subsonic server on desktop. |
| **A mixture of both** | Local and server music become one library. Duplicate songs appear once; Songsta prefers an available local copy. |
| **Computer and phone at home** | Pair Songsta directly over your home network, without a separate music or sync server. Share library organisation, listening state and playback control while the computer is running Songsta. |
| **An always-available sync setup** | Run the optional Songsta sync service alongside Jellyfin to keep playlists, listening history, analysis and playback state in step across devices. |

![Songsta Home: recently played music, library navigation, and mixes from your own collection](docs/screenshots/local/home.jpg)

## Your music, in every room

The device that stores a song, the device you use to control it and the device that plays it do not have to be the same.

- **Listen here:** use your computer, phone, headphones or system audio output.
- **Move playback:** carry on listening on another connected Songsta device or compatible network player.
- **Play together:** group compatible speakers and receivers, with individual volume controls and timing adjustment.
- **Play separately:** let the living room play an album while another room plays a different playlist, with its own queue.
- **Home Assistant:** Songsta players in Home Assistant's rooms for voice and automations, through the sync service, also while your computer is off.

Songsta supports compatible UPnP/DLNA renderers, Chromecast, Google TV and Nest speakers. Local files can be served directly from the computer or phone that holds them over the home network; a dedicated media server is not required for casting. Device support, available formats and network reachability determine which combinations work. Bluetooth audio uses the operating system's audio outputs. Pairing or the optional sync service enables control between Songsta installations.

![The Songsta devices panel showing computers, phones, receivers and independent playback sessions](docs/screenshots/local/devices.jpg)

[See how to connect devices, pair a phone and set up multiroom playback →](docs/GUIDE.md#devices-and-multiroom)

## Rediscover the music you already have

Home is built from your library: recent albums, favourite songs, listening history, genres and personalised mixes. Explore by artist, album, year or genre; build dynamic playlists with rules instead of maintaining every song by hand.

With the **optional media analysis**, Songsta measures tempo, key and energy. **Sounds like** finds matching music from your own collection, and the interactive Camelot wheel lets you explore harmonically related keys. Mixes can flow between songs using musical similarity as well as listening habits. **Song DNA** finds passages your songs share (the same melody in another key, a motif that returns on an album, another take of a song); compare them A/B in time, change over into the other song mid-passage, or start an echo mix that wanders from song to song. Nothing needs to be analysed if you prefer a straightforward player.

![Sounds like with measured tempo, key, energy and the interactive Camelot wheel](docs/screenshots/local/sounds-like.jpg)

## Built for listening

| Feature | Details |
| --- | --- |
| Audio | MP3, AAC, FLAC up to 24-bit/192 kHz, WAV, Ogg and Opus; additional desktop formats through FFmpeg. Actual playback format information in the player. |
| Playback | Gapless albums, crossfade, beat-aware Automix, skip silence, playback speed and ReplayGain volume leveling. |
| Equalizer | Desktop 10-band and parametric EQ, AutoEQ headphone profiles and Equalizer APO import. Android 10-band EQ. |
| Queue | Drag to reorder, manual queue, predictable shuffle, *Shuffle everything* for the whole library, history and branches from another list. |
| Lyrics | Synced lyrics from your files, Jellyfin or optional online providers; search cached lyrics; full-screen Now Playing and visualizer. |
| Library care | Folder watching, offline downloads, deduplication, album editing and library checks without rewriting your original tags. Swap an MP3 for a FLAC and your playlists follow the better file. |
| Spotify migration | Recover playlists and Liked Songs from exported data, several playlists at once or a whole Spotify or Exportify ZIP; match against your collection and keep track of missing music. |
| Your listening | Personal mixes, listening history and Replay summaries whose stories change with what you actually heard. |
| Languages | English, German, Spanish, French, Italian, Japanese, Brazilian Portuguese, Russian and Simplified Chinese. |
| Privacy | No Songsta account, ads or usage analytics. Optional external services can be controlled individually. |

![Full-screen Now Playing with cover art and synchronized lyrics](docs/screenshots/local/now-playing.jpg)

## On your phone

Songsta for Android is an independent player, not just a remote for the desktop app. Import music folders, connect Jellyfin, download tracks for offline listening, or pair with your computer at home. Control playback from the lock screen, headphones or notification; move music to compatible network speakers.

![Songsta for Android: Home, Now Playing, lyrics and devices](docs/screenshots/phone/phone.jpg)

The Android app is still young and has had more emulator testing than real-device testing. Feedback and reproducible issue reports are welcome. [Android guide and build instructions](mobile/README.md).

## Install

All downloads are available from [GitHub Releases](https://github.com/steggi-bernd/Songsta/releases/latest).

| Platform | Download and setup |
| --- | --- |
| Windows 10/11 (64-bit) | [Songsta-Setup.exe](https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-Setup.exe). Run the installer. The unsigned installer may trigger SmartScreen; verify the source before proceeding. For extra formats, install FFmpeg (e.g. `winget install ffmpeg`). |
| Linux (64-bit) | [.deb](https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-amd64.deb) for Debian-based systems; [AppImage](https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta-x86_64.AppImage) for other distributions. The .deb includes the FFmpeg dependency; AppImage needs FFmpeg separately. |
| Android 7+ (64-bit) | [Songsta.apk](https://github.com/steggi-bernd/Songsta/releases/latest/download/Songsta.apk). Allow installation from the chosen source only if you trust the APK. Updates are available in the app or via Obtainium. |

```bash
# Debian / Ubuntu / Mint
sudo apt install ./Songsta-amd64.deb

# AppImage
chmod +x Songsta-x86_64.AppImage
./Songsta-x86_64.AppImage
```

AppImage requires FUSE 2. If Chromium's sandbox prevents startup on your distribution, prefer the .deb where supported. See the [installation and troubleshooting guide](docs/GUIDE.md#install-and-update) for details, including the APK signing fingerprint.

### Optional sync service

For a dedicated sync setup, download `songsta-sync.zip` from Releases and follow the [sync service instructions](sync-server/README.md). It runs as a Docker container (amd64/arm64) alongside Jellyfin, uses your Jellyfin login, and stores synchronisation data rather than your music files.

```bash
JELLYFIN_NETWORK=<network Jellyfin is on> DATA_PATH=/path/for/its/data docker compose up -d
```

You do **not** need this service to play files, use a music server, cast music or pair a phone directly with Songsta at home. Home Assistant needs it.

### Home Assistant

Home Assistant 2026.11 or newer adds the Songsta integration under **Settings → Marketplace → Add from link** with `steggi-bernd/Songsta`. From 2026.9, unpack `songsta-home-assistant.zip` from Releases into Home Assistant's configuration folder and restart it once. Then pair it in Songsta under **Settings → Extensions → Home Assistant** with the code shown there and choose the speakers Songsta may play on.

## Privacy and control

Your music library, playlists, likes and listening history remain on your devices and, if enabled, your own sync service. Your music server may require its own login; Songsta itself has no account system.

Optional services supply covers, artist information, lyrics, headphone EQ profiles and update checks. In **Settings → Network & privacy**, you can inspect what each service is used for and choose which ones are allowed. Local listening works without them. Desktop Jellyfin session credentials and Navidrome authentication material are protected using Electron's safeStorage, with OS keyring support where available.

## Documentation, feedback and development

- [Full user guide](docs/GUIDE.md) — setup, library, playback, devices, sync and troubleshooting.
- [Test documentation](docs/TESTDOKUMENTATION.md) · [Executed test catalog](docs/TESTKATALOG.md) — results, regression cases, reproduction commands and remaining checks (German).
- [Current smart-home review](docs/SMART-HOME-TESTS.md) — built-in HA setup/UI, real Home Assistant tests, generic adapter interfaces and remaining hardware checks (English).
- [Report an issue or suggest a feature](https://github.com/steggi-bernd/Songsta/issues).
- [Android development](mobile/README.md) · [Sync service](sync-server/README.md) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md).

```bash
git clone https://github.com/steggi-bernd/Songsta.git
cd Songsta
npm install
npm run dev
npm test
npm run dist:win
```

Requires Node.js LTS and Git. The desktop app uses Electron, React, TypeScript, Tailwind CSS and Zustand; Android uses Expo, React Native and Media3. See the platform-specific documentation for additional requirements.

> Screenshots use an invented demo library with public-domain artwork and NASA imagery; the application itself is real. [Image credits](docs/screenshots/CREDITS.md).

## Credits and license

Songsta started as a fork of [ByTune](https://github.com/rishiteja21/ByTune) by [rishiteja21](https://github.com/rishiteja21), an open-source desktop port of the BitChord Android player, and was rebuilt for local and self-hosted music. Songsta is licensed under the [GNU GPL v3](LICENSE). It is not affiliated with Spotify, Discord, Jellyfin or Navidrome.

Songsta is free and stays free. If you want to support development, [buy me a coffee on Ko-fi](https://ko-fi.com/besteck).
