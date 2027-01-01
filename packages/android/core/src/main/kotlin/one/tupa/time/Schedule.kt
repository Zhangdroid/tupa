package one.tupa.time

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import kotlin.math.roundToInt
import one.tupa.records.RustCore

/** Supply local calendar days and native instants to the shared offline schedule. */
object Schedule {
  private fun Boolean.flag() = if (this) 1 else 0

  fun span(start: LocalDate?, end: LocalDate?, today: LocalDate): Long {
    fun civil(day: LocalDate?) =
      if (day == null) 0 else if (day.year !in 0..9999) -1
      else day.year * 10000 + day.monthValue * 100 + day.dayOfMonth
    return RustCore.span(civil(start), civil(end), civil(today))
  }

  fun next(anytime: Boolean, stay: Boolean, start: Instant, end: Instant?, now: Instant): Boolean {
    fun order(value: Instant) = value.compareTo(now).coerceIn(-1, 1)
    return RustCore.next(anytime.flag(), stay.flag(), order(start), end?.let(::order) ?: 2) == 1
  }

  data class Gap(val free: Int, val clash: Boolean)

  fun gap(seconds: Long, flight: Boolean, stay: Boolean): Gap {
    val delta = seconds.coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong()).toInt()
    val result = RustCore.gap(delta, flight.flag(), stay.flag())
    return Gap(result shr 1, (result and 1) != 0)
  }

  fun allowance(transit: Boolean, stay: Boolean, hasEnd: Boolean): Int? =
    RustCore.allowance(transit.flag(), stay.flag(), hasEnd.flag()).takeIf { it >= 0 }

  fun evening(end: LocalTime, now: LocalTime?): LocalTime? {
    val start = RustCore.evening(end.toSecondOfDay() / 60, (now?.toSecondOfDay() ?: 0) / 60)
    return if (start < 0) null else LocalTime.of(start / 60, start % 60)
  }

  fun walkingMinutes(kilometers: Double): Int? {
    if (!kilometers.isFinite() || kilometers < 0) return null
    return RustCore.walk((kilometers * 100_000).roundToInt()).takeIf { it >= 0 }
  }

  fun greeting(hour: Int) = listOf("night", "morning", "afternoon", "evening")[RustCore.greeting(hour)]

  enum class Detail { None, Flight, Arrival, Offset, Stay }

  fun detail(days: Int, timedFlight: Boolean, weather: Boolean, offset: Int, stay: Boolean) =
    Detail.entries[RustCore.preview(days, timedFlight.flag(), weather.flag(), offset, stay.flag())]
}
