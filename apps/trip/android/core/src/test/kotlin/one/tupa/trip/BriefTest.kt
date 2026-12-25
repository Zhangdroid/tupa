package one.tupa.trip

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import one.tupa.messages.Messages
import one.tupa.records.RecordStore
import one.tupa.world.WeatherCondition
import one.tupa.world.WorldWeather

private val here = ZoneId.of("America/Los_Angeles")
private val weather =
  WorldWeather(
    WorldWeather.Now(9.0, WeatherCondition.PartlyCloudy, daylight = true),
    listOf(
      WorldWeather.Forecast(LocalDate.parse("2027-04-05"), 17.0, 8.0, WeatherCondition.Rain)
    ),
  )
private val kyoto = TripDestination("Kyoto", timeZone = "Asia/Tokyo", latitude = 35.0, longitude = 135.8)
private val tokyo = TripDestination("Tokyo", timeZone = "Asia/Tokyo", latitude = 35.7, longitude = 139.7)

/** The same cases as `src/core/brief.test.ts`. */
class BriefTest {
  private val store = RecordStore()
  private val details =
    TripDetails(
      destinations = listOf(kyoto, tokyo),
      startDay = LocalDate.parse("2027-04-05"),
      endDay = LocalDate.parse("2027-04-07"),
      timeZone = "Asia/Tokyo",
    )
  private val id = store.createTrip(TripInput("Spring", details), listOf("Lin")).id

  private fun say(at: String, sky: WorldWeather? = null): List<BriefLine> {
    val now = Instant.parse(at)
    return TripPlan.of(id, store.content.value.records, now)!!.brief(now, sky, here)
  }

  private fun List<BriefLine>.keys() = map { it.text }

  @Test
  fun countsDaysAndTellsTheTime() {
    val lines = say("2027-03-24T00:00:00Z")
    assertEquals(listOf("days", "timeThere", "ahead"), lines.keys())
    assertEquals(mapOf<String, Any>("place" to "Kyoto", "days" to 12), lines[0].values)
    assertEquals<Any?>(LocalTime.of(9, 0), lines[1].values["time"])
    val words = lines.map { line -> formats("en").pieces(line).joinToString("") { it.text } }
    assertEquals("Kyoto is 12 days away.", words[0])
    assertEquals("That’s 16 hours ahead of you.", words[2])
  }

  @Test
  fun addsWeatherOnlyWhenKnown() {
    val lines = say("2027-04-04T00:00:00Z", weather)
    assertEquals(listOf("tomorrow", "timeThereWeather", "arrival"), lines.keys())
    assertEquals<Any?>(9.0 to "partly", lines[1].celsius to lines[1].values["condition"])
    assertEquals<Any?>(17.0 to "rain", lines[2].celsius to lines[2].values["condition"])
  }

  @Test
  fun knowsInWhichCityEachDayIsSpent() {
    val now = Instant.parse("2027-04-01T00:00:00Z")
    fun cities() =
      TripPlan.of(id, store.content.value.records, now)!!.let { plan ->
        plan.days.take(3).map { plan.citiesOn(it.day).joinToString { city -> city.name } }
      }
    val trip = Trip.all(store.content.value.records).single()
    fun add(title: String, kind: StopKind, day: Int, hour: Int, spot: Pair<Double, Double>, until: Int? = null) =
      store.saveStop(
        trip,
        StopInput(
          title,
          kind,
          LocalDate.of(2027, 4, day),
          LocalTime.of(hour, 0),
          endDay = until?.let { LocalDate.of(2027, 4, it) },
          endTime = until?.let { LocalTime.of(11, 0) },
          details = StopDetails(latitude = spot.first, longitude = spot.second),
        ),
      )
    assertEquals(listOf("", "", ""), cities())
    add("Temple", StopKind.Activity, 5, 8, 35.01 to 135.7)
    assertEquals(listOf("Kyoto", "Kyoto", "Kyoto"), cities())
    // Nobody said where the train goes, so the day after it has no city.
    add("Train", StopKind.Train, 6, 12, 34.98 to 135.76)
    assertEquals(listOf("Kyoto", "Kyoto", ""), cities())
    add("Hotel", StopKind.Stay, 6, 16, 35.71 to 139.8, until = 8)
    assertEquals(listOf("Kyoto", "Tokyo", "Tokyo"), cities())
    // A day trip shows both, and ends where the night is.
    add("Garden", StopKind.Activity, 7, 9, 35.02 to 135.76)
    add("Dinner", StopKind.Meal, 7, 20, 35.7 to 139.7)
    assertEquals("Kyoto, Tokyo", cities()[2])
  }

  @Test
  fun greetsFromTheLastPlaceAndNamesTheNext() {
    assertEquals(listOf("hello.plain", "timeNow"), say("2027-04-06T00:00:00Z").keys())
    val trip = Trip.all(store.content.value.records).single()
    for ((title, hour, spot) in
      listOf(Triple("Temple", 8, 35.01 to 135.7), Triple("Skytree", 15, 35.71 to 139.8))) {
      store.saveStop(
        trip,
        StopInput(
          title,
          StopKind.Activity,
          LocalDate.parse("2027-04-06"),
          LocalTime.of(hour, 0),
          details = StopDetails(latitude = spot.first, longitude = spot.second),
        ),
      )
    }
    val morning = say("2027-04-06T01:00:00Z")
    assertEquals(listOf("hello.morning", "timeNow"), morning.keys())
    assertEquals<Any?>("Kyoto", morning[0].values["place"])
    val before = say("2027-04-05T01:00:00Z")
    assertEquals("nextTomorrow", before.last().text)
    assertEquals("Temple", before.last().stop?.title)
    val evening = say("2027-04-06T09:00:00Z")
    assertEquals(listOf("hello.evening", "timeNow", "free"), evening.keys())
    assertEquals<Any?>("Tokyo", evening[0].values["place"])
  }

  @Test
  fun welcomesBack() = assertEquals(listOf("after"), say("2027-04-20T00:00:00Z").keys())

  @Test
  fun writesEverySentence() {
    for (language in Messages.languages) {
      val formats = formats(language)
      for (at in listOf("2027-03-24", "2027-04-04", "2027-04-06", "2027-04-20")) {
        for (line in say(at + "T00:00:00Z", weather)) {
          val text = formats.pieces(line).joinToString("") { it.text }
          assertFalse(text.any { it in "{}<>" } || "brief." in text, "$language: $text")
        }
      }
    }
  }

  @Test
  fun names() {
    val zone = ZoneId.of("Asia/Tokyo")
    val new = LocalDate.parse("2027-01-02")
    assertEquals("Tokyo 2027", defaultTitle(listOf(tokyo, kyoto), new, zone))
    val now = Instant.parse("2026-12-22T00:00:00Z")
    assertEquals("Tokyo 2026", defaultTitle(listOf(tokyo), null, here, now))
    assertEquals("", defaultTitle(emptyList(), new, zone))
  }
}
