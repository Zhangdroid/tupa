package one.tupa.trip

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import kotlinx.serialization.Serializable
import one.tupa.records.RecordStore
import one.tupa.records.Write
import one.tupa.records.fields
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.world.WeatherCondition
import one.tupa.world.WorldLandmark
import one.tupa.world.WorldPhoto
import one.tupa.world.WorldWeather
import one.tupa.world.WorldWeatherDays

@Serializable
private class Sample(
  val title: String,
  val destination: String,
  val scene: SceneChoice,
  val photo: WorldPhoto? = null,
  /** The rest of the first destination, which a person would pick from the suggestions. */
  val place: TripDestination,
  /** Where the trip goes after that. */
  val more: List<TripDestination> = emptyList(),
  val timeZone: String,
  val currency: String,
  val budgetMinor: Long? = null,
  /** Days from today. Missing leaves the trip without dates. */
  val starts: Long? = null,
  val length: Long = 1,
  val people: List<String>,
  val plans: List<Plan> = emptyList(),
  val ideas: List<Idea> = emptyList(),
  val tasks: List<Item> = emptyList(),
  val purchases: List<Bill> = emptyList(),
) {
  @Serializable
  class Plan(
    val day: Long,
    val time: String? = null,
    val endTime: String? = null,
    val kind: StopKind,
    val title: String,
    val place: String? = null,
    val notes: String? = null,
    val address: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val number: String? = null,
    val seat: String? = null,
    val confirmation: String? = null,
    val status: StopStatus? = null,
    val link: String? = null,
    val timeZone: String? = null,
    val endTimeZone: String? = null,
    /** How long a stay lasts. */
    val nights: Long? = null,
    /** Positions in [people]. */
    val who: List<Int>? = null,
  )

  @Serializable class Idea(val kind: StopKind, val name: String, val notes: String? = null)

  @Serializable class Item(val title: String, val done: Boolean)

  @Serializable
  class Bill(
    val day: Long,
    val title: String,
    val minor: Long,
    val payer: Int,
    val sharedBy: List<Int>,
  )
}

private fun Sample.Plan.input(first: LocalDate, people: List<Person>) =
  StopInput(
    title = title,
    kind = kind,
    day = first.plusDays(day),
    time = time?.let(LocalTime::parse),
    endTime = endTime?.let(LocalTime::parse),
    endDay = nights?.let { first.plusDays(day + it) },
    place = place,
    notes = notes,
    details =
      StopDetails(
        address = address,
        latitude = latitude,
        longitude = longitude,
        status = status,
        confirmation = confirmation,
        link = link,
        number = number,
        seat = seat,
        people = who?.map { people[it].id },
      ),
    timeZone = timeZone?.let(ZoneId::of),
    endTimeZone = endTimeZone?.let(ZoneId::of),
  )

private fun known(language: String) = if (language == "zh-Hans") language else "en"

/** Fills an empty store with example trips around today's date. */
fun RecordStore.addSamples(language: String, now: Instant = Instant.now()) {
  for (sample in resource<List<Sample>>("samples." + known(language))) {
    val first = sample.starts?.let { now.day(ZoneId.of(sample.timeZone)).plusDays(it) }
    val details =
      TripDetails(
        destination = sample.destination,
        destinations =
          (listOf(sample.place) + sample.more).map {
            it.copy(timeZone = sample.timeZone, currency = sample.currency)
          },
        startDay = first,
        endDay = first?.plusDays(sample.length - 1),
        timeZone = sample.timeZone,
        currency = sample.currency,
        budgetMinor = sample.budgetMinor,
      )
    val input = TripInput(sample.title, details, sample.scene, sample.photo, sample = true)
    val id = createTrip(input, sample.people).id
    val trip = plan(id, content.value, now)!!.trip
    val extras =
      sample.ideas.map { Write.Create("tupa.place", json(it).fields!!) } +
        sample.tasks.map { Write.Create("tupa.task", json(it).fields!!) }
    if (extras.isNotEmpty()) write(trip.zoneId, extras)
    if (first == null) continue
    for (plan in sample.plans) saveStop(trip, plan.input(first, trip.people))
    for (bill in sample.purchases) {
      saveExpense(
        trip,
        ExpenseInput(
          title = bill.title,
          minor = bill.minor,
          currency = sample.currency,
          day = first.plusDays(bill.day),
          payer = trip.people[bill.payer].id,
          sharedBy = bill.sharedBy.map { trip.people[it].id },
        ),
      )
    }
  }
}

private val englishSights by lazy { resource<Map<String, WorldLandmark>>("sights.en") }
private val chineseSights by lazy { resource<Map<String, WorldLandmark>>("sights.zh-Hans") }

/** What is known of a sight in the samples, which look nothing up. */
fun sampleSight(title: String, language: String): WorldLandmark? =
  (if (language == "zh-Hans") chineseSights else englishSights)[title]

/** Made-up weather of any day. Days that no forecast reaches say what is usual. */
fun sampleDay(
  day: LocalDate,
  country: String?,
  now: Instant = Instant.now(),
): WorldWeatherDays.Day? {
  val weather = sampleWeather(country, now) ?: return null
  weather.days
    .find { it.day == day }
    ?.let {
      val kind = WorldWeatherDays.Kind.Forecast
      return WorldWeatherDays.Day(day, it.high, it.low, it.condition, kind)
    }
  val past = day < now.day(ZoneOffset.UTC)
  // It changes a little from day to day.
  val turn = day.dayOfMonth % 4
  val high = weather.now.temperature + turn / (if (past) 1.0 else 2.0)
  val condition =
    when {
      turn == 1 -> WeatherCondition.PartlyCloudy
      turn == 3 && past -> WeatherCondition.Cloudy
      else -> weather.now.condition
    }
  val kind = if (past) WorldWeatherDays.Kind.Measured else WorldWeatherDays.Kind.Usual
  return WorldWeatherDays.Day(day, high, high - 7, condition, kind)
}

/** Made-up weather, so that the samples show what a signed-in trip would. */
fun sampleWeather(country: String?, now: Instant = Instant.now()): WorldWeather? {
  val (temperature, condition, name) =
    when (country) {
      "JP" -> Triple(9.0, WeatherCondition.PartlyCloudy, "Asia/Tokyo")
      "PT" -> Triple(16.0, WeatherCondition.Clear, "Europe/Lisbon")
      "MA" -> Triple(27.0, WeatherCondition.Clear, "Africa/Casablanca")
      "IS" -> Triple(1.0, WeatherCondition.Snow, "Atlantic/Reykjavik")
      else -> return null
    }
  val zone = ZoneId.of(name)
  val skies =
    listOf(
      Triple(WeatherCondition.Clear, 11.0, 3.0),
      Triple(WeatherCondition.PartlyCloudy, 9.0, 2.0),
      Triple(WeatherCondition.Rain, 7.0, 4.0),
      Triple(WeatherCondition.Clear, 12.0, 3.0),
      Triple(WeatherCondition.Snow, 2.0, -3.0),
      Triple(WeatherCondition.Cloudy, 6.0, 1.0),
      Triple(WeatherCondition.Fog, 8.0, 2.0),
    )
  return WorldWeather(
    now = WorldWeather.Now(temperature, condition, now.clock(zone).hour in 7..17),
    // Only the trip under way has a forecast that reaches its days.
    days =
      if (country != "JP") emptyList()
      else
        skies.mapIndexed { index, (sky, high, low) ->
          WorldWeather.Forecast(now.day(zone).plusDays(index - 1L), high, low, sky)
        },
  )
}
