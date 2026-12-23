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
import one.tupa.trip.addSamples
import org.junit.Assume.assumeNotNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** There is no key store in a test, so this one forgets. */
private class ShortVault : DeviceVault {
  private var value: DeviceSignIn? = null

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
  fun signInAndOpenATrip() {
    val origin = System.getenv("TUPA_FILM_SERVER")
    val email = System.getenv("TUPA_FILM_EMAIL")
    val password = System.getenv("TUPA_FILM_PASSWORD")
    assumeNotNull(origin, email, password)
    folder.deleteRecursively()
    folder.mkdirs()
    fill(ServerAddress(origin!!), email!!, password!!)

    rule.mainClock.autoAdvance = false
    val address = origin.removePrefix("http://")
    step("Open Trip", 1600) {}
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
    step("Read day after day", 3000) { drag(-1300f, 26); repeat(8) { frame() }; drag(-1200f, 26) }
    step("Go back to all trips", 1700) { press(rule.onNode(hasContentDescription("All trips"))) }
    step("Open the settings", 1500) { press(rule.onNode(hasContentDescription("Settings"))) }
    step("Choose dark", 1700) { press(rule.onNode(hasText("Dark"))) }
    step("Everything is dark at once", 1600) {
      press(rule.onNode(hasContentDescription("Close")))
    }
    val report =
      JsonObject(
        mapOf(
          "name" to JsonPrimitive("Sign in and see my trips"),
          "platform" to JsonPrimitive("Android"),
          "steps" to JsonArray(steps),
          "frames" to JsonArray(frames),
          "problems" to JsonArray(emptyList()),
        )
      )
    File(folder, "report.json").writeText(report.toString())
  }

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
    check(store.content.value.pending == 0) { "The server did not take the samples" }
    account.signOut()
    work.deleteRecursively()
  }
}
