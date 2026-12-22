package one.tupa.trip.app

import android.graphics.Bitmap
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import java.io.File
import one.tupa.messages.Messages
import one.tupa.trip.Trip
import one.tupa.trip.TripPlan
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * Opens every page with the samples and keeps a picture of each in `build/screens`, so that the
 * pages can be looked at without an emulator.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [36], application = TripApp::class)
class ScreensTest(private val name: String, private val device: String) {
  companion object {
    private const val PHONE = "w411dp-h891dp-xhdpi"

    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun looks() =
      listOf(
        arrayOf("en-light", "en-rUS-$PHONE"),
        arrayOf("zh-dark", "b+zh+Hans+CN-w411dp-h891dp-night-xhdpi"),
        arrayOf("de-small", "de-rDE-w360dp-h640dp-xhdpi"),
      )
  }

  @get:Rule val rule = createAndroidComposeRule<MainActivity>()

  init {
    RuntimeEnvironment.setQualifiers(device)
  }

  private fun pass(milliseconds: Long) {
    // Photos come from another thread, and time stands still for them.
    repeat(6) {
      rule.mainClock.advanceTimeBy(milliseconds / 6)
      org.robolectric.shadows.ShadowLooper.idleMainLooper()
      Thread.sleep(120)
    }
  }

  private fun keep(page: String) {
    val picture = rule.screen()
    val file = File(System.getProperty("screens")!!, "$name-$page.png")
    file.parentFile!!.mkdirs()
    file.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 90, it) }
  }

  @Test
  fun everyPage() {
    rule.mainClock.autoAdvance = false
    pass(2400)
    keep("1-sign-in")
    val session = (rule.activity.application as TripApp).session
    val t = Messages(
      Messages.closest(rule.activity.resources.configuration.locales[0].toLanguageTag())!!,
      "trip/messages",
    )
    rule.runOnUiThread { session.openSamples(t.language) }
    pass(3000)
    keep("2-home")
    rule.onNode(hasContentDescription(t("settings.title"))).performClick()
    pass(1200)
    keep("3-settings")
    rule.onNode(hasContentDescription(t("common.close"))).performClick()
    pass(1200)
    val trip = Trip.all(session.open.value.store!!.content.value.records).first()
    rule.onAllNodes(hasText(trip.title)).onFirst().performClick()
    pass(3600)
    keep("4-trip")
    val plan = TripPlan.of(trip.id, session.open.value.store!!.content.value.records)!!
    rule.onNode(hasContentDescription(plan.next!!.title, substring = true)).performClick()
    pass(1200)
    keep("5-plan")
    rule.onNode(hasContentDescription(t("common.close"))).performClick()
    pass(1200)
    rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeUp() }
    pass(1800)
    keep("6-days")
  }
}
