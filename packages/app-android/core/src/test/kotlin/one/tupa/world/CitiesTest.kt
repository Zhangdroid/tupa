package one.tupa.world

import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class CitiesTest {
  private val cities = Cities.all

  private fun first(text: String, locale: Locale = Locale.US) = cities.search(text, locale).first()

  @Test
  fun findsWhatPeopleType() {
    val kyoto = first("kyo")
    assertEquals("Kyoto", kyoto.name)
    assertEquals("Asia/Tokyo" to "JPY", kyoto.timeZone to kyoto.currency)
    assertEquals("京都", first("京都", Locale.SIMPLIFIED_CHINESE).name)
    assertEquals("São Paulo", first("sao pau").name)
    // The famous one, not a namesake.
    assertEquals("FR", first("Paris").country)
    assertEquals("US", first("Paris, KY").country)
    assertEquals(emptyList(), cities.search("k", Locale.US))
  }

  @Test
  fun knowsWherePeopleTravelTo() {
    assertEquals("Bali" to "ID", first("Bali").let { it.name to it.country })
    assertEquals("ID", first("巴厘岛", Locale.SIMPLIFIED_CHINESE).country)
    assertEquals("ID", first("バリ島", Locale.JAPAN).country)
    // The town, not the islands that only begin like it.
    assertEquals("Faro", first("Faro").name)
    // A small town that hardly anyone knows does not stand before a whole country.
    assertEquals("Italy", first("Ita").name)
    // The largest city stands in for its country.
    assertEquals("Asia/Jakarta", first("Indonesia").timeZone)
  }

  @Test
  fun knowsCitiesInTheLanguageOfTheReader() {
    for ((text, language, country) in
      listOf(
        Triple("パリ", "ja", "FR"),
        Triple("バリ島", "ja", "ID"),
        Triple("교토", "ko", "JP"),
        Triple("紐約", "zh-Hant", "US"),
        Triple("横滨", "zh-Hans", "JP"),
        Triple("München", "de", "DE"),
        Triple("Londres", "fr", "GB"),
      )) {
      val found = first(text, Locale.forLanguageTag(language))
      assertEquals(text to country, found.name to found.country)
    }
    // Whoever reads another language finds it too, in the words of that one.
    assertEquals("Munich", first("München").name)
    // A town of that name stands before a city that is only called so elsewhere.
    assertEquals("FR", first("Valence").country)
    assertEquals("DE", cities.named("Köln", Locale.US)?.country)
  }

  @Test
  fun aCountryIsAPlaceToo() {
    val japan = first("Japan")
    assertEquals("Japan" to null, japan.name to japan.detail)
    assertEquals("日本", first("日本", Locale.SIMPLIFIED_CHINESE).name)
  }

  @Test
  fun aNameOfATripMayBeAPlace() {
    assertEquals("PT", cities.named("lisbon", Locale.US)?.country)
    assertNull(cities.named("Summer with Mia", Locale.US))
  }

  @Test
  fun findsAPlaceThatHasOnlyAName() {
    val angeles = "America/Los_Angeles"
    fun latitude(name: String, country: String?, zone: String?) =
      cities.locate(name, country, zone)?.latitude?.toInt()
    assertEquals(32, latitude("San Diego, California, USA", null, angeles))
    // In Chinese it has the name of the capital of Chile.
    assertEquals(-33, latitude("圣地亚哥", "CL", null))
    assertEquals(32, latitude("圣地亚哥", "US", angeles))
    assertNull(latitude("圣地亚哥", "US", "America/New_York"))
    assertNull(latitude("Nowhere at all", null, null))
  }

  @Test
  fun aPointHasATimeZone() =
    assertEquals("America/Los_Angeles", cities.nearest(32.7, -117.2, Locale.US).timeZone)
}
