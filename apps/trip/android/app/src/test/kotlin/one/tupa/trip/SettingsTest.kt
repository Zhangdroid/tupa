package one.tupa.trip.app

import android.graphics.Bitmap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import one.tupa.account.AccountTransport
import one.tupa.account.DeviceSignIn
import one.tupa.account.ServerAnswer
import one.tupa.account.ServerRequest
import one.tupa.app.AppSession
import one.tupa.messages.AccountTexts
import one.tupa.messages.Messages
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

private const val PERSON =
  """{"id":"dana","email":"dana@example.test","name":"Dana","zoneId":"home","admin":true}"""

/** A server with one account and nothing in it. */
open class ShortServer : AccountTransport {
  val asked = CopyOnWriteArrayList<ServerRequest>()

  override suspend fun send(request: ServerRequest): ServerAnswer {
    asked += request
    val path = request.path.removePrefix("/v1/")
    val answer =
      when {
        path == "auth/device/session" -> """{"accessToken":"t"}"""
        path == "me" && request.method == "GET" -> PERSON
        path == "me/settings" -> """{"settings":{}}"""
        path == "me/sessions" ->
          """{"items":[
            {"id":"1","label":"Pixel 10","createdAt":1766400000000,"current":true},
            {"id":"2","label":"Chrome on a Mac","createdAt":1765000000000},
            {"id":"3","label":"iPhone","createdAt":1764000000000}]}"""
        path == "zones" -> """{"items":[]}"""
        path.startsWith("sync") -> """{"items":[],"cursor":0,"hasMore":false}"""
        request.method != "GET" -> "{}"
        else -> return ServerAnswer(404, "{}".toByteArray())
      }
    return ServerAnswer(200, answer.toByteArray())
  }
}

class SettingsApp : TripApp() {
  val server = ShortServer()
  override val session by lazy {
    val signIn =
      Json.decodeFromString<DeviceSignIn>(
        """{"origin":"https://my.example.com","user":$PERSON,"deviceKey":"k"}"""
      )
    AppSession(this, trip, ShortVault(signIn), server)
  }
}

/** The settings of someone who is signed in, and what they send to the server. */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [36], application = SettingsApp::class)
class SettingsTest(private val name: String, device: String) {
  companion object {
    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun looks() =
      listOf(
        arrayOf("en-light", "en-rUS-w411dp-h891dp-xhdpi"),
        arrayOf("zh-dark", "b+zh+Hans+CN-w411dp-h891dp-night-xhdpi"),
        arrayOf("de-small", "de-rDE-w360dp-h640dp-xhdpi"),
      )
  }

  init {
    warmUpGraphics()
    RuntimeEnvironment.setQualifiers(device)
  }

  @get:Rule val rule = createAndroidComposeRule<MainActivity>()

  private val app
    get() = rule.activity.application as SettingsApp

  private fun pass(milliseconds: Long) =
    repeat(4) {
      deliverChanges()
      rule.mainClock.advanceTimeBy(milliseconds / 4)
      ShadowLooper.idleMainLooper()
      Thread.sleep(40)
    }

  private fun keep(page: String) {
    val file = File(System.getProperty("screens")!!, "$name-settings-$page.png")
    file.parentFile!!.mkdirs()
    file.outputStream().use { rule.screen().compress(Bitmap.CompressFormat.PNG, 90, it) }
  }

  private fun press(node: SemanticsNodeInteraction) {
    // The place on the screen does not matter here.
    node.performSemanticsAction(SemanticsActions.OnClick)
    pass(1200)
  }

  private fun sent(method: String, path: String) =
    app.server.asked.find { it.method == method && it.path == "/v1/$path" }

  private fun up() {
    rule.onAllNodes(hasScrollAction()).onLast().performTouchInput { swipeUp() }
    pass(1500)
  }

  @Test
  fun everySetting() {
    rule.mainClock.autoAdvance = false
    pass(2000)
    val language =
      Messages.closest(rule.activity.resources.configuration.locales[0].toLanguageTag())!!
    val t = Messages(language, "trip/messages")
    val words = AccountTexts(language)
    fun said(text: String) = rule.onAllNodes(hasText(text)).onFirst()

    press(rule.onNode(hasContentDescription(t("settings.title"))))
    keep("1")
    press(rule.onNode(hasContentDescription(words("Week starts on"))))
    assertNotNull(app.session.preferences[one.tupa.account.Preferences.Key.WeekStart])
    press(rule.onNode(hasContentDescription(t("sights.label"))))
    assertEquals("hidden", app.session.preferences[one.tupa.account.Preferences.Key.Sights])
    up()
    keep("2")
    press(said(words("Go by this device again")))
    assertEquals(null, app.session.preferences[one.tupa.account.Preferences.Key.WeekStart])
    press(said(t("data.title")))
    press(said(words("Your devices")))
    up()
    up()
    keep("3-open")
    press(rule.onAllNodes(hasContentDescription(words("Hold to end"))).onFirst())
    assertNotNull(sent("DELETE", "me/sessions/2"))
    assertTrue(rule.onAllNodes(hasText("Chrome on a Mac")).fetchSemanticsNodes().isEmpty())

    press(said(words("Delete")))
    keep("4-delete")
    val hold = rule.onNode(hasContentDescription(words("Hold to delete for good")))
    press(hold)
    keep("5-no-password")
    // Nothing goes without the password.
    assertEquals(null, sent("DELETE", "me"))
    press(rule.onAllNodes(hasContentDescription(words("Cancel"))).onLast())

    press(said("dana@example.test"))
    keep("6-person")
    press(rule.onNode(hasText("🦊")))
    assertEquals("🦊", app.session.preferences[one.tupa.account.Preferences.Key.Face])
    rule.onNode(hasSetTextAction()).performTextReplacement("Dana B.")
    pass(400)
    press(rule.onAllNodes(hasText(words("Save"))).onLast())
    val body = sent("PATCH", "me")!!.body!!.decodeToString()
    assertEquals("Dana B.", Json.parseToJsonElement(body).jsonObject["name"]!!.jsonPrimitive.content)
    assertFalse(app.session.account.signIn.value == null)
    pass(1500)
    keep("7-renamed")
  }
}
