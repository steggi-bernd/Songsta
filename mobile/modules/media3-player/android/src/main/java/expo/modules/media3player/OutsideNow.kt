package expo.modules.media3player

import android.content.Context
import android.graphics.Color
import org.json.JSONArray
import org.json.JSONObject

/**
 * What's on now and what was played last, as the app says it (mobile/src/asks.ts): for the widget, and for the
 * buttons beside play in the notification and the car. Kept, for a widget is drawn also while the app is closed.
 */
object OutsideNow {
  class Song(val title: String, val artist: String, val pictures: List<String>, val color: Int?)
  class Tile(val key: String, val title: String, val pictures: List<String>)

  private const val PLACE = "outside"

  @Volatile var song: Song? = null
    private set
  @Volatile var playing = false
    private set
  /** through this phone's own player, which knows by itself when it pauses; not so on a speaker in the network, or while another device plays */
  @Volatile private var own = true
  /** no music to play yet: the widget opens the app */
  @Volatile var empty = true
    private set
  /** on a speaker in the network */
  @Volatile var onSpeaker = false
    private set
  @Volatile var buttons = OutsideButtons(liked = false, hasSong = false, shuffle = false, repeat = "off", words = emptyMap())
    private set
  @Volatile var tiles: List<Tile> = emptyList()
    private set
  private var read = false

  /** As it was when the app last ran. */
  fun restore(context: Context) {
    if (read) return
    read = true
    val kept = context.getSharedPreferences(PLACE, Context.MODE_PRIVATE)
    runCatching { kept.getString("now", null)?.let(::take) }
    runCatching { kept.getString("tiles", null)?.let(::takeTiles) }
    // Nothing plays through a player that isn't there.
    if (PlaybackTuning.service == null) playing = false
  }

  private fun keep(context: Context, what: String, text: String) =
    context.getSharedPreferences(PLACE, Context.MODE_PRIVATE).edit().putString(what, text).apply()

  fun now(context: Context, text: String) {
    read = true
    take(text)
    keep(context, "now", text)
    PlaybackTuning.service?.applyButtons()
    SongWidget.draw(context)
  }

  fun tiles(context: Context, text: String) {
    takeTiles(text)
    keep(context, "tiles", text)
    SongWidget.draw(context)
  }

  /** The phone's player started or stopped: shown at once, whether or not the app is awake to say so. */
  fun playingHere(context: Context, now: Boolean) {
    restore(context)
    if (!own || playing == now) return
    playing = now
    SongWidget.draw(context)
  }

  private fun take(text: String) {
    val all = JSONObject(text)
    song = all.optJSONObject("song")?.let { Song(it.optString("title"), it.optString("artist"), it.words("pictures"), it.optJSONArray("color")?.let { c -> Color.rgb(c.getInt(0), c.getInt(1), c.getInt(2)) }) }
    playing = all.optBoolean("playing")
    own = all.optBoolean("own", true)
    onSpeaker = all.optBoolean("onSpeaker")
    empty = all.optBoolean("empty")
    val words = all.optJSONObject("words")
    buttons = OutsideButtons(
      liked = all.optBoolean("liked"),
      hasSong = song != null,
      shuffle = all.optBoolean("shuffle"),
      repeat = all.optString("repeat", "off"),
      words = words?.keys()?.asSequence()?.associateWith { words.getString(it) } ?: emptyMap()
    )
    runCatching { OutsidePictures.accent = Color.parseColor(all.getString("accent")) }
  }

  private fun takeTiles(text: String) {
    val all = JSONArray(text)
    tiles = List(all.length()) { i -> all.getJSONObject(i).let { Tile(it.getString("key"), it.getString("title"), it.words("pictures")) } }
  }

  private fun JSONObject.words(name: String): List<String> = optJSONArray(name)?.let { list -> List(list.length()) { list.getString(it) } } ?: emptyList()
}
