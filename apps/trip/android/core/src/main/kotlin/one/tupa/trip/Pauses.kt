package one.tupa.trip

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.hypot
import one.tupa.time.clock
import one.tupa.time.day

/**
 * What lies between a plan and those before it: the minutes that someone can use, when the plans
 * before it are over, and a plan that is still on.
 */
data class Pause(val free: Int, val from: Instant, val clash: Stop?)

/** Whoever flies is at the airport this many minutes before, so that time is not free. */
private const val AIRPORT = 120
private val evening = LocalTime.of(18, 0)
/** A plan that ends later leaves no evening. */
private val late = LocalTime.of(18, 30)
private val over = LocalTime.of(20, 0)

/** Nobody waits for a hotel to end. */
private val Stop.isOverAt
  get() = if (kind == StopKind.Stay) start else end ?: start

/** What lies between each plan and all of those before it. A long plan can outlast the next one. */
fun pauses(timed: List<Stop>): List<Pause?> {
  var last: Stop? = null
  return timed.map { stop ->
    val before = last
    if (before == null || stop.isOverAt >= before.isOverAt) last = stop
    before?.let {
      val minutes = Duration.between(it.isOverAt, stop.start).toMinutes().toInt()
      val clash = it.takeIf { minutes < 0 && stop.kind != StopKind.Stay }
      Pause(minutes - if (stop.kind == StopKind.Flight) AIRPORT else 0, it.isOverAt, clash)
    }
  }
}

/** When the free evening of a day begins, such as 18:00. Not every day has one. */
fun freeEvening(timed: List<Stop>, day: LocalDate, zone: ZoneId, now: Instant): LocalTime? {
  val last = timed.maxByOrNull { it.isOverAt } ?: return null
  if (last.kind == StopKind.Flight || last.kind == StopKind.Train) return null
  // Without an end, a plan may well take two hours.
  val open = last.end == null && last.kind != StopKind.Stay
  val end = last.isOverAt.plus(Duration.ofMinutes(if (open) 120 else 0))
  if (end.day(zone) != day || end.clock(zone) > late) return null
  val clock = now.clock(zone)
  if (now.day(zone) != day || clock <= evening) return evening
  if (clock >= over) return null
  // The next half hour.
  val half = 30 * 60L
  return Instant.ofEpochSecond((now.epochSecond + half - 1) / half * half).clock(zone)
}

/**
 * What could fill this free time: the ideas near the plan before it come first, then the others in
 * their order. Only for a free stretch or an empty day, because otherwise nobody asked.
 */
fun TripPlan.ideasFor(day: LocalDate?, time: LocalTime?): List<Idea> {
  val stops = days.find { it.day == day }?.stops.orEmpty()
  if (day == null || (time == null && stops.isNotEmpty())) return emptyList()
  val here =
    stops
      .lastOrNull { it.details.latitude != null && !it.anytime && it.start.clock(it.timeZone) <= time }
      ?.details
  return ideas
    .sortedBy { idea ->
      val (lat, lng) = here?.latitude to here?.longitude
      val there = idea.point
      if (lat == null || lng == null || there == null) Double.MAX_VALUE
      else hypot(lat - there.latitude, (lng - there.longitude) * cos(Math.toRadians(lat)))
    }
    .take(4)
}

/** The plan that someone comes from: the one before on that day, or where they slept. */
fun TripPlan.cameFrom(stop: Stop): Stop? {
  if (stop.anytime) return null
  val before = stops.lastOrNull { it.day == stop.day && !it.anytime && it.start < stop.start }
  // After a train or a taxi someone is anywhere.
  if (before != null) return before.takeUnless { it.kind in journeys }
  return stops.find {
    it.kind == StopKind.Stay && it.day < stop.day && (it.endDay ?: it.day) >= stop.day
  }
}

private val journeys = setOf(StopKind.Flight, StopKind.Train, StopKind.Transport)

/**
 * Minutes on foot between two places this many kilometers apart, in steps of five, as nobody walks
 * by the minute. Null where most people would not walk, and 0 at the same place.
 */
fun onFoot(kilometers: Double): Int? {
  // A street is longer than the line through the air. People walk 4.8 km in an hour.
  val minutes = kilometers * 1.3 * 60 / 4.8
  return when {
    minutes < 2 -> 0
    minutes > 45 -> null
    else -> ceil(minutes / 5).toInt() * 5
  }
}
