package one.tupa.account

import java.time.DayOfWeek
import java.time.temporal.WeekFields
import java.util.Currency
import java.util.Locale
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import one.tupa.records.tupaJson

/** A small place for texts that survive the app. */
interface Memory {
  fun read(key: String): String?

  fun write(key: String, value: String)
}

/**
 * What a person chose for all of their apps. A missing choice follows the device. This app keeps a
 * copy, so choices work offline and before signing in, and [sync] brings them to the person's other
 * apps and devices. `packages/web/account/src/preferences.ts` does the same on the web.
 */
class Preferences(private val memory: Memory) {
  enum class Key(val id: String, internal val options: List<String>? = null) {
    Language("language"),
    Colors("colors", listOf("light", "dark")),
    Temperature("temperature", listOf("celsius", "fahrenheit")),
    Clock("clock", listOf("12", "24")),
    WeekStart("weekStart", listOf("monday", "saturday", "sunday")),
    HomeCurrency("currency", currencies),

    /** Photos and texts about sights, which the server looks up elsewhere. */
    Sights("sights", listOf("hidden")),

    /** Stands for the person, also in place of their photo. */
    Face("face", PersonFace.all),
  }

  @Serializable
  private data class Saved(
    val values: Map<String, String> = emptyMap(),
    /** Not on the server yet. Null inside means back to following the device. */
    val pending: Map<String, String?> = emptyMap(),
    /** Whose choices these are. */
    val owner: String? = null,
  )

  /** Sends a request as the signed-in person. `path` starts after `/v1/`. */
  fun interface Send {
    suspend fun send(path: String, method: String, body: ByteArray?): ByteArray
  }

  @Serializable private class Settings(val settings: Map<String, String?>)

  data class Choices(val values: Map<Key, String>, val isWaiting: Boolean) {
    operator fun get(key: Key) = values[key]
  }

  private val saved =
    MutableStateFlow(
      memory.read(PLACE)?.let { runCatching { tupaJson.decodeFromString<Saved>(it) }.getOrNull() }
        ?: Saved()
    )
  private val shown = MutableStateFlow(choices(saved.value))

  /** What a screen follows. */
  val choices: StateFlow<Choices> = shown.asStateFlow()
  private val line = Mutex()

  private fun choices(saved: Saved) =
    Choices(
      Key.entries.mapNotNull { key -> saved.values[key.id]?.let { key to it } }.toMap(),
      saved.pending.isNotEmpty(),
    )

  operator fun get(key: Key): String? = saved.value.values[key.id]

  /** Null follows the device. */
  operator fun set(key: Key, value: String?) {
    if (value == this[key]) return
    keep {
      it.copy(
        values = if (value == null) it.values - key.id else it.values + (key.id to value),
        pending = it.pending + (key.id to value),
      )
    }
  }

  private fun keep(change: (Saved) -> Saved) {
    synchronized(this) {
      saved.update(change)
      shown.value = choices(saved.value)
      memory.write(PLACE, tupaJson.encodeToString(Saved.serializer(), saved.value))
    }
  }

  /**
   * Sends what changed here and takes over the rest. [person] tells apart the same account on two
   * servers.
   */
  suspend fun sync(person: String, server: Send) = line.withLock { exchange(person, server) }

  private suspend fun exchange(person: String, server: Send) {
    suspend fun ask(change: Map<String, String?>): Map<String, String> {
      val body =
        if (change.isEmpty()) null
        // A null in here takes a choice away, so it has to be sent.
        else
          kotlinx.serialization.json.JsonObject(
              mapOf(
                "settings" to
                  kotlinx.serialization.json.JsonObject(
                    change.mapValues { kotlinx.serialization.json.JsonPrimitive(it.value) }
                  )
              )
            )
            .toString()
            .toByteArray()
      val answer = server.send("me/settings", if (body == null) "GET" else "PATCH", body)
      return read<Settings>(answer)
        .settings
        .mapNotNull { (key, value) -> value?.let { key to it } }
        .toMap()
    }

    val before = saved.value
    val isOwner = before.owner == person
    var sent = before.pending
    var remote: Map<String, String>
    if (isOwner) {
      remote = ask(sent)
    } else {
      remote = ask(emptyMap())
      // Choices from before the first sign-in fill the gaps. Those of someone else stay out.
      sent = if (before.owner == null) before.values - remote.keys else emptyMap()
      if (sent.isNotEmpty()) remote = ask(sent)
    }
    keep { now ->
      // A choice made while this was on its way goes next, and is not replaced now.
      val later =
        if (isOwner) now.pending.filter { (key, value) -> key !in sent || sent[key] != value }
        else emptyMap()
      val values =
        Key.entries.mapNotNull { key ->
          val value = if (key.id in later) now.values[key.id] else remote[key.id]
          // A newer app may have saved a value that this one does not know.
          value?.takeIf { key.options?.contains(it) ?: true }?.let { key.id to it }
        }
      Saved(values.toMap(), later, person)
    }
  }

  companion object {
    private const val PLACE = "tupa.preferences"

    /** The currencies that every Tupa app offers. */
    val currencies =
      listOf("AUD", "BRL", "CAD", "CHF", "CNY", "EUR", "GBP", "HKD", "INR", "JPY") +
        listOf("KRW", "MXN", "NZD", "SEK", "SGD", "THB", "TWD", "USD")
  }
}

/** Which unit a temperature is in, here and for this person. */
fun Preferences.Choices.usesFahrenheit(device: Locale): Boolean =
  this[Preferences.Key.Temperature]?.let { it == "fahrenheit" }
    ?: (device.country in listOf("US", "LR", "KY", "BS", "PW", "FM", "MH"))

/** The day that a week starts on, here and for this person. */
fun Preferences.Choices.firstDay(device: Locale): DayOfWeek =
  DayOfWeek.entries.find { it.name.equals(this[Preferences.Key.WeekStart], ignoreCase = true) }
    ?: WeekFields.of(device).firstDayOfWeek

/** What amounts start in, such as `USD`. */
fun Preferences.Choices.homeCurrency(device: Locale): String {
  val own = runCatching { Currency.getInstance(device)?.currencyCode }.getOrNull()
  return this[Preferences.Key.HomeCurrency]
    ?: own?.takeIf { it in Preferences.currencies }
    ?: "USD"
}

/**
 * What stands for a person who has no photo. `packages/web/account/src/faces.ts` has the same list for
 * the web, so everyone looks the same everywhere.
 */
object PersonFace {
  enum class Tint { Sky, Leaf, Warm, Lilac }

  val all = listOf("🐧", "🌿", "😊", "🐱", "🦊", "🐻", "🌸", "☀️", "🐨", "🦋", "🌈", "🐸")

  fun tint(face: String): Tint =
    when (face) {
      "🌿",
      "🐨",
      "🐸" -> Tint.Leaf
      "🐱",
      "🦊",
      "🐻",
      "☀️",
      "😊" -> Tint.Warm
      "🌸",
      "🦋",
      "🌈" -> Tint.Lilac
      else -> Tint.Sky
    }

  /** For someone who has not chosen yet. */
  fun first(id: String): String = all[id.codePoints().sum() % all.size]
}
