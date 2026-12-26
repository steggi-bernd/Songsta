package expo.modules.media3player

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

private const val SIDE = 320
private const val MOST_BYTES = 12 * 1024 * 1024
private const val KEPT_BYTES = 40L * 1024 * 1024
private const val KEPT_NAMES = 6000

/**
 * Pictures for what shows outside the app's screens: a car's lists and the widget. A car fetches them by itself,
 * by a name that says nothing; only what the app put in a list has one. Square and small, kept in the cache folder.
 */
object OutsidePictures {
  /** how large a picture is made, when it isn't SIDE: the widget's cover up to its edges */
  private val sides = ConcurrentHashMap<String, Int>()
  /** name → what it shows: one address, or four for a playlist's square; "heart", "letter:M" are drawn here */
  private val shows = object : LinkedHashMap<String, List<String>>(256, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, List<String>>?) = size > KEPT_NAMES
  }
  private var read = false
  private var writing = false
  private val writer = Executors.newSingleThreadExecutor()
  private val makes = ConcurrentHashMap<String, Any>()
  /** the app's accent, for what's drawn here */
  @Volatile var accent: Int = Color.rgb(169, 139, 250)

  private fun folder(context: Context) = File(context.cacheDir, "outside-pictures").apply { mkdirs() }

  private fun nameOf(sources: List<String>, side: Int): String {
    // The same picture under the server's other address is the same picture.
    val plain = sources.joinToString("\n") { source -> PlaybackAuth.addresses.firstOrNull { source.startsWith(it) }?.let { source.substring(it.length) } ?: source }
    val drawn = if (sources.any { it == "heart" || it.startsWith("letter:") }) "\n$accent" else ""
    val large = if (side != SIDE) "\n$side" else ""
    return MessageDigest.getInstance("SHA-256").digest((plain + drawn + large).toByteArray()).take(16).joinToString("") { "%02x".format(it) }
  }

  /** The address a car or another app finds it at. */
  fun uri(context: Context, sources: List<String>, side: Int = SIDE): Uri {
    val name = nameOf(sources, side)
    if (side != SIDE) sides[name] = side
    synchronized(shows) {
      readNames(context)
      if (shows.put(name, sources) != sources) writeNames(context)
    }
    // A picture that came as itself isn't kept by name: made at once.
    if (sources.any { it.startsWith("data:") }) context.applicationContext.let { app -> writer.execute { file(app, name) } }
    return Uri.parse("content://${context.packageName}.pictures/$name")
  }

  /** The picture itself, made when it isn't there yet; not from the main thread. */
  fun file(context: Context, name: String): File? {
    if (!name.matches(Regex("[0-9a-f]{32}"))) return null
    val file = File(folder(context), "$name.jpg")
    synchronized(makes.getOrPut(name) { Any() }) {
      if (file.length() > 0) {
        file.setLastModified(System.currentTimeMillis())
        return file
      }
      val sources = synchronized(shows) {
        readNames(context)
        shows[name]
      } ?: return null
      val picture = runCatching { make(context, sources, sides[name] ?: SIDE) }.getOrNull() ?: return null
      val next = File(folder(context), "$name.next")
      next.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, 88, it) }
      if (!next.renameTo(file)) return null
      tidy(context)
      return file
    }
  }

  fun bitmap(context: Context, sources: List<String>, side: Int = SIDE): Bitmap? {
    if (sources.isEmpty()) return null
    val name = uri(context, sources, side).lastPathSegment ?: return null
    return file(context, name)?.let { BitmapFactory.decodeFile(it.path) }
  }

  private fun readNames(context: Context) {
    if (read) return
    read = true
    runCatching {
      val all = JSONObject(File(folder(context), "names.json").readText())
      for (name in all.keys()) all.getJSONArray(name).let { list -> shows[name] = List(list.length()) { list.getString(it) } }
    }
  }

  private fun writeNames(context: Context) {
    if (writing) return
    writing = true
    writer.execute {
      // A whole list is named in one go: written once it is.
      Thread.sleep(1500)
      val text = synchronized(shows) {
        writing = false
        // A picture that came as itself is a file by now, and too long to write down.
        JSONObject(shows.filterValues { list -> list.none { it.startsWith("data:") } }.mapValues { JSONArray(it.value) }).toString()
      }
      runCatching {
        val next = File(folder(context), "names.next")
        next.writeText(text)
        next.renameTo(File(folder(context), "names.json"))
      }
    }
  }

  private fun tidy(context: Context) {
    val files = folder(context).listFiles { f -> f.name.endsWith(".jpg") } ?: return
    var bytes = files.sumOf { it.length() }
    if (bytes <= KEPT_BYTES) return
    for (f in files.sortedBy { it.lastModified() }) {
      if (bytes <= KEPT_BYTES * 3 / 4) break
      bytes -= f.length()
      f.delete()
    }
  }

  private fun make(context: Context, sources: List<String>, side: Int): Bitmap? {
    if (sources.size < 4) return one(context, sources[0], side)
    val out = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out).apply { drawColor(Color.rgb(28, 28, 30)) }
    val half = side / 2
    var any = false
    sources.take(4).forEachIndexed { i, source ->
      val part = runCatching { one(context, source, half) }.getOrNull() ?: return@forEachIndexed
      canvas.drawBitmap(part, (i % 2 * half).toFloat(), (i / 2 * half).toFloat(), null)
      any = true
    }
    return if (any) out else null
  }

  private fun one(context: Context, source: String, side: Int): Bitmap? = when {
    source == "heart" -> heart(side)
    source.startsWith("letter:") -> letter(source.substring(7), side)
    source.startsWith("data:") -> square(Base64.decode(source.substringAfter(','), Base64.DEFAULT), side)
    source.startsWith("file:") || source.startsWith("content:") -> context.contentResolver.openInputStream(Uri.parse(source))?.use { square(it.upTo(MOST_BYTES), side) }
    else -> fetch(source)?.let { square(it, side) }
  }

  private fun fetch(address: String): ByteArray? {
    val url = PlaybackAuth.where(address)
    val connection = URL(url).openConnection() as HttpURLConnection
    connection.connectTimeout = 8000
    connection.readTimeout = 12_000
    PlaybackAuth.headersFor(url).forEach(connection::setRequestProperty)
    return try {
      if (connection.responseCode in 200..299) connection.inputStream.use { it.upTo(MOST_BYTES) } else null
    } finally {
      connection.disconnect()
    }
  }

  private fun InputStream.upTo(most: Int): ByteArray {
    val out = ByteArrayOutputStream()
    val part = ByteArray(16 * 1024)
    while (out.size() < most) {
      val n = read(part)
      if (n < 0) break
      out.write(part, 0, n)
    }
    return out.toByteArray()
  }

  /** The middle square of a picture, `side` px wide. */
  private fun square(bytes: ByteArray, side: Int): Bitmap? {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
    if (size.outWidth <= 0 || size.outHeight <= 0) return null
    var step = 1
    while (minOf(size.outWidth, size.outHeight) / (step * 2) >= side) step *= 2
    val whole = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = step }) ?: return null
    val short = minOf(whole.width, whole.height)
    val left = (whole.width - short) / 2
    val top = (whole.height - short) / 2
    val out = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
    Canvas(out).drawBitmap(whole, Rect(left, top, left + short, top + short), Rect(0, 0, side, side), Paint(Paint.FILTER_BITMAP_FLAG))
    whole.recycle()
    return out
  }

  /** Liked Songs' own picture: a heart on the accent, as in Your Library. */
  private fun heart(side: Int): Bitmap = drawn(side, accent, Color.rgb(63, 52, 99)) { canvas ->
    val s = side / 24f
    // The app's heart (Lucide's), on its 24-unit grid.
    val path = Path().apply {
      moveTo(12f, 19.6f)
      cubicTo(9.2f, 17.3f, 5.2f, 13.9f, 5.2f, 10.2f)
      cubicTo(5.2f, 7.9f, 6.9f, 6.3f, 8.9f, 6.3f)
      cubicTo(10.2f, 6.3f, 11.3f, 6.9f, 12f, 8f)
      cubicTo(12.7f, 6.9f, 13.8f, 6.3f, 15.1f, 6.3f)
      cubicTo(17.1f, 6.3f, 18.8f, 7.9f, 18.8f, 10.2f)
      cubicTo(18.8f, 13.9f, 14.8f, 17.3f, 12f, 19.6f)
      close()
    }
    canvas.scale(s, s)
    canvas.drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE })
  }

  private fun letter(text: String, side: Int): Bitmap = drawn(side, Color.rgb(44, 44, 48), Color.rgb(28, 28, 30)) { canvas ->
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.WHITE
      textSize = side * 0.52f
      textAlign = Paint.Align.CENTER
      typeface = Typeface.create("sans-serif", Typeface.BOLD)
    }
    canvas.drawText(text, side / 2f, side / 2f - (paint.ascent() + paint.descent()) / 2, paint)
  }

  private fun drawn(side: Int, from: Int, to: Int, draw: (Canvas) -> Unit): Bitmap {
    val out = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    canvas.drawRect(RectF(0f, 0f, side.toFloat(), side.toFloat()), Paint().apply { shader = LinearGradient(0f, 0f, side.toFloat(), side.toFloat(), from, to, Shader.TileMode.CLAMP) })
    draw(canvas)
    return out
  }
}

/** Hands them out: read only, by name. */
class OutsidePicturesProvider : ContentProvider() {
  override fun onCreate() = true

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    val context = context ?: throw FileNotFoundException("No app")
    if (mode != "r") throw SecurityException("Only to look at")
    val file = OutsidePictures.file(context, uri.lastPathSegment ?: "") ?: throw FileNotFoundException("No such picture")
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
  }

  override fun getType(uri: Uri) = "image/jpeg"
  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0
}
