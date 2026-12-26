package expo.modules.media3player

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioRendererEventListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.MediaCodecAudioRenderer
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import java.io.IOException
import kotlin.math.min
import kotlin.math.pow

/** What the streams need from the app: where the server answers now, its other addresses, its login headers. */
object PlaybackAuth {
  @Volatile var server: String = ""
  @Volatile var addresses: List<String> = emptyList()
  @Volatile var headers: Map<String, String> = emptyMap()

  /** An address with the server's in it, where the server answers now: what's in the queue keeps the one it was made with. */
  fun where(address: String): String {
    val now = server
    val moved = if (now.isEmpty()) null else addresses.firstOrNull { it != now && address.startsWith(it) }
    return if (moved == null) address else now + address.substring(moved.length)
  }

  /** The login goes only to the server it belongs to. */
  fun headersFor(address: String): Map<String, String> = if (server.isNotEmpty() && address.startsWith(server)) headers else emptyMap()
}

private const val FADE_TICK_MS = 100L
/** The sleep timer lets the music go quiet over its last seconds. */
private const val SLEEP_FADE_MS = 12_000L
private const val AHEAD_TICK_MS = 3000L
/** this much of the song on now has to be here before the next one is fetched */
private const val IN_HAND_MS = 20_000L
/** The widget asked for music: the app has this long to start it. */
private const val GET_READY_MS = 25_000L
private const val GET_READY = "songsta.getReady"

/** What the sound is going through, for a look when something sounds off. */
object AudioInfo {
  @Volatile var decoder: String = ""
  @Volatile var output: String = ""
  /** a 24-bit file decodes to float and keeps its resolution up to the system's mixer */
  @Volatile var keep24Bit: Boolean = false
}

/**
 * Float is a choice, and only for files that have more than 16 bits to keep.
 * Everything else stays on the way every phone's decoders are used to. One phone
 * played a 24-bit song far too fast, maybe because of this; the emulator never did.
 */
@UnstableApi
private class SongRenderers(context: Context) : DefaultRenderersFactory(context) {
  override fun buildAudioRenderers(
    context: Context,
    extensionRendererMode: Int,
    mediaCodecSelector: MediaCodecSelector,
    enableDecoderFallback: Boolean,
    audioSink: AudioSink,
    eventHandler: Handler,
    eventListener: AudioRendererEventListener,
    out: ArrayList<Renderer>
  ) {
    out.add(object : MediaCodecAudioRenderer(context, codecAdapterFactory, mediaCodecSelector, enableDecoderFallback, eventHandler, eventListener, audioSink) {
      override fun getMediaFormat(format: Format, codecMimeType: String, codecMaxInputSize: Int, codecOperatingRate: Float): MediaFormat {
        val media = super.getMediaFormat(format, codecMimeType, codecMaxInputSize, codecOperatingRate)
        if (!AudioInfo.keep24Bit || !Util.isEncodingHighResolutionPcm(format.pcmEncoding)) {
          if (Build.VERSION.SDK_INT >= 29) media.removeKey(MediaFormat.KEY_PCM_ENCODING)
          else media.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
        }
        return media
      }
    })
  }
}

/** For so long the playing song waits for a server that can't be reached. */
private const val PATIENCE_MS = 5 * 60_000L
/** Anything else that goes wrong under way is tried again for so long: there's music in hand meanwhile. */
private const val UNDER_WAY_MS = 30_000L

/**
 * A tunnel, the way out of the Wi-Fi, a server that starts anew: the song waits and goes on by itself. Asked for again
 * every few seconds here, and not by the app, whose timers stand still with the screen off. A song that can't be had
 * for another reason is given up after three more tries, as usual.
 */
private class Patience : DefaultLoadErrorHandlingPolicy() {
  private var task = -1L
  private var since = 0L

  /** Never given up by count: getRetryDelayMsFor says when it's enough. */
  override fun getMinimumLoadableRetryCount(dataType: Int): Int = Int.MAX_VALUE

  override fun getRetryDelayMsFor(loadErrorInfo: LoadErrorHandlingPolicy.LoadErrorInfo): Long {
    val load = loadErrorInfo.loadEventInfo
    val now = SystemClock.elapsedRealtime()
    if (loadErrorInfo.errorCount == 1 || load.loadTaskId != task) {
      task = load.loadTaskId
      since = now
    }
    val underWay = load.dataSpec.position > 0 || loadErrorInfo.mediaLoadData.mediaStartTimeMs > 0
    val goesOn = when {
      outOfReach(loadErrorInfo.exception) -> now - since < PATIENCE_MS
      loadErrorInfo.errorCount <= DEFAULT_MIN_LOADABLE_RETRY_COUNT -> true
      else -> underWay && now - since < UNDER_WAY_MS
    }
    return if (goesOn) super.getRetryDelayMsFor(loadErrorInfo) else C.TIME_UNSET
  }

  /** No way to the server, or a gateway in front of it that says so. */
  private fun outOfReach(error: IOException): Boolean = when (error) {
    is HttpDataSource.InvalidResponseCodeException -> error.responseCode in 502..504 || error.responseCode in 520..530
    is HttpDataSource.InvalidContentTypeException, is HttpDataSource.CleartextNotPermittedException -> false
    is HttpDataSource.HttpDataSourceException -> error.type == HttpDataSource.HttpDataSourceException.TYPE_OPEN
    else -> false
  }
}

const val GAIN_EXTRA = "gainDb"

/** What Settings asks of the sound; the service takes it whenever it runs. */
@UnstableApi
object PlaybackTuning {
  @Volatile var skipSilence = false
  @Volatile var speed = 1f
  @Volatile var fadeSeconds = 0
  @Volatile var seamless = true
  @Volatile var eqOn = false
  @Volatile var eqBands = IntArray(0)
  @Volatile var eqGains = FloatArray(0)
  /** Settings → Even out loud and quiet: a compressor and a limiter after the equalizer */
  @Volatile var evenOut = false
  /** when the sleep timer stops the music (elapsedRealtime); 0: none. Held here, so it ends the music even when the app itself is gone. */
  @Volatile var sleepAt = 0L
  @Volatile var service: PlaybackService? = null
}

/**
 * Plays the queue: one ExoPlayer in a media session, so it keeps going in the
 * background and answers the lock screen, the notification and headset
 * buttons, and a car's screen with the library in it (CarLibrary.kt). Songs in
 * a row play without a gap.
 */
@UnstableApi
class PlaybackService : MediaLibraryService() {
  private var session: MediaLibrarySession? = null
  private var exo: ExoPlayer? = null
  private var equalizer: SoundEqualizer? = null
  private val main = Handler(Looper.getMainLooper())
  /** the song's own level, from its leveling gain; a fade works on top of it */
  private var songVolume = 1f
  /** this song came in by a fade */
  private var fadeIn = false
  /** the album of the song that's playing, to tell if the next one runs straight on */
  private var playingAlbum: String? = null
  /** the song on now, for when it's left (SongCache.kt) */
  private var onNow: MediaItem? = null
  private lateinit var streams: DataSource.Factory
  /** 1, and down to 0 over the sleep timer's last seconds; works on top of the song's level and a fade */
  private var sleepPart = 1f

  /** Quieter over the last seconds of the sleep timer, then paused, with the volume back for the next time. */
  private val sleepTick = object : Runnable {
    override fun run() {
      val player = exo ?: return
      val at = PlaybackTuning.sleepAt
      val left = if (at == 0L) Long.MAX_VALUE else at - SystemClock.elapsedRealtime()
      if (left <= 0L) {
        PlaybackTuning.sleepAt = 0L
        player.pause()
      }
      sleepPart = if (left in 1 until SLEEP_FADE_MS) left.toFloat() / SLEEP_FADE_MS else 1f
      if (PlaybackTuning.fadeSeconds <= 0) player.volume = songVolume * sleepPart
      if (at != 0L && left > 0L) main.postDelayed(this, if (left > SLEEP_FADE_MS) left - SLEEP_FADE_MS else FADE_TICK_MS)
    }
  }

  /** The sleep timer was set, changed or turned off. */
  fun applySleep() {
    main.removeCallbacks(sleepTick)
    main.post(sleepTick)
  }

  /** While a song plays with enough in hand, the next one comes to the phone. */
  private val aheadTick = object : Runnable {
    override fun run() {
      val player = exo ?: return
      if (!player.isPlaying) return
      if (player.hasNextMediaItem() && player.repeatMode != Player.REPEAT_MODE_ONE) {
        val duration = player.duration
        val allHere = duration != C.TIME_UNSET && player.bufferedPosition >= duration - 500
        if (allHere || player.totalBufferedDuration >= IN_HAND_MS) SongCache.fetchAhead(player.getMediaItemAt(player.nextMediaItemIndex), streams)
      }
      main.postDelayed(this, AHEAD_TICK_MS)
    }
  }

  /** Ten times a second: near a song's end the volume goes down, at the next one's start up again. */
  private val fadeTick = object : Runnable {
    override fun run() {
      val player = exo ?: return
      val fade = PlaybackTuning.fadeSeconds * 1000L
      if (fade <= 0L) {
        player.volume = songVolume * sleepPart
        return
      }
      var part = 1f
      if (player.isPlaying) {
        val at = player.currentPosition
        val left = player.duration - at
        if (player.duration != C.TIME_UNSET && left < fade && fadesIntoNext(player)) part = left.toFloat() / fade
        if (fadeIn && at < fade) part = minOf(part, at.toFloat() / fade)
      }
      player.volume = songVolume * part.coerceIn(0f, 1f) * sleepPart
      main.postDelayed(this, FADE_TICK_MS)
    }
  }

  /** Something comes after it, and it isn't the next song of the same album, which should run on. */
  private fun fadesIntoNext(player: Player): Boolean {
    if (!player.hasNextMediaItem() || player.repeatMode == Player.REPEAT_MODE_ONE) return false
    return !runsOn(player.mediaMetadata.albumTitle?.toString(), player.getMediaItemAt(player.nextMediaItemIndex).mediaMetadata.albumTitle?.toString())
  }

  /** The next song of the same album, which plays without a break. */
  private fun runsOn(album: String?, next: String?): Boolean = PlaybackTuning.seamless && !album.isNullOrEmpty() && album == next

  /** What Settings says now. */
  fun applyTuning() {
    val player = exo ?: return
    player.skipSilenceEnabled = PlaybackTuning.skipSilence
    player.setPlaybackSpeed(PlaybackTuning.speed)
    equalizer?.apply(player.audioSessionId)
    main.removeCallbacks(fadeTick)
    if (PlaybackTuning.fadeSeconds > 0) main.post(fadeTick) else player.volume = songVolume * sleepPart
  }

  /** The playing song's level, from the leveling setting. */
  fun setSongVolume(volume: Float) {
    songVolume = volume
    if (PlaybackTuning.fadeSeconds <= 0) exo?.volume = volume * sleepPart
  }

  override fun onCreate() {
    super.onCreate()
    val http = DefaultHttpDataSource.Factory()
      .setAllowCrossProtocolRedirects(true)
      .setConnectTimeoutMs(15_000)
      .setReadTimeoutMs(30_000)
      // A Wi-Fi's or a proxy's own page instead of the song: nothing to play, and nothing to keep.
      .setContentTypePredicate { type -> type?.startsWith("text/html", ignoreCase = true) != true }
      .setTransferListener(Throughput)
    streams = ResolvingDataSource.Factory(DefaultDataSource.Factory(this, http)) { spec ->
      val uri = spec.uri.toString()
      val now = PlaybackAuth.where(uri)
      val headers = PlaybackAuth.headersFor(now)
      val there = if (now == uri) spec else spec.withUri(Uri.parse(now))
      if (headers.isEmpty()) there else there.withAdditionalHeaders(headers)
    }
    // A kept MP3 from the server has no seek table: it seeks by its steady bitrate.
    val extractors = DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true)
    val renderers = SongRenderers(this).setEnableAudioFloatOutput(true)
    val player = ExoPlayer.Builder(this, renderers)
      .setMediaSourceFactory(DefaultMediaSourceFactory(SongCache.around(this, streams), extractors).setLoadErrorHandlingPolicy(Patience()))
      .setAudioAttributes(
        AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
        /* handleAudioFocus = */ true
      )
      .setHandleAudioBecomingNoisy(true)
      .setWakeMode(C.WAKE_MODE_NETWORK)
      .build()
    exo = player
    equalizer = SoundEqualizer()
    PlaybackTuning.service = this
    player.addListener(object : Player.Listener {
      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        applyGain(player, mediaItem)
        val album = mediaItem?.mediaMetadata?.albumTitle?.toString()
        fadeIn = reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO && PlaybackTuning.fadeSeconds > 0 && !runsOn(playingAlbum, album)
        playingAlbum = album
        SongCache.stop()
        onNow?.let { SongCache.finish(it, reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO, streams) }
        onNow = mediaItem
      }

      override fun onEvents(player: Player, events: Player.Events) {
        if (events.containsAny(Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_TIMELINE_CHANGED)) OutsideNow.playingHere(this@PlaybackService, isOn(player))
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        if (playbackState == Player.STATE_BUFFERING) SongCache.stop()
        if (playbackState == Player.STATE_ENDED) player.currentMediaItem?.let { SongCache.finish(it, true, streams) }
      }

      override fun onPlayerError(error: PlaybackException) {
        // A broken copy here must not keep a song from playing for good: what came couldn't be read or decoded, or ends too soon.
        if (error.errorCode in 3000..4999 || error.errorCode == PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE) player.currentMediaItem?.let { SongCache.forget(it) }
      }

      override fun onAudioSessionIdChanged(audioSessionId: Int) {
        equalizer?.apply(audioSessionId)
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        main.removeCallbacks(fadeTick)
        if (isPlaying && PlaybackTuning.fadeSeconds > 0) main.post(fadeTick)
        main.removeCallbacks(aheadTick)
        if (isPlaying) main.postDelayed(aheadTick, AHEAD_TICK_MS)
      }

      override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        // Paused by hand before the timer was up, and played again after: that timer is over, the music isn't.
        if (playWhenReady && PlaybackTuning.sleepAt != 0L && SystemClock.elapsedRealtime() >= PlaybackTuning.sleepAt) {
          PlaybackTuning.sleepAt = 0L
          applySleep()
        }
      }

      override fun onIsLoadingChanged(isLoading: Boolean) {
        if (!isLoading) Throughput.playerWaits()
      }
    })
    player.addAnalyticsListener(object : AnalyticsListener {
      override fun onAudioDecoderInitialized(eventTime: AnalyticsListener.EventTime, decoderName: String, initializedTimestampMs: Long, initializationDurationMs: Long) {
        AudioInfo.decoder = decoderName
      }

      override fun onAudioTrackInitialized(eventTime: AnalyticsListener.EventTime, audioTrackConfig: AudioSink.AudioTrackConfig) {
        val samples = when (audioTrackConfig.encoding) {
          C.ENCODING_PCM_16BIT -> "16-bit"
          C.ENCODING_PCM_24BIT -> "24-bit"
          C.ENCODING_PCM_32BIT -> "32-bit"
          C.ENCODING_PCM_FLOAT -> "float"
          else -> "encoding ${audioTrackConfig.encoding}"
        }
        val channels = Integer.bitCount(audioTrackConfig.channelConfig)
        AudioInfo.output = "${audioTrackConfig.sampleRate} Hz ${samples} ${channels}ch"
      }
    })

    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    OutsideNow.restore(this)
    val builder = MediaLibrarySession.Builder(this, player, CarLibrary(this)).setMediaButtonPreferences(CarLibrary.buttons(OutsideNow.buttons))
    if (open != null) builder.setSessionActivity(open)
    session = builder.build()
    applyTuning()
    applySleep()
    // The app's mark in the status bar and on the media notification, not Media3's own.
    setMediaNotificationProvider(
      DefaultMediaNotificationProvider.Builder(this).build().apply { setSmallIcon(R.drawable.notification_mark) }
    )
  }

  /** Quieter songs stay as they are: a gain only ever lowers the volume, so nothing clips. */
  private fun applyGain(player: Player, item: MediaItem?) {
    val extras = item?.mediaMetadata?.extras
    val gain = if (extras?.containsKey(GAIN_EXTRA) == true) extras.getDouble(GAIN_EXTRA) else 0.0
    songVolume = min(1.0, 10.0.pow(gain / 20.0)).toFloat()
    if (PlaybackTuning.fadeSeconds <= 0) player.volume = songVolume * sleepPart
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

  /** Asked to play, with something to play. */
  private fun isOn(player: Player): Boolean = player.playWhenReady && player.mediaItemCount > 0 && player.playbackState != Player.STATE_ENDED

  /** The heart, shuffle and repeat beside play, as they stand now. */
  fun applyButtons() {
    session?.setMediaButtonPreferences(CarLibrary.buttons(OutsideNow.buttons))
  }

  /** The widget's play and pause; false with nothing in the player: then the app brings the music. */
  fun toggleHere(): Boolean {
    val player = exo ?: return false
    if (player.mediaItemCount == 0) return false
    if (isOn(player)) {
      player.pause()
      return true
    }
    if (player.playbackState == Player.STATE_IDLE) player.prepare()
    if (player.playbackState == Player.STATE_ENDED) player.seekToDefaultPosition(0)
    player.play()
    return true
  }

  /** Called to the foreground from the widget while the app is still starting: a notification at once, as Android wants it. */
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == GET_READY) {
      val channel = DefaultMediaNotificationProvider.DEFAULT_CHANNEL_ID
      val note = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        // The player's own channel: its notification takes this one's place.
        val manager = getSystemService(NotificationManager::class.java)
        if (manager.getNotificationChannel(channel) == null) {
          manager.createNotificationChannel(NotificationChannel(channel, getString(DefaultMediaNotificationProvider.DEFAULT_CHANNEL_NAME_RESOURCE_ID), NotificationManager.IMPORTANCE_LOW))
        }
        Notification.Builder(this, channel)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(this)
      }
      note.setSmallIcon(R.drawable.notification_mark).setContentTitle("Songsta")
      val id = DefaultMediaNotificationProvider.DEFAULT_NOTIFICATION_ID
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(id, note.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
      else startForeground(id, note.build())
      main.removeCallbacks(nothingCame)
      main.postDelayed(nothingCame, GET_READY_MS)
    }
    return super.onStartCommand(intent, flags, startId)
  }

  /** The app didn't start any music: the notification goes, and the service with it when nothing waits in it. */
  private val nothingCame = Runnable {
    val player = exo ?: return@Runnable
    if (isOn(player)) return@Runnable
    stopForeground(if (player.mediaItemCount > 0) STOP_FOREGROUND_DETACH else STOP_FOREGROUND_REMOVE)
    if (player.mediaItemCount == 0) stopSelf()
  }

  /** Swiped away from the recent apps: stops unless it is still playing. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    val player = session?.player
    if (player == null || !player.playWhenReady || player.mediaItemCount == 0 || player.playbackState == Player.STATE_ENDED) {
      stopSelf()
    }
  }

  override fun onDestroy() {
    main.removeCallbacks(fadeTick)
    main.removeCallbacks(aheadTick)
    main.removeCallbacks(sleepTick)
    main.removeCallbacks(nothingCame)
    SongCache.stop()
    equalizer?.release()
    equalizer = null
    if (PlaybackTuning.service === this) PlaybackTuning.service = null
    exo = null
    session?.run {
      player.release()
      release()
    }
    session = null
    OutsideNow.playingHere(this, false)
    super.onDestroy()
  }

  companion object {
    /** Into the foreground, from a tap on the widget: later Android wouldn't let it. */
    fun getReady(context: Context) {
      runCatching {
        val start = Intent(context, PlaybackService::class.java).setAction(GET_READY)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(start) else context.startService(start)
      }
    }
  }
}
