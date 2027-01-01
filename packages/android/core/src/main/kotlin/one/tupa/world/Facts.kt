package one.tupa.world

import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import one.tupa.time.Day

// Facts about the world outside a person's records. The shapes are those of
// `packages/typescript/schemas/src/world.ts`.

internal fun query(values: Map<String, String>): String =
  // A plus sign means a space to the server, so spaces are written the other way.
  values.toSortedMap().entries.joinToString("&") { (key, value) ->
    URLEncoder.encode(key, "UTF-8") + "=" + URLEncoder.encode(value, "UTF-8").replace("+", "%20")
  }

/**
 * A photo and whom to thank for it. Keep it with the record that shows it, so that it is searched
 * for only once.
 */
@Serializable
data class WorldPhoto(
  val id: String,
  val url: String,
  val width: Int,
  val height: Int,
  /** Stands in while the picture loads. */
  val color: String,
  val alt: String? = null,
  val author: String,
  val authorUrl: String,
  val source: String,
  val sourceUrl: String,
) {
  /** An address for this width. The source keeps its own parameters, which count views. */
  fun address(width: Int): String {
    val address = runCatching { URI(url) }.getOrNull()
    if (address?.host != "images.unsplash.com") return url
    val size = mapOf("w" to "$width", "q" to "75", "fm" to "jpg", "fit" to "max")
    val own =
      address.rawQuery.orEmpty().split("&").filter { it.isNotEmpty() }.associate {
        val (key, value) = (it.split("=", limit = 2) + "").map { URLDecoder.decode(it, "UTF-8") }
        key to value
      }
    return url.substringBefore("?") + "?" + query(own + size)
  }
}

/** The best match that also fills a wide window. A tall screen can cut any photo to size. */
val List<WorldPhoto>.widest: WorldPhoto?
  get() = firstOrNull { it.width >= it.height } ?: firstOrNull()

/** What a sight looks like and a few lines about it. */
@Serializable
data class WorldLandmark(val photo: Photo? = null, val summary: Summary? = null) {
  @Serializable
  data class Photo(
    val url: String,
    val smallUrl: String,
    val width: Int,
    val height: Int,
    val author: String,
    val license: String,
    val licenseUrl: String,
    val sourceUrl: String,
  )

  @Serializable data class Summary(val text: String, val url: String)
}

@Serializable
enum class WeatherCondition(val id: String) {
  @SerialName("clear") Clear("clear"),
  @SerialName("partly-cloudy") PartlyCloudy("partly-cloudy"),
  @SerialName("cloudy") Cloudy("cloudy"),
  @SerialName("fog") Fog("fog"),
  @SerialName("drizzle") Drizzle("drizzle"),
  @SerialName("rain") Rain("rain"),
  @SerialName("snow") Snow("snow"),
  @SerialName("thunder") Thunder("thunder"),
}

/** Temperatures are in degrees Celsius. */
@Serializable
data class WorldWeather(
  val now: Now,
  /** Days of the place itself. */
  val days: List<Forecast> = emptyList(),
) {
  @Serializable
  data class Now(val temperature: Double, val condition: WeatherCondition, val daylight: Boolean)

  @Serializable
  data class Forecast(
    val day: Day,
    val high: Double,
    val low: Double,
    val condition: WeatherCondition,
  )
}

/** Days that a forecast does not reach. */
@Serializable
data class WorldWeatherDays(val days: List<Day>) {
  @Serializable
  enum class Kind {
    @SerialName("forecast") Forecast,
    /** How a day was. */
    @SerialName("measured") Measured,
    /** What the last years brought at this time of the year. Never show it as a forecast. */
    @SerialName("usual") Usual,
  }

  @Serializable
  data class Day(
    val day: one.tupa.time.Day,
    val high: Double,
    val low: Double,
    val condition: WeatherCondition,
    val kind: Kind,
  )
}

/** Somewhere that the map service of the server knows. */
@Serializable
data class WorldPlace(
  val name: String,
  /** The address or region, in one line. */
  val detail: String? = null,
  val latitude: Double,
  val longitude: Double,
)

/** A currency to know in another one, for the days from [start] to [end]. */
data class WorldRateNeed(val from: String, val to: String, val start: Day, val end: Day)

/** From -1, freezing, to 1, very hot. From 18 to 25 degrees is neither. */
fun warmth(celsius: Double): Double =
  when {
    celsius < 18 -> -min(1.0, (18 - celsius) / 16)
    celsius >= 26 -> min(1.0, (celsius - 22) / 10)
    else -> 0.0
  }

/** In the unit that a person chose for all of their apps, see `usesFahrenheit`. */
fun degreesText(celsius: Double, fahrenheit: Boolean): String {
  val value = (if (fahrenheit) celsius * 9 / 5 + 32 else celsius).roundToInt()
  return (if (value < 0) "−" else "") + "${abs(value)}°"
}

/** One leg of a flight. Days and times are those of each airport. */
@Serializable
data class WorldFlight(val number: String, val airline: String? = null, val from: End, val to: End) {
  @Serializable
  data class End(
    val airport: String,
    /** Such as `HND`. */
    val code: String? = null,
    val city: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val timeZone: String,
    val day: Day,
    /** Such as `09:35`. */
    val time: String,
    val terminal: String? = null,
  )
}

/** Several legs when one number has several that day. None when there is no such flight. */
@Serializable
data class WorldFlights(val items: List<WorldFlight>, val source: String, val sourceUrl: String)
