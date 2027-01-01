package one.tupa.time

import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import one.tupa.records.RustCore

private val instants =
  DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)

/** Reads what a record holds. Null if it is not an instant. */
fun instantOf(text: String?): Instant? =
  try {
    text?.let { java.time.OffsetDateTime.parse(it).toInstant() }
  } catch (_: DateTimeException) {
    null
  }

/** As records hold it, such as `2027-04-06T00:00:00.000Z`. */
val Instant.written: String
  get() = instants.format(this)

fun dayOf(text: String?): LocalDate? =
  try {
    text?.let(LocalDate::parse)
  } catch (_: DateTimeException) {
    null
  }

fun zoneOf(name: String?): ZoneId? =
  try {
    name?.let(ZoneId::of)
  } catch (_: DateTimeException) {
    null
  }

fun Instant.day(zone: ZoneId): LocalDate = atZone(zone).toLocalDate()

/** Hours and minutes on the wall in [zone]. */
fun Instant.clock(zone: ZoneId): LocalTime =
  atZone(zone).toLocalTime().truncatedTo(ChronoUnit.MINUTES)

/**
 * The instant a wall clock in [zone] shows this day and time. When clocks go forward, a time that
 * never happens moves to the first one that does. When they go back, the earlier one is used.
 */
fun LocalDate.at(clock: LocalTime, zone: ZoneId): Instant {
  val wall = atTime(clock)
  val change = zone.rules.getTransition(wall)
  if (change != null && change.isGap) return change.instant
  return wall.atZone(zone).toInstant()
}

fun LocalDate.daysUntil(other: LocalDate): Int = ChronoUnit.DAYS.between(this, other).toInt()

fun LocalDate.through(last: LocalDate): List<LocalDate> =
  (0..maxOf(0, daysUntil(last))).map { plusDays(it.toLong()) }

/** A typed date must be exact, even though a monthly recurrence may clamp to month end. */
fun calendarDay(year: Int, month: Int, day: Int): LocalDate? {
  val value = RustCore.date(year, month, day, 0)
  if (value == 0 || value % 100 != day) return null
  return LocalDate.of(year, month, day)
}
