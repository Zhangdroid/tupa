package one.tupa.trip.app

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowActivityManager.ApplicationExitInfoBuilder
import org.robolectric.shadows.ShadowLooper

/** What ended the app before goes to the person's server at the next start. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = SettingsApp::class)
class ProblemsTest {
  private val app = RuntimeEnvironment.getApplication() as SettingsApp

  private fun end(reason: Int, status: Int, trace: String = "") =
    shadowOf(app.getSystemService(ActivityManager::class.java))
      .addApplicationExitInfo(
        ApplicationExitInfoBuilder.newBuilder()
          .setReason(reason)
          .setStatus(status)
          .setTimestamp(1_798_000_000_000 + status)
          .setTraceInputStream(trace.byteInputStream())
          .build()
      )

  private fun sent() =
    app.server.asked.filter { it.path == "/v1/me/problems" }.map { it.body!!.decodeToString() }

  private fun start() {
    app.session.resume()
    repeat(40) {
      ShadowLooper.idleMainLooper()
      Thread.sleep(25)
    }
  }

  @Test
  fun tellsHowTheAppEnded() {
    val before = Thread.getDefaultUncaughtExceptionHandler()
    var ended = false
    Thread.setDefaultUncaughtExceptionHandler { _, _ -> ended = true }
    try {
      app.session
      Thread { error("Dinner with Mia") }.apply { start() }.join()
    } finally {
      Thread.setDefaultUncaughtExceptionHandler(before)
    }
    assertTrue("Android must still hear of it", ended)
    end(ApplicationExitInfo.REASON_ANR, 0, "\"main\" prio=5\n  at one.tupa.trip.Plan.draw(Plan.kt:20)\n")
    // Android 15 says this in two parts.
    end(ApplicationExitInfo.REASON_CRASH_NATIVE, 0)
    end(ApplicationExitInfo.REASON_CRASH_NATIVE, 11)
    // The person closed it, which is no fault.
    end(ApplicationExitInfo.REASON_USER_REQUESTED, 12)

    start()
    val letter = sent().single()
    for (words in
      listOf("IllegalStateException", "one.tupa.trip.Plan.draw(Plan.kt:20)", "\"hang\"", "SIGSEGV"))
      assertTrue(words, words in letter)
    assertFalse("Mia" in letter)
    assertEquals(3, Regex("\"kind\"").findAll(letter).count())

    start()
    assertEquals("Told once", 1, sent().size)
  }
}
