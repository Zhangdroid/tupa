package one.tupa.trip

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.math.cos
import kotlin.math.hypot
import one.tupa.time.Schedule
import one.tupa.time.clock
import one.tupa.time.day

/**
 * What lies between a plan and those before it: the minutes that someone can use, when the plans
 * before it are over, and a plan that is still on.
 */
data class Pause(val free: Int, val from: Instant, val clash: Stop?)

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
      val seconds = Duration.between(it.isOverAt, stop.start).seconds
      val gap = Schedule.gap(seconds, stop.kind == StopKind.Flight, stop.kind == StopKind.Stay)
      Pause(gap.free, it.isOverAt, it.takeIf { gap.clash })
    }
  }
}

/** When the free evening of a day begins, such as 18:00. Not every day has one. */
fun freeEvening(timed: List<Stop>, day: LocalDate, zone: ZoneId, now: Instant): LocalTime? {
  val last = timed.asReversed().maxByOrNull { it.isOverAt } ?: return null
  val allowance = Schedule.allowance(
    last.kind == StopKind.Flight || last.kind == StopKind.Train,
    last.kind == StopKind.Stay,
    last.end != null,
  ) ?: return null
  val end = last.isOverAt.plus(Duration.ofMinutes(allowance.toLong()))
  val current = now.day(zone)
  if (current > day || end.day(zone) != day) return null
  return Schedule.evening(end.clock(zone), if (current == day) now.clock(zone) else null)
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
fun onFoot(kilometers: Double): Int? = Schedule.walkingMinutes(kilometers)
