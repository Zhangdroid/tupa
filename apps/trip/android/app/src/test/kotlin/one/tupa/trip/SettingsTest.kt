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
import java.time.LocalDate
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
import one.tupa.trip.TripDetails
import one.tupa.trip.TripInput
import one.tupa.trip.TripPlan
import one.tupa.trip.createTrip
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

/** Dana, who runs the server, and two people who were invited. */
private const val PEOPLE =
  """{"items":[
    {"id":"dana","name":"Dana","email":"dana@example.test","createdAt":1760000000000,"admin":true},
    {"id":"ann","name":"Ann","email":"ann.with.a.long.address@example.test","createdAt":1766400000000,
     "face":"🐱","bytes":48200000,"sharing":1,"zones":[{"id":"z","title":"Kyoto"}],"through":"z"},
    {"id":"bo","name":"Bo","email":"bo@example.test","createdAt":1735000000000,"bytes":0}]}"""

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
        path == "me/people" -> PEOPLE
        path == "me/people/ann" && "secret" !in request.body!!.decodeToString() ->
          return ServerAnswer(401, """{"error":"invalid_credentials"}""".toByteArray())
        path == "me/people/bo" -> return ServerAnswer(409, """{"error":"busy"}""".toByteArray())
        path == "assistant/understanding" && request.method == "GET" ->
          """{"reader":{"by":"server","model":"small","host":"models.example.com"}}"""
        path == "assistant/understanding" -> {
          val asked = Json.parseToJsonElement(request.body!!.decodeToString()).jsonObject
          val first = Regex("\"([^\"]*, day 1, [^\"]*)\"").find(asked["schema"].toString())!!.groupValues[1]
          """{"by":"server","value":{"kind":"meal","day":"$first","time":"19:30","place":"harbour","title":"Fish"}}"""
        }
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

  @Test
  fun aModelReadsWhatTheRulesDoNot() {
    rule.mainClock.autoAdvance = false
    pass(2000)
    val language =
      Messages.closest(rule.activity.resources.configuration.locales[0].toLanguageTag())!!
    val t = Messages(language, "trip/messages")
    fun shows(text: String) = rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()
    val today = LocalDate.now()
    val store = app.session.open.value.store!!
    val trip =
      rule.runOnUiThread {
        store.createTrip(
          TripInput("Lisboa", TripDetails(startDay = today, endDay = today.plusDays(4), currency = "EUR", timeZone = "UTC")),
          listOf(t("form.me")),
        )
      }
    pass(2000)

    press(rule.onNode(hasContentDescription(t("settings.title"))))
    assertTrue(shows(t("settings.reads.host", "host" to "models.example.com")))
    up()
    keep("12-reader")
    press(rule.onNode(hasContentDescription(t("common.close"))))

    press(rule.onNode(hasContentDescription(t("nav.add"))))
    // Half past seven stands in the words, and the rules do not know that a day is meant.
    rule.onNode(hasContentDescription(t("say.label")))
      .performTextReplacement("Fish by the harbour as soon as we land, half past seven")
    pass(400)
    assertEquals(null, sent("POST", "assistant/understanding"))
    pass(3000)
    assertNotNull(sent("POST", "assistant/understanding"))
    keep("13-read")
    press(rule.onAllNodes(hasContentDescription(t("common.add"))).onLast())
    val plan = TripPlan.of(trip.id, store.content.value.records)!!
    val stop = plan.stops.single()
    assertEquals("Fish" to today, stop.title to stop.day)
    assertEquals("harbour", stop.place)
  }

  @Test
  fun thePeopleOnTheServer() {
    rule.mainClock.autoAdvance = false
    pass(2000)
    val language =
      Messages.closest(rule.activity.resources.configuration.locales[0].toLanguageTag())!!
    val t = Messages(language, "trip/messages")
    val words = AccountTexts(language)
    fun shows(text: String) = rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()
    fun hold() = press(rule.onNode(hasContentDescription(words("Hold to remove for good"))))
    fun type(password: String) {
      rule.onNode(hasSetTextAction()).performTextReplacement(password)
      pass(400)
    }

    press(rule.onNode(hasContentDescription(t("settings.title"))))
    assertTrue(shows(words("%lld people", 3)))
    press(rule.onAllNodes(hasText(words("People on this server"))).onFirst())
    up()
    up()
    keep("8-people")
    // The one who looks is not in the list.
    assertTrue(
      rule.onAllNodes(hasContentDescription(words("Remove %@", "Dana"))).fetchSemanticsNodes().isEmpty()
    )

    press(rule.onNode(hasContentDescription(words("Remove %@", "Ann"))))
    keep("9-remove")
    hold()
    assertEquals(null, sent("DELETE", "me/people/ann"))
    type("guess")
    hold()
    assertTrue(shows(words("The password is not correct.")))
    up()
    keep("10-wrong-password")
    type("secret")
    hold()
    assertFalse(shows("Ann"))
    assertTrue(shows(words("%lld people", 2)))

    // The server has begun and could not finish.
    press(rule.onNode(hasContentDescription(words("Remove %@", "Bo"))))
    type("secret")
    hold()
    press(rule.onAllNodes(hasContentDescription(words("Cancel"))).onLast())
    assertTrue(shows("Bo") && shows(words("Not fully removed yet")))
    keep("11-not-finished")
  }
}
