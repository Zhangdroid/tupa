package one.tupa.app

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import java.io.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import one.tupa.account.AccountProblem
import one.tupa.account.AccountStore
import one.tupa.problems.ProblemBox
import one.tupa.problems.ProblemReport
import one.tupa.problems.buildOf
import one.tupa.problems.describe
import one.tupa.problems.framesOfHang
import one.tupa.problems.framesOfTombstone
import one.tupa.problems.withoutBuild

/**
 * Writes down what breaks and tells the person's own server at the next start. Kotlin code is caught
 * here, in its last moment. Android itself remembers what ended the app in other ways.
 */
internal class ProblemWatch(private val context: Context, app: AppInfo) {
  private val box = ProblemBox(File(context.filesDir, "problems.json"))
  private val name = app.id.removePrefix("app.")
  private val version =
    context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()

  init {
    val before = Thread.getDefaultUncaughtExceptionHandler()
    // One for the whole app, also when a test makes several sessions.
    if (before !is Last) Thread.setDefaultUncaughtExceptionHandler(Last(this, before))
  }

  private class Last(
    private val watch: ProblemWatch,
    private val before: Thread.UncaughtExceptionHandler?,
  ) : Thread.UncaughtExceptionHandler {
    override fun uncaughtException(thread: Thread, error: Throwable) {
      try {
        val (name, frames) = describe(error)
        watch.keep("crash", name, frames, System.currentTimeMillis())
      } catch (_: Throwable) {
        // The app ends anyway. Its own error is the one that counts.
      } finally {
        before?.uncaughtException(thread, error)
      }
    }
  }

  private fun keep(kind: String, name: String, frames: List<String>, at: Long) =
    box.keep(
      ProblemReport(
        app = this.name,
        version = version.replace(Regex("""[^\w.,+() -]"""), "-").take(60).ifEmpty { "unknown" },
        system = "Android ${Build.VERSION.RELEASE}".replace(Regex("""[^\w. ]"""), "").take(60),
        kind = kind,
        name = name,
        frames = frames.map(::withoutBuild),
        build = frames.firstNotNullOfOrNull(::buildOf),
        at = at,
      )
    )

  private fun learn() {
    val manager = context.getSystemService(ActivityManager::class.java)
    val ends = manager.getHistoricalProcessExitReasons(null, 0, 16)
    val fresh = box.unseen(ends) { it.timestamp }
    for (end in fresh) {
      if (end.reason == ApplicationExitInfo.REASON_ANR)
        keep("hang", "ANR", framesOfHang(trace(end).decodeToString()), end.timestamp)
    }
    // Android 15 tells of one crash twice: once with the signal, and once with the places.
    val broken = fresh.filter { it.reason == ApplicationExitInfo.REASON_CRASH_NATIVE }.groupBy { it.pid }
    for (same in broken.values) {
      // `status` is the number of the signal.
      val signal = same.maxOf { it.status }
      keep(
        "crash",
        signals[signal] ?: "Signal $signal",
        // Android 11 keeps no trace of these.
        same.map { framesOfTombstone(trace(it)) }.maxBy { it.size },
        same.maxOf { it.timestamp },
      )
    }
  }

  private fun trace(end: ApplicationExitInfo): ByteArray =
    try {
      end.traceInputStream?.use { it.readBytes() } ?: ByteArray(0)
    } catch (_: IOException) {
      ByteArray(0)
    }

  /** Asks Android how the app ended before, and sends what waits. */
  suspend fun send(account: AccountStore) =
    withContext(Dispatchers.IO) {
      learn()
      box.send { body ->
        try {
          val _ = account.data("me/problems", "POST", body = body)
          true
        } catch (error: AccountProblem) {
          // What the server does not take, it would refuse again. The rest waits.
          error is AccountProblem.Rejected && error.status in 400..<500 && error.status !in listOf(401, 429)
        }
      }
    }

  private companion object {
    val signals =
      mapOf(4 to "SIGILL", 5 to "SIGTRAP", 6 to "SIGABRT", 7 to "SIGBUS", 8 to "SIGFPE", 11 to "SIGSEGV")
  }
}
