package expo.modules.media3player

import android.content.Context
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.cache.Cache
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheEvictor
import androidx.media3.datasource.cache.CacheSpan
import androidx.media3.datasource.cache.ContentMetadataMutations
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.hls.offline.HlsDownloader
import androidx.media3.exoplayer.offline.Downloader
import androidx.media3.exoplayer.offline.ProgressiveDownloader
import java.io.File
import java.util.concurrent.Executors

/**
 * Songs from the server, kept on the phone as they were heard: the next time
 * they play from here, also without the server. The song that comes next is
 * fetched while the one before plays. When the space is used up, the song
 * heard longest ago goes, always whole. Downloads (SongDownloads.kt) are
 * something else: they stay until they're removed.
 */
@UnstableApi
object SongCache {
  /** The phone keeps this much free, whatever the setting says. */
  private const val DISK_RESERVE = 512L shl 20
  /** With less than this to use, a few songs would push each other out: then nothing new is kept. */
  private const val LEAST_ROOM = 64L shl 20
  private const val WHOLE = "songsta_whole"
  private const val TRY_AGAIN_MS = 60_000L
  /** What's different each time without changing what comes; the login travels in the headers. */
  private val PASSING = setOf("deviceid", "playsessionid", "api_key", "apikey")

  /** bytes; 0: nothing is kept, below: the app hasn't said yet */
  @Volatile private var limit = -1L
  @Volatile private var aheadOnMobile = false
  @Volatile var onChange: (() -> Unit)? = null

  private lateinit var app: Context
  private lateinit var folder: File
  private var cache: SimpleCache? = null
  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor { Thread(it, "songs-kept").apply { isDaemon = true; priority = Thread.MIN_PRIORITY } }

  @Synchronized
  fun open(context: Context): SimpleCache = cache ?: run {
    app = context.applicationContext
    folder = File(app.noBackupFilesDir, "songs")
    val opened = SimpleCache(folder, Evictor, StandaloneDatabaseProvider(app))
    cache = opened
    worker.execute { runCatching { dropHalfConverted(opened) } }
    opened
  }

  // --- What belongs together -------------------------------------------------

  /**
   * "item|variant|mark|rest" for a song of the server, the same from either of
   * its addresses; null for everything else, which never goes through here.
   * One song streamed small is a playlist and many pieces: they share the
   * first three parts.
   */
  fun keyOf(uri: Uri): String? {
    val text = uri.toString()
    if (PlaybackAuth.server.isEmpty()) return null
    if (!text.startsWith(PlaybackAuth.server) && PlaybackAuth.addresses.none { it.isNotEmpty() && text.startsWith(it) }) return null
    val parts = uri.pathSegments
    val at = parts.indexOfFirst { it.equals("Audio", ignoreCase = true) }
    if (at < 0 || parts.size < at + 3) return null
    val rest = parts.drop(at + 2)
    val query = uri.queryParameterNames.associateBy { it.lowercase() }
    fun value(name: String): String = query[name]?.let { uri.getQueryParameter(it) } ?: ""
    val name = rest.first()
    val small = name.endsWith(".m3u8") || name.startsWith("hls")
    val variant = when {
      small -> "hls${(value("audiobitrate").toLongOrNull() ?: 0L) / 1000}"
      value("static") == "true" -> "file"
      else -> name.substringAfterLast('.', "song")
    }
    val tail = if (!small) "" else rest.joinToString("/") + "?" +
      query.filterKeys { it !in PASSING }.entries.sortedBy { it.key }.joinToString("&") { "${it.key}=${uri.getQueryParameter(it.value)}" }
    return listOf(parts[at + 1], variant, value("tag"), tail).joinToString("|")
  }

  private fun groupOf(key: String): String {
    var bars = 0
    for (i in key.indices) if (key[i] == '|' && ++bars == 3) return key.substring(0, i)
    return key
  }

  // --- Room ------------------------------------------------------------------

  /** What the songs may take all in all: the setting, or less on a phone that's nearly full. */
  private fun room(used: Long): Long = minOf(limit, used + folder.usableSpace - DISK_RESERVE)

  private object Evictor : CacheEvictor {
    private class Song(var bytes: Long = 0, var heard: Long = 0, val keys: HashMap<String, Int> = HashMap())

    private val songs = HashMap<String, Song>()

    override fun requiresCacheSpanTouches() = true
    override fun onCacheInitialized() = Unit

    override fun onStartFile(cache: Cache, key: String, position: Long, length: Long) {
      // One made while it's sent doesn't say how long it is: what came of it so far still counts.
      makeRoom(cache, if (length == C.LENGTH_UNSET.toLong()) 0 else length, groupOf(key))
    }

    override fun onSpanAdded(cache: Cache, span: CacheSpan) {
      val group = groupOf(span.key)
      val song = songs.getOrPut(group) { Song() }
      song.bytes += span.length
      song.heard = maxOf(song.heard, span.lastTouchTimestamp)
      song.keys[span.key] = (song.keys[span.key] ?: 0) + 1
    }

    override fun onSpanRemoved(cache: Cache, span: CacheSpan) {
      val group = groupOf(span.key)
      val song = songs[group] ?: return
      song.bytes -= span.length
      val left = (song.keys[span.key] ?: 1) - 1
      if (left > 0) song.keys[span.key] = left else song.keys.remove(span.key)
      if (song.keys.isEmpty()) songs.remove(group)
    }

    override fun onSpanTouched(cache: Cache, oldSpan: CacheSpan, newSpan: CacheSpan) {
      songs[groupOf(newSpan.key)]?.let { it.heard = maxOf(it.heard, newSpan.lastTouchTimestamp) }
    }

    /** Holds the cache's lock, as every call from it does. */
    fun makeRoom(cache: Cache, needed: Long, keep: String?) {
      if (limit < 0) return
      while (songs.isNotEmpty()) {
        val used = cache.cacheSpace
        if (used + needed <= room(used)) return
        val oldest = songs.entries.filter { it.key != keep }.minByOrNull { it.value.heard }?.key ?: return
        drop(cache, oldest)
      }
    }

    fun drop(cache: Cache, group: String) {
      songs[group]?.keys?.keys?.toList()?.forEach { cache.removeResource(it) }
      songs.remove(group)
      told()
    }

    fun groups(): List<String> = songs.keys.toList()
    fun bytesOf(group: String): Long = songs[group]?.bytes ?: 0L
  }

  private val tell = Runnable { onChange?.invoke() }

  private fun told() {
    main.removeCallbacks(tell)
    main.postDelayed(tell, 600)
  }

  /** A song the server made while it was sent can't be gone on with another day: the rest wouldn't fit the start. */
  private fun dropHalfConverted(cache: SimpleCache) = synchronized(cache) {
    val whole = cache.keys.filter { isWhole(cache, it) }.map(::groupOf).toSet()
    for (group in Evictor.groups()) {
      val variant = group.split('|').getOrElse(1) { "" }
      if (variant != "file" && !variant.startsWith("hls") && group !in whole) Evictor.drop(cache, group)
    }
  }

  private fun isWhole(cache: Cache, key: String): Boolean = cache.getContentMetadata(key).get(WHOLE, 0L) == 1L

  // --- What the player reads through -----------------------------------------

  /** Not while the setting is off or not known yet, and not on a phone that's nearly full. */
  private fun writes(): Boolean = limit > 0 && room(cache?.cacheSpace ?: 0L) >= LEAST_ROOM

  private fun through(context: Context, streams: DataSource.Factory?): CacheDataSource.Factory {
    val factory = CacheDataSource.Factory()
      .setCache(open(context))
      .setCacheKeyFactory { spec -> keyOf(spec.uri) ?: spec.uri.toString() }
      .setUpstreamDataSourceFactory(streams)
      .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
    if (streams == null || !writes()) factory.setCacheWriteDataSinkFactory(null)
    return factory
  }

  /** Songs of the server by way of the kept ones, everything else straight. */
  fun around(context: Context, streams: DataSource.Factory): DataSource.Factory {
    open(context)
    return DataSource.Factory { Chooser(streams.createDataSource(), through(context, streams).createDataSource()) }
  }

  private class Chooser(private val plain: DataSource, private val kept: DataSource) : DataSource {
    private var open: DataSource? = null

    override fun addTransferListener(transferListener: TransferListener) {
      plain.addTransferListener(transferListener)
      kept.addTransferListener(transferListener)
    }

    override fun open(dataSpec: DataSpec): Long {
      val source = if (keyOf(dataSpec.uri) != null) kept else plain
      open = source
      return source.open(dataSpec)
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int = (open ?: plain).read(buffer, offset, length)
    override fun getUri(): Uri? = open?.uri
    override fun getResponseHeaders(): Map<String, List<String>> = open?.responseHeaders ?: emptyMap()
    override fun close() {
      val source = open
      open = null
      source?.close()
    }
  }

  // --- Fetching ahead, and filling in ----------------------------------------

  private class Job(val key: String) {
    @Volatile var stopped = false
    @Volatile var loader: Downloader? = null
  }

  @Volatile private var job: Job? = null
  /** the last one that came through or failed, and when: it isn't asked for every few seconds */
  @Volatile private var settled: Pair<String, Long>? = null

  private fun metered(): Boolean = app.getSystemService(ConnectivityManager::class.java).isActiveNetworkMetered

  /** The song that comes next, whole, as long as the network allows it. */
  fun fetchAhead(item: MediaItem, streams: DataSource.Factory) {
    val key = item.localConfiguration?.uri?.let(::keyOf) ?: return
    if (job?.key == key || !writes()) return
    settled?.let { (last, at) -> if (last == key && android.os.SystemClock.elapsedRealtime() - at < TRY_AGAIN_MS) return }
    if (metered() && !aheadOnMobile) return
    run(item, key, streams)
  }

  /**
   * A song that was left: when it was heard to its end, what a jump left out is
   * fetched too. Otherwise, or on mobile data, it's only looked whether all of it is here.
   */
  fun finish(item: MediaItem, heard: Boolean, streams: DataSource.Factory) {
    val key = item.localConfiguration?.uri?.let(::keyOf) ?: return
    if (limit <= 0) return
    run(item, key, if (heard && writes() && (!metered() || aheadOnMobile)) streams else null)
  }

  private fun run(item: MediaItem, key: String, streams: DataSource.Factory?) {
    val mine = Job(key)
    job = mine
    worker.execute {
      val cache = open(app)
      if (mine.stopped || isWhole(cache, key)) {
        if (!mine.stopped) settled = key to android.os.SystemClock.elapsedRealtime()
        if (job === mine) job = null
        return@execute
      }
      try {
        val source = through(app, streams)
        val loader = if (key.split('|')[1].startsWith("hls")) HlsDownloader.Factory(source).create(item) else ProgressiveDownloader(item, source)
        mine.loader = loader
        if (mine.stopped) return@execute
        loader.download(null)
        cache.applyContentMetadataMutations(key, ContentMetadataMutations().set(WHOLE, 1L))
        told()
      } catch (stopped: InterruptedException) {
        Thread.interrupted()
      } catch (failed: Exception) {
        // Not all there, or the line broke: what came stays, and the rest comes with the next hearing.
      } finally {
        mine.loader = null
        if (!mine.stopped) settled = key to android.os.SystemClock.elapsedRealtime()
        if (job === mine) job = null
      }
    }
  }

  /** The player needs the line for itself, or another song is on. */
  fun stop() {
    val mine = job ?: return
    job = null
    mine.stopped = true
    mine.loader?.cancel()
  }

  // --- For the app -----------------------------------------------------------

  fun set(context: Context, bytes: Long, mobile: Boolean) {
    limit = bytes
    aheadOnMobile = mobile
    val cache = open(context)
    if (bytes == 0L) stop()
    synchronized(cache) { Evictor.makeRoom(cache, 0, null) }
  }

  /** The songs that are here whole. */
  fun songs(context: Context): Map<String, Any> {
    val cache = open(context)
    return synchronized(cache) {
      val whole = cache.keys.filter { isWhole(cache, it) }.map { key ->
        val group = groupOf(key)
        val (item, variant, mark) = group.split('|')
        mapOf("item" to item, "kbps" to (variant.removePrefix("hls").toIntOrNull() ?: 0), "mark" to mark, "bytes" to Evictor.bytesOf(group).toDouble())
      }
      mapOf("songs" to whole, "bytes" to cache.cacheSpace.toDouble())
    }
  }

  fun clear(context: Context) {
    stop()
    settled = null
    val cache = open(context)
    synchronized(cache) { Evictor.groups().forEach { Evictor.drop(cache, it) } }
  }

  /** What was kept of this song can't be played: it comes anew from the server. */
  fun forget(item: MediaItem) {
    val key = item.localConfiguration?.uri?.let(::keyOf) ?: return
    worker.execute {
      val cache = open(app)
      settled = null
      synchronized(cache) { Evictor.drop(cache, groupOf(key)) }
    }
  }
}
