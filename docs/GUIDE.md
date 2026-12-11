# Songsta user guide

Songsta is a player for your own music. Start with a folder of audio files, connect a music server if you have one, or combine them. You can listen on one device, hand playback to another, or use several rooms independently. A separate server is optional.

[Download Songsta](https://github.com/steggi-bernd/Songsta/releases/latest) · [Project overview](../README.md) · [Report a problem](https://github.com/steggi-bernd/Songsta/issues)

## Contents

- [Choose your setup](#choose-your-setup)
- [Install and update](#install-and-update)
- [First launch](#first-launch)
- [Your music library](#your-music-library)
- [Listening and the queue](#listening-and-the-queue)
- [Sound and audio quality](#sound-and-audio-quality)
- [Discover your collection](#discover-your-collection)
- [Lyrics and Now Playing](#lyrics-and-now-playing)
- [Devices and multiroom](#devices-and-multiroom)
- [Synchronisation](#synchronisation)
- [Android](#android)
- [Spotify migration](#spotify-migration)
- [Listening history and Replay](#listening-history-and-replay)
- [Privacy, data and Discord](#privacy-data-and-discord)
- [Troubleshooting](#troubleshooting)
- [Keyboard shortcuts](#keyboard-shortcuts)

## Choose your setup

You do not need to set up everything. Pick the way you already listen, then add more sources or devices whenever you want.

| I want to… | Start with… | Requirements |
| --- | --- | --- |
| Listen to my files offline | Local folders | Songsta and audio files on the device |
| Listen to my server library | Jellyfin, or desktop Navidrome/Subsonic | Existing server and valid login |
| Use both local and server music | Add both kinds of sources | Local folders and reachable server |
| Control my computer from my phone | Phones at home | Songsta on both devices, same reachable home network, computer running |
| Keep my library state in sync via a server | Songsta sync service | Jellyfin and optional Docker service |
| Play through a receiver or Chromecast | Devices panel | Compatible output and reachable network; no dedicated media server necessary |
| Play several rooms at once | Device grouping or independent playback | Compatible reachable outputs |

Music sources, data synchronisation and audio outputs are distinct. A music server provides songs; synchronisation shares things such as playlists and playback state; an audio output is where you actually hear the music. You can use only one of these layers or combine them.

## Install and update

Find installers in [Releases](https://github.com/steggi-bernd/Songsta/releases/latest). Download only from the project or a source you trust.

### Windows

Windows 10/11, 64-bit. Run `Songsta-Setup.exe`; select **Change…** to choose a different installation folder. The installer is not code-signed, so Windows SmartScreen may display a warning. Verify that the download is from the official release before deciding whether to continue. If it is the expected installer, SmartScreen's *More info* option may expose *Run anyway*.

Songsta replaces an older ByTune Local installation (the app's former name, app ID `com.bytune.local`); it does not replace the original ByTune or share that app's data. Songsta's data is in `%APPDATA%\Songsta`. Updates can download automatically and install when Songsta closes, or through **Restart now** when available.

For formats requiring FFmpeg, install it separately, for example:

```powershell
winget install ffmpeg
```

### Linux

For Debian, Ubuntu, Mint and similar 64-bit systems, install the `.deb` (includes an FFmpeg dependency):

```bash
sudo apt install ./Songsta-amd64.deb
```

For other distributions, use the AppImage and install FFmpeg through your package manager if needed:

```bash
chmod +x Songsta-x86_64.AppImage
./Songsta-x86_64.AppImage
```

AppImage requires FUSE 2 (`libfuse2t64` on Ubuntu 24.04 and later, `libfuse2` on earlier versions, `fuse-libs` on Fedora, `fuse2` on Arch). If a distribution restricts Chromium's sandbox and reports a SUID sandbox helper error, prefer the `.deb` where supported; it installs the AppArmor profile. Do not disable the sandbox as a routine workaround.

Data is stored in `~/.config/Songsta`; desktop keyring support (GNOME Keyring, KWallet) protects server credentials where available. Updates are announced with a release link. Media keys use MPRIS; Wayland may prevent the mini player from staying on top. Linux packages are built in GitHub Actions, while desktop development and testing have primarily taken place on Windows.

### Android

Use `Songsta.apk` on Android 7 or later (64-bit). If Android or Play Protect prompts you, verify the origin of the APK before allowing installation. Install a new release over the old one to retain data. Updates are offered in **Settings → This app**; automatic downloads use Wi-Fi. You can also use [Obtainium](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/steggi-bernd/Songsta).

The current signing certificate SHA-256 fingerprint documented by the project is:

```text
abe89dfcdab384e4ddb238ef03dc6b36a6140900aa83d03f2e433fa5a6fc45d2
```

Verify with `apksigner verify --print-certs Songsta.apk`. Versions through 1.5 used the development signing key; the key handover supports upgrades on newer Android releases, while Android 7/8 continue using the older key.

## First launch

On desktop, the setup asks where your music lives, which external services you want to allow and whether to analyse your music. On Windows it may also offer a local-network firewall rule for playback devices. None of the optional music analysis, server or network features is required to listen to local files.

1. Choose a folder with your music, connect a music server, or do both. You can add sources later in Settings.
2. Decide whether optional metadata, lyrics and other external services may connect to the internet. You can change these choices individually later.
3. Start media analysis if you want tempo-, key- and energy-based features, or skip it.
4. On Windows, decide whether to allow network playback access if prompted. You can leave it disabled if you only listen on the computer.

On Android, start with a folder or Jellyfin, or pair with your computer at home as described under [Synchronisation](#synchronisation).

The app follows the system language by default; select another in **Settings → Display**: English, German, Spanish, French, Italian, Japanese, Brazilian Portuguese, Russian or Simplified Chinese. Most of the translations are first editions, and corrections are welcome. Screenshots and menu names in this English guide may differ in other languages.

Also in **Settings → Display** on desktop: **App icon** tints Songsta's logo, or the tile behind it, in your accent colour, so it's easy to find in the taskbar.

## Your music library

![Home: shortcuts, mixes and recently added albums](screenshots/local/home.jpg)

### Add local music

Use the local music/folder controls in Settings or the Local Music page to select folders. Songsta reads audio tags and cover art. While the desktop app is running, folder watching picks up newly added, changed or removed files. You can also rescan a source manually.

Local music works without internet. Files on removable drives or NAS mounts need to remain accessible; unavailable entries are dimmed and become available again when the drive or network returns.

### Connect a music server

On desktop, choose Jellyfin or Navidrome/Subsonic and enter its address and login. Jellyfin also supports an API key. On Android, the documented music-server integration is Jellyfin. Your login is for your own server, not a Songsta account.

The server page offers refresh, search and disconnect. New server content is read at startup and can be refreshed manually. Disconnecting a source does not delete music from the server.

For Jellyfin, configure an additional away-from-home address if you have a secure tunnel or reverse proxy leading to the same server. Songsta can switch between the home and remote addresses as reachability changes. The app does not create the remote-access tunnel for you. Avoid exposing an unprotected server to the internet.

### One song, multiple copies

Songsta combines duplicates into one song and aggregates their play counts. If a song has both a local and server copy, an available local copy is preferred; playback can fall back to another available version. You do not need separate playlists for local and server files.

### Offline downloads

Choose **Download for offline** on a server song, album or playlist. Desktop saves original files in its offline library folder. Android can download originals or compact 192 kbps MP3 versions (depending on settings/server capability); downloads can run with the screen off. Mobile data downloads are optional.

An album or playlist downloaded as a whole is remembered: newly added or previously missed songs are completed when possible. Downloaded copies and their server originals appear as one song in the library.

### Organise and repair your library

Open an album's pencil button (or its context menu on desktop; the three-dot menu on Android) to edit its displayed title, picture or artist associations, merge split albums and undo merges. Songsta's edits do not rewrite audio tags or original files. With sync enabled, supported album edits are shared between devices.

![Album editor showing metadata and a suggested merge](screenshots/local/album-editor.jpg)

**Groups** keep albums and playlists together like folders: drag one onto another in the library or in Explore (on Android, hold one and drag it onto another). A group shows as a stack of its covers; opened, its albums slide out in a drawer, and anything dropped into the drawer joins the group. In a list that runs A–Z, a group stands under its own name; under *Recently played* it stands where the album or playlist of it you heard last would.

**When files change**, songs follow them. Replace an MP3 with a FLAC of the same song, and playlists, likes and dates move to the better file. A song whose file is gone shows greyed out with a note, unless its whole folder is just unreachable for now (an unplugged drive, for example).

**Songs without an album** groups loose tracks. Use **Make an album…** to assign them to an existing or new album with a title, artist, year and order.

Open **Settings → Library → Library check** to find inconsistent artist names, split albums, duplicate tracks, missing covers, years or genres, and songs without an album. Use the available fixes or inspect the underlying entries.

![Library check showing missing album associations and split albums](screenshots/local/library-check.jpg)

Optional online enrichment uses MusicBrainz, Cover Art Archive, iTunes Search, Wikidata, Wikipedia and Wikimedia Commons for missing metadata, genres, artwork and artist information. Genre names are normalised into families and multi-artist credits are split for browsing. You control external services in Network & privacy.

## Listening and the queue

Start playback from a song, album, artist page, playlist or mix. The player stays available as you browse.

- **Add to queue:** adds a song behind other manually queued songs, before the automatically continuing list. Manual additions play in the order you add them.
- **Reorder:** drag upcoming songs to change the order. The queue shows the actual upcoming sequence.
- **Branch off:** insert a song and the remainder of its list as a named block. Remove the block with its cross to return to the previous continuation where possible.
- **Shuffle:** rearranges what is coming; Previous returns to songs you actually heard. Duplicate copies of the same song are treated as one song.
- **Shuffle everything:** plays your whole library in a random order, without an end; every song comes once before any comes again. On desktop, use the shuffle button at the top of the library panel or **Shuffle everything** in Explore; on Android, the button in Your Library.
- **Repeat:** repeat the list or song. By default skipping out of repeat-one changes to repeat-all; adjust this in Settings if desired.
- **Mute song:** use the song's menu (or swipe left on Android). It is skipped in albums, playlists and shuffle, but plays when explicitly requested. Unmute through the same controls.
- **Autoplay:** when an album or list is through, the music goes on with songs at random from your library. The next ones stand in the queue under *At random from your library*, and whatever you add to the queue plays before them. Turn Autoplay off in Settings to stop at the end of the list.

![Queue showing manual entries, a named branch and the original continuation](screenshots/local/queue.jpg)

Use the right-side queue panel to inspect what comes next and recently played items. On desktop, drag a song or list to the appropriate playlist or queue when supported. If a source becomes unavailable, Songsta attempts alternative copies and may skip unplayable songs rather than stopping at every missing file.

## Sound and audio quality

### Formats and playback information

Desktop plays MP3, AAC, FLAC up to 24-bit/192 kHz, WAV, Ogg Vorbis and Opus directly. AIFF, ALAC, WMA, WavPack, APE and DSD can use FFmpeg, with conversion to a cached 24-bit FLAC for seeking. The player's quality information describes the known playback format (lossy, lossless, Hi-Res, codec, bit depth, sample rate or bitrate). Actual output depends on the device and signal path; a lossless source does not guarantee an unchanged output on every receiver.

On Android, tap the quality indicator to select **Original**, **Compact** or **Automatic** where available. Original preserves the source stream when supported; compact playback saves bandwidth. Device/format compatibility may differ between desktop and Android.

### Adjust the sound

- **ReplayGain / volume leveling:** reduces loud tracks using ReplayGain tags; select per-track or per-album adjustment and a target such as −18, −14 or −11 LUFS. Desktop only reduces gain; it does not boost quiet files.
- **Equalizer:** desktop offers ten bands or a parametric EQ, with live response curves, AutoEQ headphone corrections and Equalizer APO import. Android offers a ten-band EQ.
- **Crossfade:** fades between songs over a chosen duration.
- **Automix:** uses beat information to align transitions more musically than a fixed crossfade.
- **Gapless:** preserves continuous playback for albums whose tracks run into one another; these are not crossfaded.
- **Other playback options:** skip silence, playback speed and autoplay; Android also offers *Even out loud and quiet* for wide dynamic-range listening on headphones.

These controls depend on the playback path and device. A network renderer may not apply the desktop's local audio processing.

### Optional media analysis

In **Settings → Library → Media analysis**, start, pause or resume measurement of tempo, key and energy. Local desktop files use FFmpeg; server songs are measured from a short audio segment. The analysis runs in the background and does not rewrite your audio files. Failed measurements can be inspected and retried; the app also retries when appropriate. New tracks can be measured automatically after you enable the feature. Corrections and measurements can be shared via sync.

Analysis is voluntary. Standard playback, albums, playlists, and library browsing do not require it. Some sound-based mix and filter features need measured tracks to offer meaningful results.

## Discover your collection

### Home, Explore and artist pages

Home uses your own collection: shortcuts, recent music, favourite songs, recently added albums, playlists, genres, top artists and personalised mixes. There is no external streaming catalogue. Recommendations become more useful as you listen.

Explore provides a grid of albums, artists, playlists and genres. Sorted by title, artist or name, the tiles stand under large letters, and the alphabet rail at the side marks the letter you're at; sorted by release, they stand under their years. Android shows the same letter and year timelines. A genre page also lists the library's sub-genres and related genres, with shelves of albums from the closest ones; those albums keep their own genre. Artist pages collect popular songs based on your plays, liked songs, albums, singles/EPs, appearances and optional artist information.

![Artist page with library music and artist information](screenshots/local/artist.jpg)

Song lists support configurable columns (album, dates, genre, format, play count, tempo, key and more). Click a heading to sort, drag the grip to resize and drag headings to reorder where available.

### Smart playlists

Create a smart playlist from the library's create menu. Define whether all rules or any rule must match, add conditions, select an order and optionally a song limit. The list updates from the library rather than being manually maintained.

Rules include artist, album, genre or genre family, year, date added, play count, last played, duration, format, sample rate, bit depth, source, liked status, tempo, energy and key. Try presets such as *Workout* or *Wind down*. The editor shows the match count. **Flow** orders the selected songs using the available sound analysis and artist variety.

### Sounds like

![Sounds like with a song's audio facts, the Camelot wheel and matching tracks](screenshots/local/sounds-like.jpg)

Open **Sounds like** beside a song's measured facts or from a supported artist page. The view uses tempo, musical key and energy to find related tracks from your own library.

- **Same tempo:** compare tempo within the selected BPM window; half and double time may also count as close.
- **Same key:** depending on the selected rule, include the exact key or its harmonic neighbours.
- **Both:** use both tempo and key.
- **Same energy:** find songs with comparable measured energy.

Open **Advanced** to adjust tempo range, key rules, energy, genre families, liked-only filtering and exclusion of songs played today. *Play as a mix* orders matching songs for a flowing listening session. *Keep as playlist* saves the selection. Other sections use listening history and analysis to offer songs often heard together and mixes by sound (late night, run, focus, sunlit or key-based).

#### Understand the Camelot wheel

Camelot notation labels minor keys A and major keys B. For example, 8A is A minor and 8B is C major. The same key, adjacent numbers within the same ring (including 12 ↔ 1), and the same number in the other ring are common harmonic neighbours. They are highlighted around the selected key in Songsta's accent colour. Musical compatibility is a guide, not a guarantee of a good transition.

Hover a key to see its name and the number of measured songs, and hear a song from that key using the offered play control. Select another key to aim matching at it; select the reference again or use **Back to…** to return. **Correct the key** updates a mistaken measurement for the song; use the measured-key option to restore it. Arrow keys navigate the desktop wheel and Enter selects a key.

### Song DNA

**Song DNA** compares whole songs passage by passage and shows where a song shares a run of notes with others in your library. Open it from the player bar, a song's menu or **Song DNA** in the right panel. It needs the audio analysis, which you start on the **Local music** page (or your server's page) or right on the Song DNA page; new songs can be analysed automatically.

- The song appears as a line along its length, with the shared passages in the colour of the song they're shared with. Point at the line to see the song's waveform.
- Each related song has one card, however many passages it shares, with a word for the kinship: another take of the song, the same melody a few semitones higher or lower, a motif that returns on the same album, one long shared passage, or a similar run of notes. Faint likenesses are folded away.
- Open a card to see both songs as strands, joined by ribbons where they match. **A** and **B** play the passage in either song and switch in time; **Loop** keeps to the passage. **Go on listening from here** plays the other song from that passage.

**More with it:**

- **Echo mix** starts a mix that moves from song to song, changing over where their shared passage begins.
- **In the player**, the passages show as marks on the seek bar. While one plays, the line under the artist says **Sounds like …**; click it to carry on in that song at the same spot.
- **Other takes** lists the same song again: on another release, live, as a demo or a remix, or as a cover. They aren't drawn on the song's line, which is about other songs.
- **Family** shows the songs related to this one, and theirs.

### Mixes that flow

Personal mixes use your music, including genre/decade, On Repeat, Rediscover and time-of-day mixes. Sound analysis allows Songsta to consider key, tempo, energy, artist variety and recent skips when arranging a mix. Some sound-based mixes require a minimum number of matching songs. Unmeasured songs cannot be evaluated for harmonic compatibility. Use *Sort flowing* in a playlist to arrange its tracks with this logic.

## Lyrics and Now Playing

![Full-screen Now Playing showing artwork and synchronized lyrics](screenshots/local/now-playing.jpg)

Songsta looks for your own lyrics first: a `.lrc` file next to the track, embedded lyrics and Jellyfin lyrics. Optional providers such as LRCLIB and KuGou can fill missing lyrics, with results cached on disk. Searching a remembered lyric line searches lyrics already cached on the computer, not every song on the internet.

On desktop, press **N** for full-screen Now Playing, with artwork, lyrics, queue and artwork-driven atmosphere. The visualizer reacts to sound. A picture-in-picture mini player offers compact controls, and Windows taskbar previews include transport buttons. **Settings → Startup & updates** controls opening with Windows.

## Devices and multiroom

![The devices panel: computer, other Songsta installations, network players and independent playback](screenshots/local/devices.jpg)

The speaker button by the player volume opens Devices. This is separate from the list of music sources: here you choose where music is heard.

### Listen on this device

Select **This computer** or **This phone** to play locally. On desktop, choose a system audio output such as headphones, USB DAC or Bluetooth speakers where supported. Pair Bluetooth devices in the operating system first. They are not the same as direct Cast or DLNA destinations.

### Move playback to another device

For another Songsta installation, first establish a pairing or sync connection (see [Synchronisation](#synchronisation)). Open Devices and select the destination; the shared playback continues from the current position where supported. For compatible network players such as receivers, Chromecast, Google TV and Nest speakers, select the discovered device. A sleeping receiver may take time to start.

The device holding the audio file can serve it over the home network. A compatible receiver can therefore play a file from the computer or phone even if you do not have Jellyfin or any other music server. The source device must remain reachable; some server tracks can be fetched directly by a renderer, while others are relayed by Songsta.

### Play on multiple devices together

Use **Choose several devices** in the Devices panel or **Play along** on an available device. Choose the outputs and **Play together**. Each member has its own volume; remove a member to stop music there without necessarily stopping the rest of the group.

Each renderer fetches and buffers audio independently. Songsta brings devices close in timing, but separate network renderers are not guaranteed to be sample-accurate. Use **Fine-tune timing…** to adjust a device in 50 ms steps if needed. A Cast group made in Google's own app appears as one output and uses the platform's own synchronisation.

### Play different music in another room

Choose **Play something else here** on a compatible network device, or select several outputs and **Other music**. Choose a song or list: the music goes to the selected zone, with its own queue, rather than replacing your current playback. You can cancel the selection before choosing music. Controls in the devices panel operate that zone.

A second stream on another Songsta installation is a separate concept: use **Start a second stream** when following another device to make the two players independent until you end it.

### Receivers, TVs and other devices

Compatible Denon/Marantz receivers may power off about half a minute after music leaves, unless you select **Keep on**. Supported Google TV/Android TV devices can be paired with a code for remote power control. A linked receiver/input can follow the TV. Behaviour varies by device model; power controls and input routing require supported hardware and setup.

Amazon Echo is not a direct Cast/DLNA music destination in Songsta; where supported, pair it as a Bluetooth speaker via your operating system. Fire TV is not directly castable through this mechanism. The app may list devices that need a different connection method rather than offering unsupported direct playback.

### Home Assistant

With the optional [sync service](#option-c--optional-dedicated-songsta-sync-service) beside Jellyfin, Songsta plays your server's music in Home Assistant's rooms, also while your computer is off. Home Assistant 2026.11 or newer adds the integration under **Settings → Marketplace → Add from link** with `steggi-bernd/Songsta`; from 2026.9, unpack `songsta-home-assistant.zip` from the release into Home Assistant's configuration folder and restart it once.

Then open **Settings → Extensions → Home Assistant** in Songsta and enter the code it shows in Home Assistant. A code is valid for ten minutes and only once; Songsta never needs a Home Assistant token, and the two talk only on your home network. Choose the speakers Songsta may play on, each with a starting and a highest volume, and MP3 for speakers that can't play the original file. Home Assistant gets a Songsta player for each in the same room, for voice ("play the evening mix in the kitchen", "what's playing?") and automations. The rooms show under Devices on the computer and the phone.

### Local-network permission

Windows may block a renderer or paired phone from reaching the local files served by Songsta. If needed, use Songsta's offered private-network firewall rule. Do not open access on public networks just to make local casting work. Network isolation, device sleep or unsupported formats can also prevent playback; see [Troubleshooting](#troubleshooting).

## Synchronisation

Songsta offers several ways to share state. None is required for local listening.

### Option A — direct computer-to-phone pairing, no separate server

1. Connect the computer and phone to a reachable home network.
2. On desktop, open **Settings → Sync & devices**, turn on **Phones at home**, then choose **Pair a phone**.
3. On Android, open **Settings → Sync and devices → Link to a computer** and enter the pairing code.
4. Keep the computer running Songsta while using the direct connection. Windows may request the private-network firewall rule.

Supported library organisation, playlists, playback state, favourites, listening history and analysis can be shared while connected. A file held only by one paired device can be played on the other through the source device; the source must remain available. A phone serving a local file may stay awake and display a notification.

### Option B — use the music server's own sync

Under **Settings → Sync & devices**, Server sync can share Liked Songs with the music server's favourites and report play counts. A Jellyfin API key may require choosing a user for user-specific data. This is not the same as complete Songsta sync, which additionally shares playlists, their order and other app-specific state.

### Option C — optional dedicated Songsta sync service

For a dedicated service, download `songsta-sync.zip` from [Releases](https://github.com/steggi-bernd/Songsta/releases/latest). It runs alongside Jellyfin in Docker, for amd64 or arm64 (including compatible Raspberry Pi setups). It stores Songsta's synchronisation data, not the music files, and uses your Jellyfin login.

Follow the [sync-service README](../sync-server/README.md) for installation, network configuration, remote access and updates. The documented launch command is:

```bash
JELLYFIN_NETWORK=<network Jellyfin is on> DATA_PATH=/path/for/its/data docker compose up -d
```

The apps discover the service when configured and reachable. Supported state includes playlists, favourite order, muted songs, pins, sort/group organisation, album edits, listening history, media analysis, playback position and device control. An outdated service may not support every current feature; check its version and update instructions.

### One shared stream, or separate streams

With a sync or pairing connection, a Songsta device can show and steer what another device plays. Select **This computer** or **This phone** under Devices to bring playback to that device. **Start a second stream** makes a device independent until the second stream is ended. The shared queue supports edits from multiple devices, including distinguishing repeated entries.

A speaker group plays the same music; an independent playback zone has another queue. Neither should be confused with syncing library data.

## Android

![Android Home, player, lyrics and device panel](screenshots/phone/phone.jpg)

The Android app has Home, Search/Explore, Your Library, album, artist and playlist pages, along with playback controls on the lock screen, notification and supported headset buttons.

- Add local folders, connect Jellyfin, pair with the desktop or combine local and server music. Navidrome/Subsonic is currently desktop-only.
- Pull down on Home to refresh library data. The greeting shows what is being read.
- Swipe a song right to add it to the queue, hold to branch off, or swipe left to mute it. The song menu offers the corresponding actions. Hold an album or a playlist in Your Library or Explore to add all of it to the queue.
- Scroll below the player for lyrics, the upcoming queue and song facts; the half Camelot wheel can be swiped to explore keys.
- Download songs, albums or playlists for offline use. The app can open from cached library data without a connection.
- Set a second Jellyfin address for remote access, if your own network setup provides it. Original/Compact/Automatic quality choices and mobile data permissions help manage bandwidth.
- Adjust fades, skip silence, autoplay, volume leveling, playback speed, EQ, lyrics and appearance in Settings.

Android remains under active development, with more testing in emulators than on real devices. [Report device-specific issues](https://github.com/steggi-bernd/Songsta/issues) with the Android version and model, and see [mobile development documentation](../mobile/README.md).

## Spotify migration

Songsta does not stream Spotify. It matches your exported Spotify lists to music you already own.

1. Export Liked Songs or playlists as CSV with [Exportify](https://github.com/watsonbox/exportify), or use your Spotify data export (`YourLibrary.json` for Liked Songs; `Playlist1.json` or the relevant playlist file for playlists).
2. For favourites, open **Import from Spotify** in Liked Songs or Settings. For a playlist, choose **+ → Recover a Spotify playlist** in the library panel.
3. Review the results: songs in your library, uncertain matches (resolve with Same song, Different or Choose…) and missing music.
4. Add matched songs in their original Spotify order. Export or copy the missing list if you want to complete your collection later. Recovered playlists remember missing entries and can fill them in as matching songs arrive.

![Spotify import showing existing matches, uncertain matches and missing songs](screenshots/local/spotify-import.jpg)

## Listening history and Replay

**Everything you heard** on Home opens the complete history, grouped by day and newest first. Play a song from history to continue with the older songs you heard, or play/shuffle the history.

**Replay** is available in **Settings → Your data**. Choose this month, last month, this year or all time. Explore albums, top tracks and artists, listening times, weekdays, genres, audio and sources, a listening calendar and a closing summary. Scroll or use Page Up/Down on desktop; on Android tap to advance and hold to pause. Some sections depend on having enough history and metadata. With sync enabled, Replay includes supported listening records from other devices.

![Replay opening slide](screenshots/local/replay.jpg)

Some cards appear only when they're true: a song back after at least 90 days unheard, or an artist heard for the first time. Both need your history to reach back far enough. Headlines change from month to month, the same each time you open a month again.

Replay is evolving; it is a view of the data Songsta actually has, not an external profiling service.

## Privacy, data and Discord

Songsta has no account system, ads or usage analytics. Your library, favourites, playlists and listening history live on your devices or your own optional sync service. Your music-server login is separate; desktop uses Electron safeStorage to protect Jellyfin tokens/API keys and Navidrome authentication material, with operating-system keyring support where available.

**Settings → Network & privacy** lets you allow all listed services, only your own servers/home network, or choose individually. Services may provide cover art, metadata, lyrics, Genius song information, AutoEQ profiles or update checks. The optional animated player canvas has its own setting. The app lists service purposes and data sent; the network log records hosts/services in memory. Local audio playback does not require these optional internet lookups.

You can move the desktop data folder from Network & privacy and export/import backups in **Settings → Your data**. Back up your library organisation and listening data before resetting app data; your audio files are separate. Do not assume that a sync service replaces a backup of your music.

Discord status is off until you turn it on under **Settings → Sync & devices**. The Discord app receives song title, artist and album for Rich Presence; artwork comes from public cover sources rather than your private music files or server. A custom application ID can be obtained from the [Discord Developer Portal](https://discord.com/developers/applications).

## Troubleshooting

Use these steps when something does not work. They describe how to diagnose problems with the current app, not a promise that every error has a dedicated diagnostic screen.

| What you see | What to check |
| --- | --- |
| Folder imported, no songs | Correct folder, supported audio formats, read permissions, removable drive mounted and non-music filter. Rescan. |
| Songs are dimmed | Source folder/drive or music server may be offline. Check availability. Other copies and downloads can still play. |
| Server does not answer | Verify the URL (`http://` or `https://`), that the service is running and reachable, and any home/away network configuration. |
| Login rejected | Check the account and password or Jellyfin API key. Verify that the server address points to the intended service. |
| Nothing found in Devices | Ensure compatible devices are awake and on a network that allows discovery and connections. Guest networks, VLANs and Wi-Fi client isolation can block discovery. Refresh the device list. |
| Device found, song does not start | Allow time for the receiver to wake up. Check whether it can fetch audio from the source, whether firewall/network rules allow private-network access, and whether the renderer supports the format. Try another song or local playback. |
| Playback returned to the computer paused | The remote device may have stopped responding or failed to start. Re-establish the connection, then resume where appropriate. |
| Speakers have an audible delay | Use Fine-tune timing; separate renderers are not guaranteed to be perfectly sample-aligned. |
| Phone pairing fails | Check both devices are on a reachable local network, the computer is running Songsta with Phones at home enabled, and the pairing code is valid. Check private-network firewall permissions. |
| Sync service not found | Check that the container is running alongside Jellyfin, its network and URL are correct, and the app is using the expected account. See the sync-service documentation. |
| Some sync features do not work | Check whether the sync service and apps are on compatible versions. Update if necessary. |
| A format cannot play | On desktop, install FFmpeg for formats that need conversion. Check the file on another player if conversion still fails. |
| Sounds like has no results | Analysis may be disabled, paused or incomplete; the song may be unmeasurable or your rules may be too restrictive. Relax the filters or choose another song. |
| Missing cover art or lyrics | Check local tags/files and allowed metadata/lyrics providers. Search-by-lyrics only searches cached lyrics. |
| No personal mixes or Replay sections | Songsta may not yet have enough matching tracks, listening history or measured audio. Continue using it normally; media analysis remains optional. |

When [filing an issue](https://github.com/steggi-bernd/Songsta/issues), include the Songsta version, platform/OS, affected music source, output device model if relevant, what you did, what you expected and what happened. Remove passwords, API keys, tokens and sensitive paths or server addresses from screenshots/logs before sharing.

## Keyboard shortcuts

| Action | Keys (desktop) |
| --- | --- |
| Play / pause | Space; media keys |
| Seek ±5 seconds | Left / Right |
| Previous / next song | Shift + Left / Right |
| Volume | Up / Down |
| Mute | M |
| Shuffle / repeat | S / R |
| Queue / lyrics / Now Playing | Q / L / N |
| Search | Ctrl + F or / (Cmd on macOS where supported) |
| Fold library panel | Ctrl + B |
| Back / forward | Mouse navigation buttons |
| Close supported panels/full-screen views | Esc |

Shortcuts are intended for general playback and navigation outside text entry. UI-specific controls may use their own keys.

---

Screenshots show the actual app with an invented demonstration library and public-domain art/NASA photographs. [Image credits](screenshots/CREDITS.md). For contributors, see [architecture](ARCHITECTURE.md) and [contributing](../CONTRIBUTING.md).
