package one.tupa.sample.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import java.io.File
import one.tupa.messages.Messages
import one.tupa.sample.Item
import one.tupa.sample.messages
import one.tupa.sample.removeItem
import one.tupa.testing.WordsFit
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import org.robolectric.shadows.ShadowLooper

/**
 * Opens every page and keeps a picture of each in `build/screens`, so that the pages can be looked
 * at without an emulator.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [36])
class ScreensTest(private val name: String, device: String) {
  companion object {
    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun looks() =
      listOf(
        arrayOf("en-light", "en-rUS-w411dp-h891dp-xhdpi"),
        arrayOf("zh-dark", "b+zh+Hans+CN-w411dp-h891dp-night-xhdpi"),
        arrayOf("de-small", "de-rDE-w360dp-h640dp-xhdpi"),
        arrayOf("fr-small", "fr-rFR-w360dp-h640dp-xhdpi"),
        arrayOf("es-small", "es-rES-w360dp-h640dp-xhdpi"),
        arrayOf("ja-small", "ja-rJP-w360dp-h640dp-xhdpi"),
        arrayOf("ko-small", "ko-rKR-w360dp-h640dp-xhdpi"),
        arrayOf("zh-Hant-small", "b+zh+Hant+TW-w360dp-h640dp-xhdpi"),
      )
  }

  init {
    RuntimeEnvironment.setQualifiers(device)
  }

  @get:Rule val rule = createAndroidComposeRule<MainActivity>()
  @get:Rule val words = WordsFit(rule)

  private fun pass(milliseconds: Long) =
    repeat(6) {
      rule.mainClock.advanceTimeBy(milliseconds / 6)
      ShadowLooper.idleMainLooper()
      Thread.sleep(50)
    }

  private fun keep(page: String) {
    val session = (rule.activity.application as SampleApp).session
    words.look(page, session.open.value.store?.content?.value?.records.toString())
    val root = rule.onAllNodes(isRoot()).onFirst().captureToImage().asAndroidBitmap()
    val picture = root.copy(Bitmap.Config.ARGB_8888, true)
    // A sheet is a window of its own.
    ShadowDialog.getLatestDialog()?.takeIf { it.isShowing }?.window?.let { window ->
      rule.runOnUiThread { window.decorView.draw(Canvas(picture)) }
    }
    val file = File(System.getProperty("screens")!!, "$name-$page.png")
    file.parentFile!!.mkdirs()
    file.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 90, it) }
  }

  private fun press(text: String) {
    rule
      .onAllNodes(hasText(text).or(hasContentDescription(text)))
      .onLast()
      .performSemanticsAction(SemanticsActions.OnClick)
    pass(1500)
  }

  private fun shows(text: String) =
    rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()

  @Test
  fun everyPage() {
    rule.mainClock.autoAdvance = false
    pass(2400)
    keep("0-intro")
    val locale = rule.activity.resources.configuration.locales[0]
    val t = messages(Messages.closest(locale.toLanguageTag())!!)
    val session = (rule.activity.application as SampleApp).session
    rule.runOnUiThread { session.openSamples(t.language) }
    pass(3000)
    keep("1-home")

    press(t("nav.item"))
    keep("2-form")
    press(t("common.save"))
    assertTrue(shows(t("error.title")))
    rule.onNode(hasContentDescription(t("form.title"))).performTextInput("Soup for the neighbors")
    press(t("form.day"))
    keep("3-day")
    press(t("form.day"))
    press(t("common.save"))
    assertTrue(shows("Soup for the neighbors"))

    press("Soup for the neighbors")
    press(t("common.delete"))
    assertTrue(!shows("Soup for the neighbors"))
    keep("4-deleted")
    press(t("common.undo"))
    assertTrue(shows("Soup for the neighbors"))

    val store = session.open.value.store!!
    rule.runOnUiThread { for (item in Item.all(store.content.value.records)) store.removeItem(item) }
    pass(1500)
    keep("5-empty")
  }
}
