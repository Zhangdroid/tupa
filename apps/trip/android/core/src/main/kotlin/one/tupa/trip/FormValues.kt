package one.tupa.trip

import java.net.URI
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.util.Locale
import kotlin.math.abs
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.time.daysUntil
import one.tupa.world.WorldFlight

// What the forms start with, and what they save. `ios/Trip/StopFields.swift` does the same.

/** What a form has to save, or the text that says what is wrong. */
sealed interface Checked<out T> {
  data class Ready<T>(val input: T) : Checked<T>

  data class Mistake(val text: String, val example: String? = null, val amount: Price? = null) : Checked<Nothing>
}

private val wrongAmount = Checked.Mistake("error.amount", "1280")

/** The currency that costs of this trip start in. [home] is that of the person. */
fun TripPlan.currency(home: String) = trip.details.currency ?: home

fun StopValues.Companion.of(
  plan: TripPlan,
  home: String,
  day: LocalDate? = null,
  time: LocalTime? = null,
  stop: Stop? = null,
  idea: Idea? = null,
): StopValues {
  val waiting = idea?.planned
  val details = stop?.details ?: waiting?.details ?: StopDetails()
  val price = details.price
  return StopValues(
    currency = price?.currency ?: plan.currency(home),
    kind = stop?.kind ?: idea?.kind ?: StopKind.Activity,
    day = stop?.day ?: day,
    time =
      if (stop == null) waiting?.time ?: time
      else stop.start.clock(stop.timeZone).takeUnless { stop.anytime },
    endTime = if (stop == null) waiting?.endTime else stop.end?.clock(stop.endTimeZone),
    nights = stop?.let { maxOf(1, it.endDay?.let(it.day::daysUntil) ?: 1) },
    place = (stop?.place ?: waiting?.place).orEmpty(),
    notes = (stop?.notes ?: if (waiting == null) idea?.notes else waiting.notes).orEmpty(),
    details = details,
    going = (details.people ?: plan.trip.people.map { it.id }).toSet(),
    price = price?.let { amountText(it.minor, it.currency) }.orEmpty(),
  )
}

/**
 * When a plan ends that starts at another time and lasts as long as before. A stay and a flight that
 * was looked up have two clocks of their own.
 */
fun StopValues.movedEnd(next: LocalTime?): LocalTime? {
  if (time == null || endTime == null || next == null || kind == StopKind.Stay || flown != null) return endTime
  return next.plus(Duration.between(time, endTime))
}

/** What to save. [before] is the plan as it was. */
fun StopValues.input(title: String, plan: TripPlan, before: Stop? = null): Checked<StopInput> {
  if (title.isBlank()) return Checked.Mistake("error.what")
  val link = webAddress(details.link)
  if (link != null && runCatching { URI(link).host }.getOrNull().isNullOrEmpty()) {
    return Checked.Mistake("error.link")
  }
  val minor = parseAmount(price, currency)
  if (price.isNotBlank() && minor == null) return wrongAmount
  val journey = kind == StopKind.Flight || kind == StopKind.Train
  val stay = kind == StopKind.Stay
  val everyone = plan.trip.people.map { it.id }
  val saved =
    details.copy(
      link = link,
      price = minor?.let { Price(it, currency) },
      number = details.number.takeIf { journey },
      seat = details.seat.takeIf { journey },
      carrier = details.carrier.takeIf { journey },
      room = details.room.takeIf { stay },
      people = everyone.filter { it in going }.takeIf { it.isNotEmpty() && it.size < everyone.size },
    )
  // A plan that lasts longer than a day keeps its length. A shorter one ends on the next time the
  // clock shows its end, which `saveStop` works out.
  val known = before?.endDay?.let(before.day::daysUntil) ?: 0
  // A flight may land on the day before, on the other side of the Pacific.
  val flight = flown?.takeIf { kind == StopKind.Flight && it.number == details.number }?.flight
  val over =
    flight?.let { it.from.day.daysUntil(it.to.day) }
      ?: if (stay) nights ?: day?.let(plan::usualNights) else known.takeIf { it > 1 || it < 0 }
  return Checked.Ready(
    StopInput(
      title = title,
      kind = kind,
      day = day,
      time = time ?: LocalTime.of(15, 0).takeIf { stay && day != null },
      endTime = endTime ?: LocalTime.of(11, 0).takeIf { stay && day != null },
      endDay = over?.let { day?.plusDays(it.toLong()) },
      place = place,
      notes = notes,
      details = saved,
      timeZone = flight?.from?.zone,
      endTimeZone = flight?.to?.zone,
    )
  )
}

private val WorldFlight.End.zone
  get() = runCatching { ZoneId.of(timeZone) }.getOrNull()

/** The number as an airline writes it. Null when these words are not the number of a flight. */
fun flightNumber(text: String?): String? =
  text?.trim()?.uppercase(Locale.ROOT)?.takeIf { number ->
    Regex("[A-Z0-9]{2,3}[\\s-]?\\d{1,4}[A-Z]?").matches(number) && number.any { it in 'A'..'Z' }
  }

val WorldFlight.title
  get() = listOf(from, to).joinToString(" → ") { it.city ?: it.airport }

/** With what is known about the flight. [address] says where in the airport it leaves. */
fun Layers<StopValues>.fly(flight: WorldFlight, address: String?): Layers<StopValues> {
  val (from, to) = flight.from to flight.to
  val airline = flight.airline ?: get(StopValues.Carrier)
  return with(StopValues.Time, LocalTime.parse(from.time))
    .with(StopValues.EndTime, LocalTime.parse(to.time))
    .with(StopValues.Carrier, airline)
    .with(StopValues.Place, from.airport)
    .with(StopValues.Spot, Triple(address, from.latitude, from.longitude))
    .with(StopValues.Flight, Flown(get(StopValues.Number).orEmpty(), flight))
}

/** People leave out the first part of an address. */
private fun webAddress(text: String?): String? {
  val clean = text?.trim().orEmpty()
  return when {
    clean.isEmpty() -> null
    Regex("https?://.*", RegexOption.IGNORE_CASE).matches(clean) -> clean
    else -> "https://$clean"
  }
}

fun ExpenseValues.Companion.of(
  plan: TripPlan,
  home: String,
  expense: Expense? = null,
  /** The plan that cost something. */
  about: Stop? = null,
  now: Instant = Instant.now(),
  /** Money that came back and makes the expense smaller. */
  refund: Long = 0,
): ExpenseValues {
  val known = expense?.purchase
  val price = about?.details?.price
  val people = plan.trip.people
  return ExpenseValues(
    price =
      known?.let { amountText(it.totalMinor - refund, it.currency) }
        ?: price?.let { amountText(it.minor, it.currency) }.orEmpty(),
    currency = known?.currency ?: price?.currency ?: plan.currency(home),
    day = known?.day ?: about?.day ?: now.day(plan.trip.timeZone),
    payer = known?.payer ?: plan.trip.me?.id ?: people.firstOrNull()?.id.orEmpty(),
    sharedBy =
      (known?.shares?.map { it.participant } ?: about?.details?.people ?: people.map { it.id })
        .toSet(),
    own =
      known?.takeIf { isUneven(it.shares) }?.run {
        shares.associate { it.participant to amountText(it.minor, currency) }
      },
  )
}

val ExpenseValues.isReady
  get() = parseAmount(price, currency) != null && sharedBy.isNotEmpty() && (split?.second ?: 0) == 0L

/** What nobody has yet, or what is too much. */
val ExpenseValues.shareMistake: Checked.Mistake?
  get() {
    val left = split?.second ?: 0
    if (left == 0L) return null
    return Checked.Mistake(if (left > 0) "form.left" else "form.over", amount = Price(abs(left), currency))
  }

fun ExpenseValues.input(title: String): Checked<ExpenseInput> {
  val minor = parseAmount(price, currency) ?: return wrongAmount
  if (title.isBlank()) return Checked.Mistake("error.expense")
  if (sharedBy.isEmpty()) return Checked.Mistake("error.sharedBy")
  shareMistake?.let { return it }
  return Checked.Ready(ExpenseInput(title, minor, currency, day, payer, sharedBy.toList(), ownShares))
}
