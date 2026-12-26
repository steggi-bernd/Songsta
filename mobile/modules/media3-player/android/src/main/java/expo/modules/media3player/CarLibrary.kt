package expo.modules.media3player

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Process
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaConstants
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSession.MediaItemsWithStartPosition
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import org.json.JSONArray
import org.json.JSONObject

/** The ones whose name says who they are, besides what came with the phone: a car's screen, a watch, the assistant. */
private val CAR_SCREENS = setOf(
  "com.google.android.projection.gearhead",
  "com.google.android.googlequicksearchbox",
  "com.google.android.carassistant",
  "com.google.android.wearable.app",
  "com.google.android.autosimulator",
  "com.google.android.mediasimulator"
)

/** What the notification, the lock screen and a car offer beside play and skip; the app does it (mobile/src/asks.ts). */
data class OutsideButtons(val liked: Boolean, val hasSong: Boolean, val shuffle: Boolean, val repeat: String, val words: Map<String, String>)

/**
 * The library as a car's screen reads it (Android Auto), and what's asked of the player from there. What stands
 * in it and what a tap means is the app's to say (mobile/src/carList.ts): it plays by its own queue, so a song
 * from the car counts, goes on and shows on the other devices like any other.
 */
@UnstableApi
class CarLibrary(private val service: PlaybackService) : MediaLibrarySession.Callback {
  /** what the last searches found, by what was asked: a car asks for the finds after it heard how many there are */
  private val found = object : LinkedHashMap<String, List<MediaItem>>() {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, List<MediaItem>>?) = size > 4
  }

  /** The library's names are the person's: for this app, what came with the phone, and a car's screen. */
  private fun mayLookIn(session: MediaSession, who: MediaSession.ControllerInfo): Boolean {
    if (who.uid == Process.myUid() || who.isTrusted || who.packageName in CAR_SCREENS) return true
    if (session.isAutoCompanionController(who) || session.isAutomotiveController(who)) return true
    val packages = service.packageManager
    return runCatching {
      packages.getApplicationInfo(who.packageName, 0).flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0 ||
        packages.checkSignatures(service.packageName, who.packageName) == PackageManager.SIGNATURE_MATCH
    }.getOrDefault(false)
  }

  override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult {
    val result = MediaSession.ConnectionResult.AcceptedResultBuilder(session, controller)
    // Media3 would let any app read a library; here one it doesn't know only sees what's playing.
    if (!mayLookIn(session, controller)) return result.setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_UNTRUSTED_SESSION_COMMANDS).build()
    val commands = MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.buildUpon()
    for (button in BUTTONS) commands.add(SessionCommand(button, Bundle.EMPTY))
    return result.setAvailableSessionCommands(commands.build()).setAvailablePlayerCommands(MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS).build()
  }

  /* ----------------------------------------------------------------- the lists */

  override fun onGetLibraryRoot(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> {
    val looks = Bundle().apply {
      putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM)
      putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM)
    }
    val root = MediaItem.Builder()
      .setMediaId("root")
      .setMediaMetadata(MediaMetadata.Builder().setTitle("Songsta").setIsBrowsable(true).setIsPlayable(false).setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED).build())
      .build()
    return Futures.immediateFuture(LibraryResult.ofItem(root, LibraryParams.Builder().setExtras(looks).build()))
  }

  override fun onGetChildren(
    session: MediaLibrarySession,
    browser: MediaSession.ControllerInfo,
    parentId: String,
    page: Int,
    pageSize: Int,
    params: LibraryParams?
  ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
    then(AppAsks.ask(service, "list", parentId)) { text ->
      if (text == null) LibraryResult.ofError(SessionError.ERROR_UNKNOWN) else LibraryResult.ofItemList(pageOf(itemsOf(text), page, pageSize), params)
    }

  override fun onGetItem(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, mediaId: String): ListenableFuture<LibraryResult<MediaItem>> =
    then(AppAsks.ask(service, "row", mediaId)) { text ->
      val item = text?.let { itemsOf(it).firstOrNull() }
      if (item == null) LibraryResult.ofError(SessionError.ERROR_BAD_VALUE) else LibraryResult.ofItem(item, null)
    }

  override fun onSearch(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String, params: LibraryParams?): ListenableFuture<LibraryResult<Void>> {
    then(AppAsks.ask(service, "find", query)) { text ->
      val items = text?.let(::itemsOf) ?: emptyList()
      found[query] = items
      session.notifySearchResultChanged(browser, query, items.size, params)
    }
    return Futures.immediateFuture(LibraryResult.ofVoid())
  }

  override fun onGetSearchResult(
    session: MediaLibrarySession,
    browser: MediaSession.ControllerInfo,
    query: String,
    page: Int,
    pageSize: Int,
    params: LibraryParams?
  ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
    found[query]?.let { return Futures.immediateFuture(LibraryResult.ofItemList(pageOf(it, page, pageSize), params)) }
    return then(AppAsks.ask(service, "find", query)) { text -> LibraryResult.ofItemList(pageOf(text?.let(::itemsOf) ?: emptyList(), page, pageSize), params) }
  }

  private fun pageOf(items: List<MediaItem>, page: Int, pageSize: Int): List<MediaItem> {
    val from = page.toLong() * pageSize
    return if (from >= items.size) emptyList() else items.subList(from.toInt(), minOf(items.size.toLong(), from + pageSize).toInt())
  }

  private fun itemsOf(text: String): List<MediaItem> = runCatching {
    val rows = JSONArray(text)
    List(rows.length()) { item(rows.getJSONObject(it)) }
  }.getOrDefault(emptyList())

  private fun item(row: JSONObject): MediaItem {
    val looks = Bundle()
    row.optString("group").takeIf { it.isNotEmpty() }?.let { looks.putString(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_GROUP_TITLE, it) }
    // Home's tiles play at a tap, and are drawn as tiles all the same.
    if (row.optBoolean("tile")) looks.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM)
    val icon = row.optString("icon")
    if (icon == "shuffle") looks.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_SINGLE_ITEM, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM)
    val pictures = row.optJSONArray("pictures")?.let { list -> List(list.length()) { list.getString(it) } } ?: emptyList()
    val title = row.getString("title")
    val meta = MediaMetadata.Builder()
      .setTitle(title)
      .setDisplayTitle(title)
      .setSubtitle(row.optString("line"))
      .setIsPlayable(row.optBoolean("plays"))
      .setIsBrowsable(row.optBoolean("opens"))
      .setMediaType(
        when (row.optString("kind")) {
          "album" -> MediaMetadata.MEDIA_TYPE_ALBUM
          "artist" -> MediaMetadata.MEDIA_TYPE_ARTIST
          "playlist" -> MediaMetadata.MEDIA_TYPE_PLAYLIST
          "song" -> MediaMetadata.MEDIA_TYPE_MUSIC
          else -> MediaMetadata.MEDIA_TYPE_FOLDER_MIXED
        }
      )
      .setExtras(looks)
    if (icon.isNotEmpty()) meta.setArtworkUri(iconAddress(service, "car_$icon"))
    else if (pictures.isNotEmpty()) meta.setArtworkUri(OutsidePictures.uri(service, pictures))
    return MediaItem.Builder().setMediaId(row.getString("id")).setMediaMetadata(meta.build()).build()
  }

  /* ----------------------------------------------------------------- playing */

  /** The app's own items carry their address in the request metadata; the player needs it as the URI. */
  override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: List<MediaItem>): ListenableFuture<List<MediaItem>> =
    Futures.immediateFuture(mediaItems.filter { it.requestMetadata.mediaUri != null }.map { it.buildUpon().setUri(it.requestMetadata.mediaUri).build() })

  /** A row tapped in the car, or something said to it: the app starts it, and has put its queue in the player by the time it answers. */
  override fun onSetMediaItems(
    mediaSession: MediaSession,
    controller: MediaSession.ControllerInfo,
    mediaItems: List<MediaItem>,
    startIndex: Int,
    startPositionMs: Long
  ): ListenableFuture<MediaItemsWithStartPosition> {
    val first = mediaItems.firstOrNull()
    if (first == null || first.requestMetadata.mediaUri != null) return super.onSetMediaItems(mediaSession, controller, mediaItems, startIndex, startPositionMs)
    val said = first.requestMetadata.searchQuery ?: return leftToTheApp(AppAsks.ask(service, "play", first.mediaId))
    val answer = AppAsks.ask(service, "say", said)
    then(answer) { text ->
      // Nothing of that name: the car says so.
      val problem = runCatching { JSONObject(text ?: "").getString("problem") }.getOrNull()
      if (problem != null) runCatching { mediaSession.sendError(controller, SessionError(SessionError.ERROR_BAD_VALUE, problem)) }
    }
    return leftToTheApp(answer)
  }

  /** Play with nothing in the player: the app has just been started, or it shows another device's music. */
  override fun onPlaybackResumption(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, isForPlayback: Boolean): ListenableFuture<MediaItemsWithStartPosition> {
    // The app's own play, with nothing to play.
    if (!isForPlayback || controller.uid == Process.myUid() && !mediaSession.isMediaNotificationController(controller)) return Futures.immediateFailedFuture(UnsupportedOperationException("Nothing to go on with"))
    return leftToTheApp(AppAsks.ask(service, "resume", ""))
  }

  /** What the session makes of a request that fails: it leaves the player as the app has it by then. */
  private fun leftToTheApp(answer: ListenableFuture<String?>): ListenableFuture<MediaItemsWithStartPosition> =
    Futures.transformAsync(answer, { Futures.immediateFailedFuture(UnsupportedOperationException("The app plays it")) }, MoreExecutors.directExecutor())

  /* ----------------------------------------------------------------- the buttons */

  override fun onCustomCommand(session: MediaSession, controller: MediaSession.ControllerInfo, customCommand: SessionCommand, args: Bundle): ListenableFuture<SessionResult> {
    if (customCommand.customAction !in BUTTONS) return Futures.immediateFuture(SessionResult(SessionError.ERROR_NOT_SUPPORTED))
    AppAsks.ask(service, "button", customCommand.customAction.substringAfter('.'))
    return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
  }

  private fun <T> then(answer: ListenableFuture<String?>, with: (String?) -> T): ListenableFuture<T> =
    Futures.transform(answer, { with(it) }, MoreExecutors.directExecutor())

  companion object {
    private const val LIKE = "songsta.like"
    private const val SHUFFLE = "songsta.shuffle"
    private const val REPEAT = "songsta.repeat"
    private val BUTTONS = listOf(LIKE, SHUFFLE, REPEAT)

    private fun iconAddress(context: Context, name: String): Uri = Uri.parse("android.resource://${context.packageName}/drawable/$name")

    /** As they stand now. */
    fun buttons(now: OutsideButtons): List<CommandButton> {
      if (!now.hasSong) return emptyList()
      fun button(icon: Int, command: String, word: String) = CommandButton.Builder(icon)
        .setSessionCommand(SessionCommand(command, Bundle.EMPTY))
        .setDisplayName(now.words[word] ?: word)
        .setSlots(CommandButton.SLOT_OVERFLOW)
        .build()
      return listOf(
        button(if (now.liked) CommandButton.ICON_HEART_FILLED else CommandButton.ICON_HEART_UNFILLED, LIKE, if (now.liked) "unlike" else "like"),
        button(if (now.shuffle) CommandButton.ICON_SHUFFLE_ON else CommandButton.ICON_SHUFFLE_OFF, SHUFFLE, "shuffle"),
        button(
          when (now.repeat) {
            "all" -> CommandButton.ICON_REPEAT_ALL
            "one" -> CommandButton.ICON_REPEAT_ONE
            else -> CommandButton.ICON_REPEAT_OFF
          },
          REPEAT,
          "repeat"
        )
      )
    }
  }
}
