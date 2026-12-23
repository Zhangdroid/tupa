package one.tupa.world

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.account.Memory
import one.tupa.records.tupaJson
import one.tupa.time.Day
import one.tupa.time.day

/**
 * Looks things up through the person's own server. Everything here is optional to a screen: while
 * signed out, offline or on a server without a service, the answer is simply missing.
 */
class World(
  private val memory: Memory,
  /** Null looks nothing up, as for samples. */
  internal val request: Request? = null,
) {
  fun interface Request {
    suspend fun send(path: String, method: String, body: ByteArray?): ByteArray
  }

  @Serializable
  private class Services(
    val photos: Boolean = false,
    val weather: Boolean = false,
    // Older servers do not know these.
    val landmarks: Boolean = false,
    val rates: Boolean = false,
    val places: Boolean = false,
  )

  @Serializable private class Places(val items: List<WorldPlace>)

  @Serializable private class Sight(val item: WorldLandmark? = null)

  @Serializable private class Found(val items: List<WorldPhoto>)

  @Serializable
  private class RateAnswer(val days: List<Rate>) {
    @Serializable class Rate(val day: Day, val rate: Double)
  }

  @Serializable
  data class Rates(
    val start: Day,
    val end: Day,
    /** Banks add the rate of today later in the day, so an answer grows old. */
    val askedAt: Long,
    val days: Map<Day, Double>,
  )

  data class Weather(val weather: WorldWeather, val at: Instant)

  /** What was looked up so far. */
  data class Known(
    val weather: Map<Pair<Double, Double>, Weather> = emptyMap(),
    val rates: Map<String, Rates> = emptyMap(),
  ) {
    /** What is known now. What the sky did hours ago says nothing about now. */
    fun weather(latitude: Double, longitude: Double, now: Instant = Instant.now()): WorldWeather? =
      weather[latitude to longitude]
        ?.takeIf { Duration.between(it.at, now) < halfHour.multipliedBy(3) }
        ?.weather

    /** What one unit was worth on this day, or on the last day before it that has a rate. */
    fun rate(from: String, to: String, on: LocalDate): Double? {
      if (from == to) return 1.0
      val days = rates["$from/$to"]?.days ?: return null
      return (days.keys.filter { it <= on }.maxOrNull() ?: days.keys.minOrNull())?.let(days::get)
    }
  }

  private val found =
    MutableStateFlow(
      Known(
        rates =
          memory.read(RATES)?.let {
            runCatching { tupaJson.decodeFromString<Map<String, Rates>>(it) }.getOrNull()
          } ?: emptyMap()
      )
    )
  val known: StateFlow<Known> = found.asStateFlow()

  @Volatile private var services: Services? = null
  private val asking = Mutex()

  /** Kept until the app closes, also when there is nothing to say. */
  private val sights = ConcurrentHashMap<String, Sight>()

  /** Where things are that have only a name. */
  val spots = Spots(this)

  /** The answer, or null when the server does not offer this. Fails without a connection. */
  private suspend inline fun <reified T> read(
    path: String,
    crossinline offered: Services.() -> Boolean,
  ): T? {
    if (request == null) return null
    val offers =
      services
        ?: asking.withLock {
          services
            ?: tupaJson
              .decodeFromString<Services>(request.send("world", "GET", null).decodeToString())
              .also { services = it }
        }
    if (!offers.offered()) return null
    return tupaJson.decodeFromString<T>(request.send(path, "GET", null).decodeToString())
  }

  /** The answer, or null for any reason. */
  private suspend inline fun <reified T> ask(
    path: String,
    crossinline offered: Services.() -> Boolean,
  ): T? {
    return try {
      read<T>(path, offered)
    } catch (stop: CancellationException) {
      throw stop
    } catch (_: Exception) {
      null
    }
  }

  /** Photo services know places best by their English name. */
  suspend fun photos(place: String): List<WorldPhoto> {
    val name = place.trim()
    if (name.isEmpty()) return emptyList()
    return ask<Found>("world/photos?" + query(mapOf("q" to name))) { photos }?.items.orEmpty()
  }

  /** Hotels, restaurants, sights and addresses with this name, those near a point first. */
  suspend fun places(
    name: String,
    language: String,
    latitude: Double? = null,
    longitude: Double? = null,
  ): List<WorldPlace> =
    try {
      findPlaces(name, language, latitude, longitude)
    } catch (stop: CancellationException) {
      throw stop
    } catch (_: Exception) {
      emptyList()
    }

  /** The same, but it says when nobody could be asked. */
  internal suspend fun findPlaces(
    name: String,
    language: String,
    latitude: Double? = null,
    longitude: Double? = null,
  ): List<WorldPlace> {
    val words = name.trim()
    if (words.length < 2) return emptyList()
    val near =
      if (latitude == null || longitude == null) emptyMap()
      else mapOf("latitude" to "$latitude", "longitude" to "$longitude")
    val asked = query(mapOf("q" to words, "language" to language) + near)
    return read<Places>("world/places?$asked") { places }?.items.orEmpty()
  }

  /** Tells the source of the photo that someone kept it. */
  suspend fun use(photo: WorldPhoto) {
    val body = JsonObject(mapOf("id" to JsonPrimitive(photo.id))).toString().toByteArray()
    try {
      val _ = request?.send("world/photos/used", "POST", body)
    } catch (stop: CancellationException) {
      throw stop
    } catch (_: Exception) {
      // The photo is kept either way.
    }
  }

  /** A sight by its name and position. Null when nothing nearby has this name. */
  suspend fun landmark(
    name: String,
    latitude: Double,
    longitude: Double,
    language: String,
  ): WorldLandmark? {
    val asked =
      query(
        mapOf(
          "name" to name,
          "latitude" to "$latitude",
          "longitude" to "$longitude",
          "language" to language,
        )
      )
    sights[asked]?.let { return it.item }
    val sight = ask<Sight>("world/landmark?$asked") { landmarks } ?: return null
    sights[asked] = sight
    return sight.item
  }

  /** Asks again after half an hour. */
  suspend fun updateWeather(latitude: Double, longitude: Double, now: Instant = Instant.now()) {
    val key = latitude to longitude
    val last = known.value.weather[key]
    if (last != null && Duration.between(last.at, now) < halfHour) return
    val asked = query(mapOf("latitude" to "$latitude", "longitude" to "$longitude"))
    val weather = ask<WorldWeather>("world/weather?$asked") { weather } ?: return
    found.update { it.copy(weather = it.weather + (key to Weather(weather, now))) }
  }

  /** Reads the rates that are missing. What was read once also works without a connection. */
  suspend fun updateRates(needs: List<WorldRateNeed>, now: Instant = Instant.now()) {
    val today = now.day(ZoneOffset.UTC)
    for (need in needs) {
      if (need.from == need.to) continue
      // Banks rest for some days, so begin before the first one. Nobody knows the days to come.
      val end = minOf(need.end, today)
      val start = minOf(need.start, end).minusDays(8)
      val key = "${need.from}/${need.to}"
      val have = known.value.rates[key]
      if (have != null && have.start <= start && have.end >= end) {
        val age = Duration.between(Instant.ofEpochMilli(have.askedAt), now)
        if (have.end > end || age < Duration.ofHours(6)) continue
      }
      val asked =
        query(mapOf("from" to need.from, "to" to need.to, "start" to "$start", "end" to "$end"))
      val days = ask<RateAnswer>("world/rates?$asked") { rates }?.days.orEmpty()
      if (days.isEmpty()) continue
      val rates = Rates(start, end, now.toEpochMilli(), days.associate { it.day to it.rate })
      found.update { it.copy(rates = it.rates + (key to rates)) }
      memory.write(RATES, tupaJson.encodeToString(known.value.rates))
    }
  }

  private companion object {
    const val RATES = "tupa.rates"
    val halfHour: Duration = Duration.ofMinutes(30)
  }
}
