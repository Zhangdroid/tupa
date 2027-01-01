package one.tupa.time

import java.time.Instant
import java.time.LocalDate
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

  fun greeting(hour: Int) = listOf("night", "morning", "afternoon", "evening")[RustCore.greeting(hour)]

  enum class Detail { None, Flight, Arrival, Offset, Stay }

  fun detail(days: Int, timedFlight: Boolean, weather: Boolean, offset: Int, stay: Boolean) =
    Detail.entries[RustCore.preview(days, timedFlight.flag(), weather.flag(), offset, stay.flag())]
}
