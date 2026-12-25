package one.tupa.world

import java.text.Normalizer
import java.util.Locale
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.pow
import kotlinx.serialization.Serializable
import one.tupa.records.tupaJson

/** A city or a country to travel to. */
data class City(
  val name: String,
  /** Region and country in the language of the reader. */
  val detail: String?,
  /** Two letters, such as `JP`. */
  val country: String,
  val timeZone: String,
  val currency: String?,
  val latitude: Double,
  val longitude: Double,
)

private val marks = Regex("""\p{M}""")
private val commas = Regex("[,，、]")
private val han = Regex("""\p{IsHan}""")

private fun fold(text: String) =
  Normalizer.normalize(text, Normalizer.Form.NFD)
    .replace(marks, "")
    .replace("’", "")
    .replace("'", "")
    .lowercase()
    .trim()

/** The cities of the world, without a connection. The web app reads the same file. */
class Cities internal constructor(text: String) {
  @Serializable private class Head(val zones: List<String>, val currencies: Map<String, String>)

  private class Row(
    val name: String,
    val chinese: List<String>,
    val country: String,
    val region: String,
    val latitude: Double,
    val longitude: Double,
    val timeZone: String,
  ) {
    /** What is compared with typed text. */
    val keys = (listOf(name) + chinese).map(::fold)
  }

  private val head: Head
  /** The largest city first. */
  private val rows: List<Row>

  init {
    val lines = text.trimEnd().lineSequence()
    head = tupaJson.decodeFromString(lines.first())
    rows =
      lines
        .drop(1)
        .map {
          val part = it.split('\t')
          Row(
            part[0],
            part.getOrElse(6) { "" }.split('/').filter(String::isNotEmpty),
            part[1],
            part[2],
            part[3].toDouble(),
            part[4].toDouble(),
            head.zones[part[5].toInt()],
          )
        }
        .toList()
  }

  private fun Row.place(locale: Locale) =
    City(
      name = chinese.firstOrNull()?.takeIf { locale.isSimplified } ?: name,
      detail = listOf(region, countryName(country, locale)).filter { it.isNotEmpty() }.joinToString(", "),
      country = country,
      timeZone = timeZone,
      currency = head.currencies[country],
      latitude = latitude,
      longitude = longitude,
    )

  /** Countries and cities whose names begin with this text, the best known first. */
  fun search(text: String, locale: Locale, limit: Int = 6): List<City> {
    // "Kyoto, Japan" looks for Kyoto and keeps those in Japan.
    val parts = text.split(commas).map(::fold)
    val first = parts.first()
    if (first.length < (if (han in first) 1 else 2)) return emptyList()
    val within = parts.drop(1).filter { it.isNotEmpty() }
    fun Row.isInside() =
      within.all { part ->
        listOf(
            region.lowercase(),
            country.lowercase(),
            fold(countryName(country, Locale.ENGLISH)),
            fold(countryName(country, locale)),
          )
          .any { it.startsWith(part) }
      }
    val exact = mutableListOf<Row>()
    val begins = mutableListOf<Row>()
    val contains = mutableListOf<Row>()
    for (city in rows) {
      val list =
        when {
          city.keys.any { it == first } -> exact
          city.keys.any { it.startsWith(first) } -> begins
          city.keys.any { " $first" in it || "-$first" in it } -> contains
          else -> continue
        }
      if (city.isInside()) list += city
      if (exact.size + begins.size > 60) break
    }
    val countries = if (within.isEmpty()) countries(first, locale) else emptyList()
    // The largest exact match goes first. A tiny namesake elsewhere does not beat a famous city.
    val cities = exact.take(2) + begins + exact.drop(2) + contains
    val places = cities.take(limit).map { it.place(locale) }
    // Whoever writes Faro means the town and not the Faroe Islands, which only begin like it.
    val isTown =
      exact.firstOrNull()?.let { rows.indexOf(it) < WELL_KNOWN } == true && !isCountry(first, locale)
    val best = places.take(if (isTown) 1 else 0)
    return (best + countries + places.drop(best.size)).take(limit)
  }

  private fun isCountry(text: String, locale: Locale) =
    head.currencies.keys.any { code ->
      listOf(locale, Locale.ENGLISH).any { fold(countryName(code, it)) == text }
    }

  /** The city or country with exactly this name, as when the name of a trip says where it goes. */
  fun named(text: String, locale: Locale): City? {
    val name = fold(text)
    return search(text, locale, 3).find { fold(it.name) == name }
      ?: rows.find { name in it.keys }?.place(locale)
  }

  /**
   * The city that someone only wrote down, such as "San Diego, California, USA". Many names exist
   * twice, and Santiago is 圣地亚哥 as well, so what else is known must fit. Rather none than another.
   */
  fun locate(name: String, country: String?, timeZone: String?): City? {
    val first = fold(name.split(commas).first())
    return rows
      .find {
        first in it.keys &&
          (country == null || it.country == country) &&
          (timeZone == null || it.timeZone == timeZone)
      }
      ?.place(Locale.ENGLISH)
  }

  /** People also travel to a whole country. Its largest city stands in for its time and position. */
  private fun countries(text: String, locale: Locale): List<City> =
    head.currencies.keys
      .asSequence()
      .mapNotNull { code ->
        val name = countryName(code, locale)
        val fits =
          listOf(name, countryName(code, Locale.ENGLISH)).any {
            val key = fold(it)
            key == text || (text.length > 2 && key.startsWith(text))
          }
        rows
          .takeIf { fits }
          ?.find { it.country == code }
          ?.place(locale)
          ?.copy(name = name, detail = null)
      }
      .take(2)
      .toList()

  /** The closest city. It tells the time zone and the money of a point on a map. */
  fun nearest(latitude: Double, longitude: Double, locale: Locale): City {
    val narrow = cos(Math.toRadians(latitude))
    return rows
      .minBy {
        val away = abs(it.longitude - longitude)
        (it.latitude - latitude).pow(2) + (minOf(away, 360 - away) * narrow).pow(2)
      }
      .place(locale)
  }

  companion object {
    /** So many rows from the top are large cities and places that people travel to. */
    private const val WELL_KNOWN = 2500

    /** Reading takes a moment, so it waits until someone needs it. Not for the main thread. */
    val all: Cities by lazy {
      val file = checkNotNull(Cities::class.java.classLoader?.getResourceAsStream("tupa/cities.txt"))
      Cities(file.use { it.reader().readText() })
    }

    private val Locale.isSimplified
      get() = language == "zh" && script != "Hant" && country !in setOf("TW", "HK", "MO")

    fun countryName(code: String, locale: Locale): String =
      Locale.Builder().setRegion(code).build().getDisplayCountry(locale).ifEmpty { code }
  }
}
