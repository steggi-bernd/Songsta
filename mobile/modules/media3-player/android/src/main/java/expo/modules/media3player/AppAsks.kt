package expo.modules.media3player

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableNativeMap
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.SettableFuture

/** The task JavaScript runs for it (mobile/src/asks.ts). */
private const val TASK = "SongstaAsks"
/** Longer than the app takes to start on a slow phone and to look for its server. */
private const val PATIENCE_MS = 20_000L

/**
 * What's asked from outside the app's screens: by a car's lists (CarLibrary.kt), by the widget (SongWidget.kt).
 * The app itself answers (mobile/src/asks.ts), for it knows the library, the queue and the other devices, and
 * whatever starts goes its usual way. Not running yet, it's started without its screens, and the question waits.
 */
object AppAsks {
  private class Ask(val id: Int, val kind: String, val value: String, val answer: SettableFuture<String?>)

  private val main = Handler(Looper.getMainLooper())
  private var last = 0
  /** asked, and not answered yet */
  private val open = LinkedHashMap<Int, Ask>()
  /** how the app hears of one; null until it listens */
  private var tell: ((Map<String, Any>) -> Unit)? = null
  private var starting = false

  /** `null` when the app doesn't answer in time. From the main thread. */
  fun ask(context: Context, kind: String, value: String): ListenableFuture<String?> {
    val ask = Ask(++last, kind, value, SettableFuture.create())
    open[ask.id] = ask
    main.postDelayed({ answer(ask.id, null) }, PATIENCE_MS)
    tell?.let { say(it, ask) }
    wake(context)
    return ask.answer
  }

  private fun say(tell: (Map<String, Any>) -> Unit, ask: Ask) = tell(mapOf("id" to ask.id, "kind" to ask.kind, "value" to ask.value))

  fun answer(id: Int, text: String?) {
    open.remove(id)?.answer?.set(text)
  }

  /** The app is there and knows its library: what waited goes to it now. */
  fun listen(how: (Map<String, Any>) -> Unit) {
    tell = how
    open.values.toList().forEach { say(how, it) }
  }

  /** The app's JavaScript went. */
  fun deaf() {
    tell = null
  }

  /** The app, started without its screens if need be, with its timers running: those stand still while no screen shows. */
  private fun wake(context: Context) {
    val host = (context.applicationContext as? ReactApplication)?.reactHost ?: return
    val now = host.currentReactContext
    if (now != null) {
      work(now)
      return
    }
    if (starting) return
    starting = true
    host.addReactInstanceEventListener(object : ReactInstanceEventListener {
      override fun onReactContextInitialized(context: ReactContext) {
        host.removeReactInstanceEventListener(this)
        main.post {
          starting = false
          work(context)
        }
      }
    })
    host.start()
  }

  private fun work(react: ReactContext) {
    val tasks = HeadlessJsTaskContext.getInstance(react)
    if (tasks.hasActiveTasks()) return
    // It ends by itself, a while after the last question (asks.ts).
    runCatching { tasks.startTask(HeadlessJsTaskConfig(TASK, WritableNativeMap(), 0, true)) }
      .onFailure { Log.w("Songsta", "The app didn't start for a question from outside", it) }
  }
}
