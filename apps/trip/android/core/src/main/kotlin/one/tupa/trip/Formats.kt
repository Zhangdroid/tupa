package one.tupa.trip

import java.math.BigDecimal
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.math.pow
import kotlin.math.roundToLong
import one.tupa.messages.Messages
import one.tupa.time.Days
import one.tupa.time.day

/** The texts of Trip in one language. */
fun tripMessages(language: String) = Messages(language, "trip/messages")

/** Texts, dates, times and money the way one language writes them. */
class Formats(val days: Days) {
  val t = days.t

  fun range(trip: Trip, now: Instant = Instant.now()): String? =
    trip.details.startDay?.let {
      days.range(it, trip.details.endDay ?: it, now.day(ZoneId.systemDefault()))
    }

  fun phase(phase: Phase): String =
    when (phase) {
      is Phase.Now -> t("phase.now", "day" to phase.day, "of" to phase.of)
      is Phase.Upcoming -> t("phase.upcoming", "days" to phase.days)
      Phase.Undated -> t("phase.undated")
      Phase.Past -> t("phase.past")
    }

  /** A sentence of the greeting with its tags. */
  fun pieces(line: BriefLine): List<Messages.Piece> =
    t.pieces(
      "brief." + line.text,
      line.values.mapValues { (_, value) ->
        when (value) {
          is LocalTime -> days.clock(value)
          is LocalDate -> days.short(value)
          else -> value
        }
      },
    )

  fun duration(minutes: Int): String {
    val (hours, rest) = minutes / 60 to minutes % 60
    return when {
      hours == 0 -> t("trip.minutes", "minutes" to rest)
      rest == 0 -> t("trip.hours", "hours" to hours)
      else -> t("trip.hoursMinutes", "hours" to hours, "minutes" to rest)
    }
  }

  private fun money(minor: Long, currency: String, short: Boolean): String {
    val digits = fractionDigits(currency)
    val whole = minor % 10.0.pow(digits).roundToLong() == 0L
    val amount = BigDecimal.valueOf(minor, digits)
    return days.patterns.money(amount, currency, if (whole) 0 else digits, short, days.locale)
  }

  fun money(minor: Long, currency: String): String = money(minor, currency, short = false)

  /** For little room: a long amount is rounded, such as ¥308K. */
  fun sum(minor: Long, currency: String): String =
    money(minor, currency).takeIf { it.length <= 8 } ?: money(minor, currency, short = true)

  /** Joins names in a row. */
  val comma = if (t.language.startsWith("zh") || t.language == "ja") "、" else ", "

  /** Dates and places for a picture that already shows the name. */
  fun caption(trip: Trip): String {
    val places =
      trip.destinations.mapNotNull {
        if (trip.destinations.size > 1 || it.name !in trip.title) it.name else it.detail
      }
    return listOfNotNull(range(trip), places.joinToString(comma).ifEmpty { null })
      .joinToString(" · ")
  }

  /** Nothing when the name of the trip already says it. */
  private fun places(trip: Trip): String? {
    val names = trip.destinations.map { it.name }
    val said = names.isEmpty() || names.size == 1 && names[0] in trip.title
    return if (said) null else names.joinToString(comma)
  }

  /** Destination, dates and company. */
  fun facts(trip: Trip, people: Boolean = true): List<String> =
    listOfNotNull(
      places(trip),
      range(trip),
      t("trip.people", "count" to trip.people.size).takeIf { people && trip.people.size > 1 },
    )
}
