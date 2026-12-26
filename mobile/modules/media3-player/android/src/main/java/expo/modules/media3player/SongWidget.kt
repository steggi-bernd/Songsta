package expo.modules.media3player

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.google.common.util.concurrent.MoreExecutors
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The widget on the home screen: what's on now with its buttons, and from three rows up what was played last, a
 * tap away. As small as a cover with play on it, as wide as the screen. It takes the cover's colour, as the bar
 * in the app does. What a button does is the app's to do (mobile/src/asks.ts); only play and pause go straight to
 * the player when it's there, so they answer at once.
 */
class SongWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    OutsideNow.restore(context)
    draw(context)
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle?) {
    OutsideNow.restore(context)
    draw(context)
  }

  override fun onReceive(context: Context, intent: Intent) {
    val what = intent.action ?: return
    if (!what.startsWith(ASKED)) {
      super.onReceive(context, intent)
      return
    }
    OutsideNow.restore(context)
    val button = what.removePrefix(ASKED)
    if (button == "toggle" && PlaybackTuning.service?.toggleHere() == true) return
    // Music may start: from a tap on the widget Android lets the player go to the foreground, but only within seconds.
    if ((button == "tile" || button == "toggle" && !OutsideNow.playing) && !OutsideNow.onSpeaker) PlaybackService.getReady(context)
    val answer = if (button == "tile") AppAsks.ask(context, "tile", intent.getStringExtra("key") ?: return) else AppAsks.ask(context, "button", button)
    // The app may have to start first: Android lets it, as long as this isn't through.
    val stays = goAsync()
    val through = AtomicBoolean()
    val end = Runnable { if (through.compareAndSet(false, true)) stays.finish() }
    answer.addListener(end, MoreExecutors.directExecutor())
    Handler(Looper.getMainLooper()).postDelayed(end, STAYS_MS)
  }

  /** One of its shapes, from the size it needs. */
  private enum class Shape(val width: Float, val height: Float) {
    COVER_AND_PLAY(110f, 40f),
    ROW_SHORT(180f, 40f),
    ROW(250f, 40f),
    SQUARE(110f, 100f),
    SQUARE_WIDE(180f, 100f),
    SQUARE_BIG(180f, 200f),
    LARGE(250f, 100f),
    LARGE_TALL(330f, 148f),
    TILES(290f, 198f)
  }

  companion object {
    private const val ASKED = "songsta.widget."
    /** Android waits ten seconds for a tap to be through. */
    private const val STAYS_MS = 8000L
    /** The card's colour is no brighter than this, so white reads well on it. */
    private const val BRIGHTEST = 0.2f
    private val QUIET = Color.rgb(28, 28, 30)

    private val drawer = Executors.newSingleThreadExecutor()
    private val due = AtomicBoolean()
    /** pictures as they stand in the widget: cut, with round corners */
    private val ready = object : LruCache<String, Bitmap>(8 * 1024 * 1024) {
      override fun sizeOf(key: String, value: Bitmap) = value.byteCount
    }

    /** All of them, as things stand; not from the main thread, for a cover may have to come from the server. */
    fun draw(context: Context) {
      val app = context.applicationContext
      // One is waiting to be drawn: that one shows the latest.
      if (!due.compareAndSet(false, true)) return
      drawer.execute {
        due.set(false)
        runCatching {
          val manager = AppWidgetManager.getInstance(app) ?: return@runCatching
          for (id in manager.getAppWidgetIds(ComponentName(app, SongWidget::class.java))) manager.updateAppWidget(id, views(app, manager, id))
        }
      }
    }

    private fun views(context: Context, manager: AppWidgetManager, id: Int): RemoteViews {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return RemoteViews(Shape.values().associate { SizeF(it.width, it.height) to view(context, it, null) })
      // Before Android 12 the size is asked for, and it's drawn again when that changes.
      val options = manager.getAppWidgetOptions(id)
      val upright = context.resources.configuration.orientation != Configuration.ORIENTATION_LANDSCAPE
      val width = options.getInt(if (upright) AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 250).toFloat()
      val height = options.getInt(if (upright) AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110).toFloat()
      val shape = Shape.values().filter { it.width <= width + 1 && it.height <= height + 1 }.maxByOrNull { it.width * it.height } ?: Shape.COVER_AND_PLAY
      return view(context, shape, SizeF(width, height))
    }

    private fun view(context: Context, shape: Shape, size: SizeF?): RemoteViews {
      val layout = when (shape) {
        Shape.COVER_AND_PLAY, Shape.ROW_SHORT, Shape.ROW -> R.layout.song_widget_wide
        Shape.SQUARE, Shape.SQUARE_WIDE, Shape.SQUARE_BIG -> R.layout.song_widget_small
        Shape.LARGE, Shape.LARGE_TALL -> R.layout.song_widget_large
        Shape.TILES -> R.layout.song_widget_tiles
      }
      val views = RemoteViews(context.packageName, layout)
      val song = OutsideNow.song
      val cover = song?.pictures?.takeIf { it.isNotEmpty() }
      val square = layout == R.layout.song_widget_small
      views.setInt(R.id.widget_card, "setColorFilter", if (song == null) QUIET else song.color?.let(::dim) ?: cover?.let { colorOf(context, it) } ?: QUIET)
      if (square) {
        // Up to its edges: from Android 12 the launcher rounds them, before it they're cut here.
        val whole = cover?.let { picture(context, it, 0f, size, 480) }
        views.setViewVisibility(R.id.widget_cover, if (whole != null) View.VISIBLE else View.GONE)
        views.setViewVisibility(R.id.widget_logo, if (whole != null) View.GONE else View.VISIBLE)
        if (whole != null) views.setImageViewBitmap(R.id.widget_cover, whole)
      } else {
        // With the height for it, a larger cover; before Android 12 it can't be told to grow.
        val tall = shape == Shape.LARGE_TALL && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
        if (tall) {
          views.setViewLayoutWidth(R.id.widget_cover, 120f, TypedValue.COMPLEX_UNIT_DIP)
          views.setViewLayoutHeight(R.id.widget_cover, 120f, TypedValue.COMPLEX_UNIT_DIP)
        }
        val rounded = cover?.let { picture(context, it, if (layout == R.layout.song_widget_wide) 0.14f else 0.1f, null, if (tall) 320 else 264) }
        if (rounded != null) views.setImageViewBitmap(R.id.widget_cover, rounded) else views.setImageViewResource(R.id.widget_cover, R.drawable.widget_no_cover)
      }
      views.setTextViewText(R.id.widget_title, song?.title ?: "Songsta")
      views.setTextViewText(R.id.widget_artist, song?.artist ?: context.getString(R.string.widget_empty))
      views.setImageViewResource(R.id.widget_play_sign, if (OutsideNow.playing) R.drawable.widget_pause else R.drawable.widget_play)
      views.setInt(R.id.widget_play_sign, "setColorFilter", Color.rgb(16, 16, 18))
      views.setOnClickPendingIntent(R.id.widget_play, if (OutsideNow.empty) open(context) else asked(context, "toggle"))
      if (layout == R.layout.song_widget_wide) {
        val names = shape != Shape.COVER_AND_PLAY
        views.setViewVisibility(R.id.widget_names, if (names) View.VISIBLE else View.GONE)
        for (skip in intArrayOf(R.id.widget_previous, R.id.widget_next)) views.setViewVisibility(skip, if (shape == Shape.ROW) View.VISIBLE else View.GONE)
      }
      if (!square) {
        views.setOnClickPendingIntent(R.id.widget_previous, asked(context, "previous"))
        views.setOnClickPendingIntent(R.id.widget_next, asked(context, "next"))
      }
      if (layout == R.layout.song_widget_large || layout == R.layout.song_widget_tiles) {
        val liked = OutsideNow.buttons.liked
        views.setImageViewResource(R.id.widget_heart, if (liked) R.drawable.widget_heart_on else R.drawable.widget_heart)
        views.setInt(R.id.widget_heart, "setColorFilter", if (liked) OutsidePictures.accent else Color.WHITE)
        views.setViewVisibility(R.id.widget_heart, if (song != null) View.VISIBLE else View.INVISIBLE)
        views.setOnClickPendingIntent(R.id.widget_heart, asked(context, "like"))
        OutsideNow.buttons.words[if (liked) "unlike" else "like"]?.let { views.setContentDescription(R.id.widget_heart, it) }
      }
      if (layout == R.layout.song_widget_tiles) TILES.forEachIndexed { i, (picture, name) ->
        val tile = OutsideNow.tiles.getOrNull(i)
        for (part in intArrayOf(picture, name)) views.setViewVisibility(part, if (tile != null) View.VISIBLE else View.INVISIBLE)
        if (tile == null) return@forEachIndexed
        val shown = tile.pictures.takeIf { it.isNotEmpty() }?.let { picture(context, it, if (tile.key.startsWith("artist:")) 0.5f else 0.12f, null, 176) }
        if (shown != null) views.setImageViewBitmap(picture, shown) else views.setImageViewResource(picture, R.drawable.widget_no_cover)
        views.setTextViewText(name, tile.title)
        views.setContentDescription(picture, tile.title)
        for (part in intArrayOf(picture, name)) views.setOnClickPendingIntent(part, asked(context, "tile", tile.key, i))
      }
      open(context)?.let { views.setOnClickPendingIntent(android.R.id.background, it) }
      return views
    }

    private val TILES = arrayOf(
      R.id.widget_tile_1 to R.id.widget_tile_name_1,
      R.id.widget_tile_2 to R.id.widget_tile_name_2,
      R.id.widget_tile_3 to R.id.widget_tile_name_3,
      R.id.widget_tile_4 to R.id.widget_tile_name_4
    )

    private fun open(context: Context): PendingIntent? = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun asked(context: Context, button: String, key: String? = null, place: Int = 0): PendingIntent {
      val intent = Intent(context, SongWidget::class.java).setAction(ASKED + button)
      // Told apart by its address: what else an intent carries doesn't tell two of them apart.
      if (key != null) intent.setData(Uri.fromParts("songsta", "$place", null)).putExtra("key", key)
      return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /* ----------------------------------------------------------------- pictures */

    /** `round`: the corners, as a part of its side. `size`: cut to that shape (dp), with a card's corners. */
    private fun picture(context: Context, sources: List<String>, round: Float, size: SizeF?, side: Int = 264): Bitmap? {
      val key = "${sources.joinToString("|")}|$round|$size|$side|${OutsidePictures.accent}"
      ready.get(key)?.let { return it }
      val square = runCatching { if (side > 320) OutsidePictures.bitmap(context, sources, side) else OutsidePictures.bitmap(context, sources) }.getOrNull() ?: return null
      val width = side
      val height = if (size == null) side else (side * size.height / size.width).toInt().coerceIn(side / 3, side * 3)
      val out = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
      val scale = maxOf(width.toFloat() / square.width, height.toFloat() / square.height)
      val shader = BitmapShader(square, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
        setLocalMatrix(Matrix().apply {
          setScale(scale, scale)
          postTranslate((width - square.width * scale) / 2, (height - square.height * scale) / 2)
        })
      }
      val corner = if (size != null) 24f / size.width * width else round * side
      Canvas(out).drawRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), corner, corner, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { this.shader = shader })
      ready.put(key, out)
      return out
    }

    /** A cover's own colour, when the server didn't say: its average. */
    private fun colorOf(context: Context, sources: List<String>): Int? {
      val cover = picture(context, sources, 0.1f, null) ?: return null
      val dot = Bitmap.createScaledBitmap(cover, 1, 1, true).getPixel(0, 0)
      return dim(Color.rgb(Color.red(dot), Color.green(dot), Color.blue(dot)))
    }

    private fun dim(color: Int): Int {
      val r = Color.red(color)
      val g = Color.green(color)
      val b = Color.blue(color)
      val own = (0.2126f * r + 0.7152f * g + 0.0722f * b) / 255
      val k = if (own > BRIGHTEST) BRIGHTEST / own else 1f
      return Color.rgb((r * k).toInt(), (g * k).toInt(), (b * k).toInt())
    }
  }
}
