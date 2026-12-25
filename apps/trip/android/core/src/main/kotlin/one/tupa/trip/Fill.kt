package one.tupa.trip

import java.time.LocalDate
import java.time.LocalTime
import one.tupa.world.WorldFlight

// What a sentence fills in, for the sheet that adds everything. `src/core/fill.ts` and
// `Core/Fill.swift` do the same.

/** What can be added to a trip. */
sealed interface AddKind {
  data class Plan(val kind: StopKind) : AddKind

  data object Expense : AddKind

  data object Task : AddKind

  companion object {
    val all: List<AddKind> = StopKind.entries.map(::Plan) + Expense + Task
  }
}

/** One value of a form. */
class FormKey<V, T>(internal val get: (V) -> T, internal val set: V.(T) -> V)

/** What a sentence says, or what someone chose. */
typealias Layer<V> = Map<FormKey<V, *>, (V) -> V>

private fun <V, T> MutableMap<FormKey<V, *>, (V) -> V>.say(key: FormKey<V, T>, value: T) {
  val set = key.set
  put(key) { it.set(value) }
}

/**
 * The values of a form that a sentence can fill in. What someone chose by hand counts most, then
 * what the sentence says now, then what it said before, then what was there at first.
 */
class Layers<V>
private constructor(
  private val base: V,
  private val settled: Layer<V>,
  private val own: Layer<V>,
  private val read: Layer<V>,
) {
  constructor(base: V) : this(base, emptyMap(), emptyMap(), emptyMap())

  val values: V =
    listOf(settled, read, own).flatMap { it.values }.fold(base) { values, change -> change(values) }

  operator fun <T> get(key: FormKey<V, T>): T = key.get(values)

  /** With a choice made by hand. Fields also write back what they already show. */
  fun <T> with(key: FormKey<V, T>, value: T): Layers<V> =
    if (value == get(key)) this
    else Layers(base, settled, own + buildMap { say(key, value) }, read)

  /** With what the sentence says now. */
  fun reading(read: Layer<V>) = Layers(base, settled, own, read)

  /** Whether the sentence, and not a hand, says this now. */
  fun isRead(key: FormKey<V, *>) = key in read && key !in own

  /** Whether the sentence said this, and no hand has changed the form. */
  fun isSaid(key: FormKey<V, *>) = own.isEmpty() && (key in read || key in settled)

  /** Keeps what the sentence says when its words are about to go. */
  fun settle() = Layers(base, settled + read, own, read)

  /** A better reading of the words that are gone. Choices made by hand stay. */
  fun learn(facts: Layer<V>) = Layers(base, settled + facts, own, read)

  /** Another sentence begins, so what the one before said no longer counts. */
  fun forget() = Layers(base, emptyMap(), own, read)

  /** The sentence is newer than the choices made by hand. */
  fun giveWay() = Layers(base, settled, own - read.keys, read)
}

/** What the airports say about themselves. It counts as long as the flight has this [number]. */
data class Flown(val number: String, val flight: WorldFlight)

data class StopValues(
  val currency: String,
  val kind: StopKind = StopKind.Activity,
  /** Null while it is not decided. */
  val day: LocalDate? = null,
  val time: LocalTime? = null,
  val endTime: LocalTime? = null,
  /** Null until someone says it, see [TripPlan.usualNights]. */
  val nights: Int? = null,
  val place: String = "",
  val notes: String = "",
  val details: StopDetails = StopDetails(),
  val going: Set<String> = emptySet(),
  val price: String = "",
  val flown: Flown? = null,
) {
  companion object {
    val Kind = FormKey(StopValues::kind) { copy(kind = it) }
    val Day = FormKey(StopValues::day) { copy(day = it) }
    val Time = FormKey(StopValues::time) { copy(time = it) }
    val EndTime = FormKey(StopValues::endTime) { copy(endTime = it) }
    val Nights = FormKey(StopValues::nights) { copy(nights = it) }
    val Place = FormKey(StopValues::place) { copy(place = it) }
    val Notes = FormKey(StopValues::notes) { copy(notes = it) }
    val Going = FormKey(StopValues::going) { copy(going = it) }
    val Cost = FormKey(StopValues::price) { copy(price = it) }
    val Currency = FormKey(StopValues::currency) { copy(currency = it) }
    val Flight = FormKey(StopValues::flown) { copy(flown = it) }
    val Number = detail({ number }) { copy(number = it) }
    val Seat = detail({ seat }) { copy(seat = it) }
    val Status = detail({ status }) { copy(status = it) }
    val Confirmation = detail({ confirmation }) { copy(confirmation = it) }
    val Link = detail({ link }) { copy(link = it) }
    val Carrier = detail({ carrier }) { copy(carrier = it) }
    val Provider = detail({ provider }) { copy(provider = it) }
    val Room = detail({ room }) { copy(room = it) }

    /** Address and position of the place, which belong together. */
    val Spot =
      detail({ Triple(address, latitude, longitude) }) {
        copy(address = it.first, latitude = it.second, longitude = it.third)
      }

    private fun <T> detail(get: StopDetails.() -> T, set: StopDetails.(T) -> StopDetails) =
      FormKey<StopValues, T>({ it.details.get() }) { copy(details = details.set(it)) }
  }
}

data class ExpenseValues(
  val price: String,
  val currency: String,
  val day: LocalDate,
  val payer: String,
  val sharedBy: Set<String>,
  /** What was typed for some of them. Without it they share equally. */
  val own: Map<String, String>? = null,
) {
  /** The typed amounts, without what is empty or wrong. */
  val ownShares: Map<String, Long>?
    get() = own?.mapNotNull { (id, text) -> parseShare(text, currency)?.let { id to it } }?.toMap()

  val split: Pair<List<Share>, Long>?
    get() =
      parseAmount(price, currency)
        ?.takeIf { sharedBy.isNotEmpty() }
        ?.let { splitShares(it, sharedBy.toList(), ownShares.orEmpty()) }

  companion object {
    val Cost = FormKey(ExpenseValues::price) { copy(price = it) }
    val Currency = FormKey(ExpenseValues::currency) { copy(currency = it) }
    val Day = FormKey(ExpenseValues::day) { copy(day = it) }
    val Payer = FormKey(ExpenseValues::payer) { copy(payer = it) }
    val SharedBy = FormKey(ExpenseValues::sharedBy) { copy(sharedBy = it) }
    val Own = FormKey(ExpenseValues::own) { copy(own = it) }
  }
}

/** Whether someone wrote something else over a name, and did not only correct it. */
fun replaces(text: String, name: String): Boolean =
  name.isNotEmpty() &&
    (text.isBlank() ||
      (text.length == 1 && name.length > 2) ||
      (text.first() != name.first() && text.last() != name.last()))

/** What a sentence says about each field of the forms. */
class Filled
private constructor(
  val kind: AddKind?,
  /** What is left of the words. */
  val title: String,
  val stop: Layer<StopValues>,
  val expense: Layer<ExpenseValues>,
) {
  /** Whether the sentence says more than a name. */
  val speaks
    get() = stop.isNotEmpty() || expense.isNotEmpty()

  companion object {
    /** [before] is what this was known to be. */
    fun of(draft: Draft?, before: AddKind?): Filled {
      val stop = mutableMapOf<FormKey<StopValues, *>, (StopValues) -> StopValues>()
      val expense = mutableMapOf<FormKey<ExpenseValues, *>, (ExpenseValues) -> ExpenseValues>()
      fun both(price: Price?, day: LocalDate?, people: List<String>?) {
        price?.let {
          val text = amountText(it.minor, it.currency)
          stop.say(StopValues.Cost, text)
          stop.say(StopValues.Currency, it.currency)
          expense.say(ExpenseValues.Cost, text)
          expense.say(ExpenseValues.Currency, it.currency)
        }
        day?.let {
          stop.say(StopValues.Day, it)
          expense.say(ExpenseValues.Day, it)
        }
        people?.let {
          stop.say(StopValues.Going, it.toSet())
          expense.say(ExpenseValues.SharedBy, it.toSet())
        }
      }
      fun plan(draft: StopDraft): Filled {
        both(draft.price, draft.day, draft.people)
        draft.time?.let { stop.say(StopValues.Time, it) }
        draft.endTime?.let { stop.say(StopValues.EndTime, it) }
        draft.nights?.let { stop.say(StopValues.Nights, it) }
        draft.place?.let { stop.say(StopValues.Place, it) }
        draft.number?.let { stop.say(StopValues.Number, it) }
        draft.code?.let { stop.say(StopValues.Confirmation, it) }
        // Whoever is not sure yet names no day, so it waits among the ideas.
        if (draft.status == StopStatus.Maybe && draft.day == null && draft.time == null) {
          stop.say(StopValues.Day, null)
        } else draft.status?.let { stop.say(StopValues.Status, it) }
        // Once it is known what this is, words that say nothing about it change nothing.
        val told = before == null || (before != AddKind.Expense && draft.kind != StopKind.Activity)
        return Filled(AddKind.Plan(draft.kind).takeIf { told }, draft.title, stop, expense)
      }
      return when (draft) {
        null -> Filled(null, "", stop, expense)
        is Draft.Plan -> plan(draft.stop)
        is Draft.Idea -> plan(draft.stop)
        is Draft.Task -> Filled(AddKind.Task, draft.title, stop, expense)
        is Draft.Cost -> {
          both(draft.expense.price, draft.expense.day, draft.expense.sharedBy)
          draft.expense.payer?.let { expense.say(ExpenseValues.Payer, it) }
          Filled(AddKind.Expense, draft.expense.title, stop, expense)
        }
      }
    }
  }
}
