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
import one.tupa.time.daysUntil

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
    val weatherDays: Boolean = false,
    val landmarks: Boolean = false,
    val rates: Boolean = false,
    val places: Boolean = false,
    val flights: Boolean = false,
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

  /** Days from [start] to [end] that belong together and are asked for at once. */
  data class DaysNeed(
    val latitude: Double,
    val longitude: Double,
    val start: LocalDate,
    val end: LocalDate,
  )

  data class WeatherDays(val days: List<WorldWeatherDays.Day>, val at: Instant)

  /** What was looked up so far. */
  data class Known(
    val weather: Map<Pair<Double, Double>, Weather> = emptyMap(),
    val weatherDays: Map<DaysNeed, WeatherDays> = emptyMap(),
    val rates: Map<String, Rates> = emptyMap(),
  ) {
    /** What is known now. What the sky did hours ago says nothing about now. */
    fun weather(latitude: Double, longitude: Double, now: Instant = Instant.now()): WorldWeather? =
      weather[latitude to longitude]
        ?.takeIf { Duration.between(it.at, now) < halfHour.multipliedBy(3) }
        ?.weather

    /** The weather of the days of a trip, however far away they are. */
    fun weather(
      days: List<LocalDate>,
      latitude: Double,
      longitude: Double,
      now: Instant = Instant.now(),
    ): Map<LocalDate, WorldWeatherDays.Day> {
      val others = together(days, latitude, longitude).flatMap { weatherDays[it]?.days.orEmpty() }
      val near =
        weather(latitude, longitude, now)?.days.orEmpty().map {
          val kind = WorldWeatherDays.Kind.Forecast
          WorldWeatherDays.Day(it.day, it.high, it.low, it.condition, kind)
        }
      // A forecast knows more than what is usual.
      return (others + near).associateBy { it.day }
    }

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

  private suspend fun offers(request: Request): Services =
    services
      ?: asking.withLock {
        services
          ?: tupaJson
            .decodeFromString<Services>(request.send("world", "GET", null).decodeToString())
            .also { services = it }
      }

  /** The answer, or null when the server does not offer this. Fails without a connection. */
  private suspend inline fun <reified T> read(
    path: String,
    crossinline offered: Services.() -> Boolean,
  ): T? {
    if (request == null) return null
    if (!offers(request).offered()) return null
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

  /** Whether this server can look up flights. */
  suspend fun offersFlights(): Boolean =
    try {
      request != null && offers(request).flights
    } catch (stop: CancellationException) {
      throw stop
    } catch (_: Exception) {
      false
    }

  /** The legs of a flight, such as `NH 106`, that leave on this day. Null when nobody answered. */
  suspend fun flights(number: String, day: LocalDate): WorldFlights? =
    ask("world/flights?" + query(mapOf("number" to number, "day" to "$day"))) { flights }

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

  /** Asks again after half an hour. Returns false when nobody could be asked. */
  suspend fun updateWeather(
    latitude: Double,
    longitude: Double,
    now: Instant = Instant.now(),
  ): Boolean {
    val key = latitude to longitude
    val last = known.value.weather[key]
    if (last != null && Duration.between(last.at, now) < halfHour) return true
    val asked = query(mapOf("latitude" to "$latitude", "longitude" to "$longitude"))
    return answered {
      val weather = read<WorldWeather>("world/weather?$asked") { weather } ?: return@answered
      found.update { it.copy(weather = it.weather + (key to Weather(weather, now))) }
    }
  }

  /** Asks for the days that no forecast reaches. Returns false when nobody could be asked. */
  suspend fun updateWeather(
    days: List<LocalDate>,
    latitude: Double,
    longitude: Double,
    now: Instant = Instant.now(),
  ): Boolean {
    val today = now.day(ZoneOffset.UTC)
    // The outermost days of a forecast depend on the time zone.
    val near = today.minusDays(6)..today.plusDays(14)
    val far = together(days, latitude, longitude).filter { it.start !in near || it.end !in near }
    return far
      .filter { need ->
        val last = known.value.weatherDays[need]
        last == null || Duration.between(last.at, now) >= Duration.ofDays(1)
      }
      .all { need ->
        val asked =
          query(
            mapOf(
              "latitude" to "$latitude",
              "longitude" to "$longitude",
              "start" to "${need.start}",
              "end" to "${need.end}",
            )
          )
        answered {
          val answer =
            read<WorldWeatherDays>("world/weather/days?$asked") { weatherDays } ?: return@answered
          found.update {
            it.copy(weatherDays = it.weatherDays + (need to WeatherDays(answer.days, now)))
          }
        }
      }
  }

  /** Whether the server answered, also when it has nothing to offer. */
  private suspend inline fun answered(read: () -> Unit): Boolean =
    try {
      read()
      true
    } catch (stop: CancellationException) {
      throw stop
    } catch (_: Exception) {
      false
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

    /** The server answers for this many days at a time. */
    const val MOST_DAYS = 60

    fun together(days: List<LocalDate>, latitude: Double, longitude: Double): List<DaysNeed> =
      days.chunked(MOST_DAYS).flatMap { part ->
        // A plan far outside the dates of the trip would make the question too long.
        if (part.first().daysUntil(part.last()) < MOST_DAYS)
          listOf(DaysNeed(latitude, longitude, part.first(), part.last()))
        else part.map { DaysNeed(latitude, longitude, it, it) }
      }
  }
}
