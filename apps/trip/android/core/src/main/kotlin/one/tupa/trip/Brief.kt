package one.tupa.trip

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt
import one.tupa.time.daysUntil
import one.tupa.time.Schedule
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.world.WeatherCondition
import one.tupa.world.WorldWeather

/**
 * One sentence. [text] is a message under `brief`, with what fills it: a text, a number, a
 * [LocalTime] or a [LocalDate].
 */
data class BriefLine(
  val text: String,
  val values: Map<String, Any> = emptyMap(),
  val celsius: Double? = null,
  val sky: Sky? = null,
  /** What the sentence talks about. It can be opened. */
  val stop: Stop? = null,
) {
  /** Null is an unknown sky. The time of day still shows. */
  data class Sky(val condition: WeatherCondition?, val daylight: Boolean)
}

/** What a trip is called when nobody named it: its first destination and the year, "Kyoto 2027". */
fun defaultTitle(
  destinations: List<TripDestination>,
  startDay: LocalDate?,
  zone: ZoneId,
  now: Instant = Instant.now(),
): String {
  val first = destinations.firstOrNull()?.name.orEmpty().trim()
  return if (first.isEmpty()) "" else "$first ${(startDay ?: now.day(zone)).year}"
}

/** Where the person is: the only destination, or the one closest to the last plan with a place. */
fun TripPlan.whereabouts(now: Instant = Instant.now()): TripDestination? {
  val places = trip.destinations
  if (places.size < 2 || trip.phase !is Phase.Now) return places.firstOrNull()
  val last =
    stops
      .findLast { it.start <= now && it.details.latitude != null && it.details.longitude != null }
      ?.details ?: return null
  return places.minBy {
    if (it.latitude == null || it.longitude == null) Double.MAX_VALUE
    else hypot(it.latitude - last.latitude!!, it.longitude - last.longitude!!)
  }
}

/** On the way, so its position says where it begins and not where the day goes on. */
private fun Stop.travels() = kind in setOf(StopKind.Flight, StopKind.Train, StopKind.Transport)

/**
 * The cities of one day of a trip through several, in the order of its plans, so an excursion shows
 * as well. The last one is where the day ends: at its last plan after a journey, or where the night
 * is. A day without either stays where the one before it was. Empty when that cannot be told,
 * because a wrong city is worse than none. It follows `web/core/brief.ts`.
 */
fun TripPlan.citiesOn(day: LocalDate): List<TripDestination> {
  val places = trip.destinations
  if (places.size < 2) return emptyList()
  fun city(stop: Stop): TripDestination? {
    val latitude = stop.details.latitude ?: return null
    val longitude = stop.details.longitude ?: return null
    if (stop.travels()) return null
    fun away(one: TripDestination) =
      if (one.latitude == null || one.longitude == null) Double.MAX_VALUE
      else hypot(one.latitude - latitude, one.longitude - longitude)
    // About 150 kilometers. Whatever lies further away is no part of any of them.
    return places.minBy(::away).takeIf { away(it) < 1.5 }
  }
  var last: TripDestination? = null
  for (date in days) {
    if (date.day > day) break
    val moved = date.stops.indexOfLast { it.travels() }
    val beds =
      stops.filter {
        it.kind == StopKind.Stay && it.day <= date.day && (it.endDay ?: it.day) > date.day
      }
    val here =
      date.stops.drop(moved + 1).mapNotNull(::city).lastOrNull()
        ?: beds.mapNotNull(::city).lastOrNull()
    if (date.day == day) {
      val seen = date.stops.mapNotNull(::city)
      val end = here ?: seen.lastOrNull() ?: last ?: return emptyList()
      return seen.filter { it != end }.distinct() + end
    }
    last = here ?: last.takeIf { moved < 0 }
  }
  return emptyList()
}

/**
 * What a friend would say about this trip right now, in at most three sentences. Every one of them
 * is true at this moment. A fact that is not known, such as the weather, is left out. It follows
 * `web/core/brief.ts`.
 */
fun TripPlan.brief(
  now: Instant = Instant.now(),
  weather: WorldWeather? = null,
  zone: ZoneId = ZoneId.systemDefault(),
): List<BriefLine> {
  val place = trip.destinations.firstOrNull()?.name ?: trip.title
  val time = now.clock(trip.timeZone)
  // A choice in a message has no hyphen.
  fun word(condition: WeatherCondition) = condition.id.substringBefore("-")
  fun clock(text: String, vararg values: Pair<String, Any>) =
    BriefLine(
      text = text + if (weather == null) "" else "Weather",
      values =
        values.toMap() +
          ("time" to time) +
          listOfNotNull(weather?.let { "condition" to word(it.now.condition) }),
      celsius = weather?.now?.temperature,
      sky = BriefLine.Sky(weather?.now?.condition, weather?.now?.daylight ?: (time.hour in 6..18)),
    )

  when (val phase = trip.phase) {
    Phase.Undated -> return listOf(clock("timeIn", "place" to place))

    Phase.Past -> {
      val first = trip.details.startDay ?: LocalDate.MIN
      val last = trip.details.endDay ?: first
      val after = BriefLine("after", mapOf("place" to place))
      if (stops.isEmpty()) return listOf(after)
      val count = days.count { it.day in first..last }
      // Weeks later nobody is just coming back.
      val isBack = last.daysUntil(now.day(trip.timeZone)) <= 14
      return listOfNotNull(after.takeIf { isBack }, BriefLine("afterCount", mapOf("days" to count, "plans" to stops.size)))
    }

    is Phase.Upcoming -> {
      val left = phase.days
      val first =
        BriefLine(
          if (left == 1) "tomorrow" else "days",
          mapOf("place" to place, "days" to left),
        )
      fun offset(zone: ZoneId) = zone.rules.getOffset(now).totalSeconds
      val ahead = offset(trip.timeZone) - offset(zone)
      val flight = stops.find { it.kind == StopKind.Flight && it.start > now }
      val arrival = weather?.days?.find { it.day == trip.details.startDay }
      val stay = stops.find { it.kind == StopKind.Stay }
      val detail = Schedule.detail(left, flight?.anytime == false, arrival != null, ahead, stay != null)
      val last =
        when {
          detail == Schedule.Detail.Flight && flight != null ->
            BriefLine(
              "flight",
              mapOf("time" to flight.start.clock(flight.timeZone)),
              stop = flight,
            )
          detail == Schedule.Detail.Arrival && arrival != null ->
            BriefLine(
              "arrival",
              mapOf("condition" to word(arrival.condition)),
              celsius = arrival.high,
              sky = BriefLine.Sky(arrival.condition, daylight = true),
            )
          detail == Schedule.Detail.Offset -> {
            val hours = (abs(ahead) / 360.0).roundToInt() / 10.0
            BriefLine(if (ahead > 0) "ahead" else "behind", mapOf("hours" to hours))
          }
          detail == Schedule.Detail.Stay && stay != null ->
            BriefLine("stay", mapOf("title" to (stay.place ?: stay.title)), stop = stay)
          else -> null
        }
      return listOfNotNull(first, clock("timeThere"), last)
    }

    is Phase.Now -> {
      // With several places and no clue which one, the greeting names none.
      val here =
        whereabouts(now)?.name ?: trip.title.takeIf { trip.destinations.isEmpty() }
      val greeting =
        if (here == null) BriefLine("hello.plain")
        else BriefLine("hello." + Schedule.greeting(time.hour), mapOf("place" to here))
      if (next == null) {
        val free = BriefLine("free").takeIf { stops.isNotEmpty() }
        return listOfNotNull(greeting, clock("timeNow"), free)
      }
      val today = now.day(trip.timeZone)
      // Today stands right below and opens it into a card, so it is not said twice.
      if (next.day == today) return listOf(greeting, clock("timeNow"))
      val text =
        when {
          next.start <= now -> "nextNow"
          next.day == today.plusDays(1) -> "nextTomorrow"
          else -> "nextLater"
        }
      val values =
        mapOf(
          "title" to next.title,
          "time" to next.start.clock(next.timeZone),
          "day" to next.day,
        )
      return listOf(greeting, clock("timeNow"), BriefLine(text, values, stop = next))
    }
  }
}
