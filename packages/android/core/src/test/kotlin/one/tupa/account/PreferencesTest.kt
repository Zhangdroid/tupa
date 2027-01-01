package one.tupa.account

import java.io.IOException
import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.account.Preferences.Key
import one.tupa.records.fields
import one.tupa.records.text
import one.tupa.records.tupaJson

/** Keeps settings as `/v1/me/settings` does. */
private class SettingsServer(vararg settings: Pair<String, String>) : Preferences.Send {
  val settings = settings.toMap().toMutableMap()
  var connected = true
  var during = {}

  override suspend fun send(path: String, method: String, body: ByteArray?): ByteArray {
    if (!connected) throw IOException("offline")
    assertEquals("me/settings", path)
    if (method == "PATCH") {
      val change = tupaJson.parseToJsonElement(body!!.decodeToString()).fields!!["settings"].fields
      for ((key, value) in change!!) {
        value.text?.let { settings[key] = it } ?: settings.remove(key)
      }
    }
    during()
    val values = JsonObject(settings.mapValues { JsonPrimitive(it.value) })
    return JsonObject(mapOf("settings" to values)).toString().toByteArray()
  }
}

private class Device : Memory {
  private val values = mutableMapOf<String, String>()

  override fun read(key: String) = values[key]

  override fun write(key: String, value: String) = values.set(key, value)

  fun open() = Preferences(this)
}

class PreferencesTest {
  @Test
  fun aChoiceReachesTheOtherDevices() = runBlocking {
    val server = SettingsServer()
    val phone = Device().open()
    val tablet = Device().open()
    phone.sync("me", server)
    phone[Key.Colors] = "dark"
    phone[Key.Clock] = "24"
    assertTrue(phone.choices.value.isWaiting)
    phone.sync("me", server)
    assertEquals(false, phone.choices.value.isWaiting)
    tablet.sync("me", server)
    assertEquals("dark" to "24", tablet[Key.Colors] to tablet[Key.Clock])
    tablet[Key.Colors] = null
    tablet.sync("me", server)
    phone.sync("me", server)
    assertNull(phone[Key.Colors])
    assertEquals(mapOf("clock" to "24"), server.settings.toMap())
  }

  @Test
  fun aChoiceMadeOfflineSurvivesARestart() = runBlocking {
    val server = SettingsServer()
    val device = Device()
    val before = device.open()
    before.sync("me", server)
    before[Key.HomeCurrency] = "JPY"
    server.connected = false
    assertFailsWith<IOException> { before.sync("me", server) }
    server.connected = true
    server.settings["colors"] = "light"
    val after = device.open()
    assertTrue(after[Key.HomeCurrency] == "JPY" && after.choices.value.isWaiting)
    after.sync("me", server)
    assertEquals(mapOf("colors" to "light", "currency" to "JPY"), server.settings.toMap())
    assertEquals("light", after.choices.value[Key.Colors])
  }

  @Test
  fun aChoiceMadeWhileAnotherIsOnItsWayGoesNext() = runBlocking {
    val server = SettingsServer()
    val phone = Device().open()
    phone.sync("me", server)
    phone[Key.Colors] = "dark"
    server.during = {
      phone[Key.Colors] = "light"
      phone[Key.Clock] = "12"
    }
    phone.sync("me", server)
    assertEquals("light" to "12", phone[Key.Colors] to phone[Key.Clock])
    assertTrue(phone.choices.value.isWaiting)
    server.during = {}
    phone.sync("me", server)
    assertEquals(mapOf("colors" to "light", "clock" to "12"), server.settings.toMap())
  }

  @Test
  fun choicesFillGapsButNeverMoveToSomeoneElse() = runBlocking {
    val mine = SettingsServer("colors" to "light", "trip.map" to "apple")
    val phone = Device().open()
    phone[Key.Colors] = "dark"
    phone[Key.Temperature] = "celsius"
    phone.sync("me", mine)
    assertEquals("light" to "celsius", phone[Key.Colors] to phone[Key.Temperature])
    val theirs = SettingsServer()
    phone[Key.Clock] = "24"
    phone.sync("someone else", theirs)
    assertTrue(Key.entries.all { phone[it] == null } && theirs.settings.isEmpty())
    assertEquals(
      mapOf("colors" to "light", "temperature" to "celsius", "trip.map" to "apple"),
      mine.settings.toMap(),
    )
  }

  @Test
  fun anUnknownValueIsLeftAlone() = runBlocking {
    val server = SettingsServer("colors" to "sepia", "language" to "zh-Hans", "face" to "a word")
    val phone = Device().open()
    phone.sync("me", server)
    assertNull(phone[Key.Colors])
    assertNull(phone[Key.Face])
    assertEquals("zh-Hans", phone[Key.Language])
    assertEquals("sepia", server.settings["colors"])
  }

  @Test
  fun unitsFollowTheDeviceUntilSomeoneChooses() {
    val phone = Device().open()
    assertTrue(phone.choices.value.usesFahrenheit(Locale.US))
    assertEquals("USD", phone.choices.value.homeCurrency(Locale.US))
    assertEquals("USD", phone.choices.value.homeCurrency(Locale.forLanguageTag("en-ZA")))
    phone[Key.Temperature] = "celsius"
    phone[Key.HomeCurrency] = "CNY"
    assertEquals(false, phone.choices.value.usesFahrenheit(Locale.US))
    assertEquals("CNY", phone.choices.value.homeCurrency(Locale.US))
  }

  /** `packages/web/account/src/preferences.test.ts` expects the same faces. */
  @Test
  fun everyoneHasTheSameFaceEverywhere() {
    assertEquals(PersonFace.all[97 % 12], PersonFace.first("a"))
    assertEquals(PersonFace.all[(97 + 98) % 12], PersonFace.first("ab"))
    assertEquals(PersonFace.Tint.Sky, PersonFace.tint("🐧"))
  }
}
