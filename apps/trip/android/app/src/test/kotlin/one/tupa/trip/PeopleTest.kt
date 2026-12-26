package one.tupa.trip.app

import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.core.net.toUri
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import one.tupa.account.DeviceSignIn
import one.tupa.account.ServerAnswer
import one.tupa.account.ServerRequest
import one.tupa.app.AppSession
import one.tupa.messages.AccountTexts
import one.tupa.messages.Messages
import one.tupa.records.Record
import one.tupa.records.RecordStore
import one.tupa.records.tupaJson
import one.tupa.testing.WordsFit
import one.tupa.trip.Trip
import one.tupa.trip.addSamples
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

private const val SECRET = "abababababababababababababababababababababababababababababababab"
private const val SERVER = "https://my.example.com"

/** A server that holds one trip of Dana, and takes no edits. */
class TripServer : ShortServer() {
  val trip: Trip
  private val records: List<Record>
  /** Whether Ken asks, who comes with an invitation. */
  @Volatile var isGuest = false
  @Volatile var hasJoined = false

  init {
    warmUpGraphics()
    val store = RecordStore()
    store.addSamples("en")
    trip = Trip.all(store.content.value.records).first()
    records = store.content.value.records.filter { it.zoneId == trip.zoneId }
  }

  private fun person(id: String, name: String) =
    """{"id":"$id","email":"$id@example.test","name":"$name","zoneId":"home-$id"}"""

  override suspend fun send(request: ServerRequest): ServerAnswer {
    val path = request.path.removePrefix("/v1/")
    val zone = trip.zoneId
    val answer =
      when {
        path == "me" && isGuest -> person("ken", "Ken")
        path == "join/preview" ->
          """{"label":"${trip.title}","app":"trip","role":"edit","inviter":{"name":"Dana"},"newAccounts":true}"""
        path == "auth/register" -> """{"accessToken":"t"}"""
        path == "auth/device" -> """{"deviceKey":"k"}"""
        path == "join" -> {
          hasJoined = true
          """{"zoneId":"$zone"}"""
        }
        path.startsWith("me/records") ->
          buildJsonObject {
              putJsonArray("items") {
                if (!isGuest || hasJoined) add(buildJsonObject { put("zoneId", zone) })
              }
              putJsonObject("zones") {
                if (isGuest && hasJoined) {
                  putJsonObject(zone) {
                    put("role", "edit")
                    putJsonObject("owner") { put("name", "Dana") }
                  }
                }
              }
            }
            .toString()
        path.startsWith("sync?") && request.zone == zone -> feed(path)
        path == "zones/$zone/members" ->
          """{"items":[{"id":"dana","name":"Dana","role":"owner"},
            {"id":"ken","name":"Ken","role":"edit"},{"id":"ann","name":"Ann-Kathrin","role":"view"}]}"""
        path == "zones/$zone/invites" && request.method == "GET" -> """{"items":[{"id":"1"}]}"""
        path == "zones/$zone/invites" ->
          """{"id":"1","link":"$SERVER/join#$SECRET","expires":${System.currentTimeMillis() + 604800000}}"""
        else -> return super.send(request)
      }
    asked += request
    return ServerAnswer(200, answer.toByteArray())
  }

  /** Whoever sends an invitation says first who they are. */
  private fun known(record: Record) =
    if (!isGuest || record.id != trip.people.first().id) record
    else
      record.copy(
        payload =
          JsonObject(
            record.payload +
              mapOf(
                "name" to JsonPrimitive("Dana"),
                "member" to JsonPrimitive("dana"),
                "emoji" to JsonPrimitive("🌿"),
              )
          )
      )

  private fun feed(path: String): String {
    val cursor = path.substringAfter("cursor=").substringBefore("&").toInt()
    val items = records.drop(cursor).take(30)
    return buildJsonObject {
        put("zoneId", trip.zoneId)
        put("cursor", cursor + items.size)
        put("hasMore", cursor + items.size < records.size)
        putJsonArray("items") {
          items.forEachIndexed { index, record ->
            add(
              buildJsonObject {
                put("seq", cursor + index + 1)
                put("record", tupaJson.encodeToJsonElement(known(record)))
              }
            )
          }
        }
      }
      .toString()
  }
}

class PeopleApp : TripApp() {
  val server = TripServer()
  override val session by lazy {
    val signIn =
      tupaJson.decodeFromString<DeviceSignIn>(
        """{"origin":"$SERVER","user":{"id":"dana","email":"dana@example.test","name":"Dana","zoneId":"home"},"deviceKey":"k"}"""
      )
    AppSession(this, trip, ShortVault(signIn), server)
  }
}

/** Inviting people into a trip, and coming in with an invitation. */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [36], application = PeopleApp::class)
class PeopleTest(private val name: String, device: String) {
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
    RuntimeEnvironment.setQualifiers(device)
  }

  @get:Rule val rule = createAndroidComposeRule<MainActivity>()
  @get:Rule val words = WordsFit(rule)

  private val app
    get() = rule.activity.application as PeopleApp

  private val language by lazy {
    Messages.closest(rule.activity.resources.configuration.locales[0].toLanguageTag())!!
  }
  private val t by lazy { Messages(language, "trip/messages") }

  private fun pass(milliseconds: Long) =
    repeat(6) {
      deliverChanges()
      rule.mainClock.advanceTimeBy(milliseconds / 6)
      ShadowLooper.idleMainLooper()
      Thread.sleep(60)
    }

  private fun keep(page: String) {
    words.look(page)
    val file = File(System.getProperty("screens")!!, "$name-people-$page.png")
    file.parentFile!!.mkdirs()
    file.outputStream().use { rule.screen().compress(Bitmap.CompressFormat.PNG, 90, it) }
  }

  private fun press(node: SemanticsNodeInteraction) {
    node.performSemanticsAction(SemanticsActions.OnClick)
    pass(1500)
  }

  private fun said(text: String) = rule.onAllNodes(hasText(text)).onLast()

  private fun shows(text: String) =
    rule.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty()

  private fun until(text: String) {
    for (turn in 1..40) if (!shows(text)) pass(300)
    assertTrue(text, shows(text))
  }

  private fun sent(method: String, path: String) =
    app.server.asked.find { it.method == method && it.path == "/v1/$path" }

  @Test
  fun theOwnerInvitesAndDecides() {
    rule.mainClock.autoAdvance = false
    val zone = app.server.trip.zoneId
    until(app.server.trip.title)
    press(rule.onAllNodes(hasText(app.server.trip.title)).onFirst())
    pass(2000)
    press(rule.onNode(hasContentDescription(t("trip.people", "count" to app.server.trip.people.size))))
    keep("1")
    until("Ann-Kathrin")
    press(said(t("people.takeOut")))
    assertNotNull(sent("DELETE", "zones/$zone/members/ann"))
    press(said(t("people.invite")))
    keep("2-invite")
    val link = sent("POST", "zones/$zone/invites")!!.body!!.decodeToString()
    assertTrue(link, """"role":"edit"""" in link && """"app":"trip"""" in link)
    press(said(t("invite.end")))
    keep("3-ended")
    assertNotNull(sent("DELETE", "zones/$zone/invites/1"))
  }

  @Test
  fun aGuestJoinsAndSaysWhoTheyAre() {
    rule.mainClock.autoAdvance = false
    app.server.isGuest = true
    val account = app.session.account
    kotlinx.coroutines.runBlocking { account.signOut() }
    pass(1500)
    val link = "tupa-trip://join?server=https%3A%2F%2Fmy.example.com&secret=$SECRET"
    rule.runOnUiThread {
      InstrumentationRegistry.getInstrumentation()
        .callActivityOnNewIntent(rule.activity, Intent(Intent.ACTION_VIEW, link.toUri()))
    }
    until("Dana")
    keep("4-join")
    val fields = rule.onAllNodes(hasSetTextAction())
    fields[0].performTextInput("Ken")
    fields[1].performTextInput("ken@example.test")
    fields[2].performTextInput("long enough")
    pass(300)
    press(said(t("join.create")))
    assertEquals("Ken", account.signIn.value?.user?.name)
    for (turn in 1..20) if (!shows(t("who.title"))) pass(300)
    keep("5-who")
    assertTrue(shows(t("who.title")))
    press(said(app.server.trip.people[1].name))
    pass(1500)
    keep("6-trip")
    val records = app.session.open.value.store!!.content.value.records
    val me = records.find { it.id == app.server.trip.people[1].id }!!
    assertEquals(JsonPrimitive("ken"), me.payload["member"])

    // The owner takes the access away again.
    app.server.hasJoined = false
    kotlinx.coroutines.runBlocking { app.session.open.value.store!!.sync() }
    pass(1500)
    keep("7-gone")
    until(t("trip.gone", "title" to app.server.trip.title))
  }
}
