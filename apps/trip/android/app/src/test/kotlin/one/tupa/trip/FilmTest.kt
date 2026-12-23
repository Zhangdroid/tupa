package one.tupa.trip.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import java.io.File
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.account.AccountStore
import one.tupa.account.DeviceSignIn
import one.tupa.account.DeviceVault
import one.tupa.account.ServerAddress
import one.tupa.app.AppSession
import one.tupa.records.RecordServer
import one.tupa.records.RecordStore
import one.tupa.trip.Trip
import one.tupa.trip.TripPlan
import one.tupa.trip.remove
import one.tupa.trip.addSamples
import org.junit.Assume.assumeNotNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** There is no key store in a test, so this one forgets. */
internal class ShortVault(private var value: DeviceSignIn? = null) : DeviceVault {

  override fun read() = value

  override fun write(value: DeviceSignIn?) {
    this.value = value
  }
}

class FilmApp : TripApp() {
  override val session by lazy { AppSession(this, trip, ShortVault()) }
}

/**
 * Signs in to a real server and opens a trip, one frame of the clock after the other, so the film is
 * smooth on any computer. It needs `TUPA_FILM_SERVER`, `TUPA_FILM_EMAIL` and `TUPA_FILM_PASSWORD` of
 * a server that may be filled with samples. `scripts/verify/film.mjs` turns the frames into a film.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = FilmApp::class, qualifiers = "en-rUS-w411dp-h891dp-xhdpi")
class FilmTest {
  @get:Rule val rule = createAndroidComposeRule<MainActivity>()

  init {
    warmUpGraphics()
  }

  private val folder = File(System.getProperty("screens")!!, "film")
  private val frames = mutableListOf<JsonObject>()
  private val steps = mutableListOf<JsonObject>()
  private var clock = 0L
  private var finger: Offset? = null
  private val touch = Paint().apply { color = 0x66FFFFFF }

  private fun json(vararg values: Pair<String, Any>) =
    JsonObject(
      values.associate { (key, value) ->
        key to if (value is Number) JsonPrimitive(value) else JsonPrimitive(value.toString())
      }
    )

  private fun frame() {
    rule.mainClock.advanceTimeBy(33)
    ShadowLooper.idleMainLooper()
    val picture = rule.screen()
    val canvas = Canvas(picture)
    finger?.let { canvas.drawCircle(it.x, it.y, 34f, touch) }
    val name = "frame-%04d.jpg".format(frames.size)
    File(folder, name).outputStream().use {
      picture.compress(Bitmap.CompressFormat.JPEG, 88, it)
    }
    // The film plays at half of these times.
    frames += json("file" to name, "at" to clock * 2)
    clock += 33
  }

  private fun step(label: String, milliseconds: Long, action: () -> Unit) {
    val from = clock
    action()
    while (clock - from < milliseconds) frame()
    steps += json("label" to label, "from" to from * 2, "to" to clock * 2)
  }

  private fun press(node: SemanticsNodeInteraction) {
    finger = node.fetchSemanticsNode().boundsInRoot.center
    repeat(5) { frame() }
    node.performClick()
    repeat(2) { frame() }
    finger = null
  }

  private fun type(node: SemanticsNodeInteraction, text: String) {
    for (sign in text.chunked(maxOf(1, text.length / 16))) {
      node.performTextInput(sign)
      frame()
    }
  }

  /** The network does not follow the clock of the film. */
  private fun until(what: String, there: () -> Boolean) {
    repeat(200) {
      if (there()) return
      Thread.sleep(50)
      ShadowLooper.idleMainLooper()
      rule.mainClock.advanceTimeByFrame()
    }
    error("$what did not come")
  }

  private fun has(text: String) =
    rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()

  @Test
  fun signInPlanAndSettle() {
    val origin = System.getenv("TUPA_FILM_SERVER")
    val email = System.getenv("TUPA_FILM_EMAIL")
    val password = System.getenv("TUPA_FILM_PASSWORD")
    assumeNotNull(origin, email, password)
    folder.deleteRecursively()
    folder.mkdirs()
    fill(ServerAddress(origin!!), email!!, password!!)

    rule.mainClock.autoAdvance = false
    val address = origin.removePrefix("http://")
    step("Open Trip for the first time", 1800) {}
    step("Read what it can do", 1500) { press(rule.onNode(hasText("Continue"))) }
    step("Try a plan and what it costs", 2600) {
      press(rule.onNode(hasText("Continue")))
      repeat(26) { frame() }
      press(rule.onAllNodes(hasText("Cost")).onLast())
    }
    step("Everything stays on my own server", 1700) { press(rule.onNode(hasText("Continue"))) }
    step("Connect it", 1400) { press(rule.onNode(hasText("Connect your server"))) }
    step("Enter the address of my own server", 1600) {
      type(rule.onNode(hasSetTextAction()), address)
      press(rule.onNode(hasText("Continue")))
      until("The account") { has("Email") || has("Sign in") }
    }
    step("Sign in with my account", 2200) {
      type(rule.onAllNodes(hasSetTextAction()).onFirst(), email)
      type(rule.onAllNodes(hasSetTextAction())[1], password)
      repeat(8) { frame() }
      press(rule.onAllNodes(hasText("Sign in"))[1])
      until("The trips") { has("Seven days in Kyoto") }
      // The photos.
      repeat(30) { Thread.sleep(50); ShadowLooper.idleMainLooper() }
    }
    step("See all trips, the current one first", 2200) {}
    step("Open the trip", 3200) {
      press(rule.onAllNodes(hasText("Seven days in Kyoto")).onFirst())
    }
    step("Press the plus. One sheet opens", 1500) { press(described("Add")) }
    step("Write a plan the way one would say it", 3000) {
      type(described("What would you like to add?"), "Dinner today at 7:30 PM")
    }
    step("The day and the time are in their fields. Add it", 2400) {
      press(rule.onAllNodes(hasContentDescription("Add")).onLast())
    }
    step("It stands in the day, in order", 2600) { drag(-900f, 28); repeat(4) { frame() }; drag(-520f, 22) }
    step("Open it", 1900) {
      press(rule.onAllNodes(hasText("Dinner")).onFirst())
    }
    step("Change it", 1900) { press(described("Edit")) }
    step("Delete it with one tap", 2200) {
      val form = rule.onAllNodes(hasScrollAction()).onLast()
      form.performTouchInput { swipeUp() }
      repeat(20) { frame() }
      press(rule.onNode(hasText("Delete")))
    }
    step("Take the deletion back", 1900) { press(rule.onNode(hasText("Undo"))) }
    step("Go back up", 2600) { drag(1300f, 24); repeat(6) { frame() }; drag(1300f, 24) }
    step("Open what the trip costs", 2600) {
      press(rule.onAllNodes(hasText("Money")).onFirst())
    }
    step("Someone paid me back", 1900) {
      press(rule.onAllNodes(hasText("Mark as paid")).onFirst())
    }
    step("Take it back", 1900) { press(rule.onNode(hasText("Undo"))) }
    step("Go back to the plan", 1700) { press(described("Back to the plan")) }
    step("Read about an idea before giving it a day", 3200) {
      press(rule.onAllNodes(hasText("Ideas")).onFirst())
      repeat(34) { frame() }
      press(rule.onAllNodes(hasText("Walk the Philosopher’s Path")).onFirst())
    }
    step("Go back and see the trip on a map", 3000) {
      press(described("Back to the plan"))
      repeat(30) { frame() }
      for (turn in 1..14) {
        val card = rule.onAllNodes(hasContentDescription("Map of the trip")).fetchSemanticsNodes().firstOrNull()
        if (card != null && card.boundsInRoot.run { height > 0 && bottom < 1400 }) break
        drag(-900f, 14)
      }
      repeat(10) { frame() }
      press(described("Map of the trip"))
    }
    step("Look at one place", 2200) {
      press(rule.onAllNodes(hasText("Fushimi Inari Taisha")).onFirst())
    }
    step("Go back and see who comes along", 2400) {
      press(described("Back to the plan"))
      repeat(24) { frame() }
      press(rule.onNode(hasContentDescription("3 people")))
    }
    step("Bring them in with one link", 3400) {
      press(rule.onNode(hasText("Invite with a link")))
      until("The link") { has("Send link") }
    }
    val report =
      JsonObject(
        mapOf(
          "name" to JsonPrimitive("Plan a trip and share its costs"),
          "platform" to JsonPrimitive("Android"),
          "steps" to JsonArray(steps),
          "frames" to JsonArray(frames),
          "problems" to JsonArray(emptyList()),
        )
      )
    File(folder, "report.json").writeText(report.toString())
  }

  private fun described(text: String) = rule.onNode(hasContentDescription(text))

  private fun drag(by: Float, length: Int) {
    val node = rule.onAllNodes(hasScrollAction()).onFirst()
    val from = Offset(420f, 1450f)
    node.performTouchInput { down(from) }
    for (part in 1..length) {
      val t = part / length.toFloat()
      val at = from + Offset(0f, by * t * (2 - t))
      node.performTouchInput { moveTo(at) }
      finger = at
      frame()
    }
    node.performTouchInput { up() }
    finger = null
  }

  /** Puts the samples on the server, unless they are there. */
  private fun fill(server: ServerAddress, email: String, password: String) = runBlocking {
    val work = File(folder, "fill")
    val account = AccountStore(ShortVault(), File(work, "account"), "Film")
    account.signIn(server, email, password)
    val sender = RecordServer { path, method, zone, body -> account.data(path, method, zone, body) }
    val user = account.signIn.value!!.user.id
    val store = RecordStore(File(work, "records"), user, trip.directory, sender)
    store.sync()
    if (store.content.value.records.isEmpty()) {
      store.addSamples("en")
      store.sync()
    }
    // What an earlier film added.
    val plan = TripPlan.of(Trip.all(store.content.value.records).first().id, store.content.value.records)!!
    plan.stops.filter { it.title.startsWith("Dinner today") || it.title == "Dinner" }.forEach { val _ = store.remove(plan.trip, it.id) }
    store.sync()
    check(store.content.value.pending == 0) { "The server did not take the samples" }
    account.signOut()
    work.deleteRecursively()
  }
}
