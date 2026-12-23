package one.tupa.trip

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.records.NewRecord
import one.tupa.records.Payload

import one.tupa.records.RecordStore
import one.tupa.records.Write
import one.tupa.records.fields
import one.tupa.time.at
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.time.daysUntil
import one.tupa.time.written
import one.tupa.world.WorldPhoto

/** A record leaves out what is not known. */
internal fun filled(text: String?): JsonElement? =
  text?.trim()?.ifEmpty { null }?.let(::JsonPrimitive)

private fun payload(vararg values: Pair<String, JsonElement?>) = known(values.toMap())

private fun known(values: Map<String, JsonElement?>) =
  JsonObject(
    buildMap { for ((key, value) in values) if (value != null) put(key, value) }
  )

data class TripInput(
  val title: String,
  val details: TripDetails = TripDetails(),
  val scene: SceneChoice = SceneChoice.Arch,
  /** Null takes the photo away. */
  val photo: WorldPhoto? = null,
  /** The person wants the drawing. Without it, a trip that has no photo gets one later. */
  val drawn: Boolean = false,
  /** A new picture of the person's own. It takes the place of [photo]. */
  val own: OwnPicture? = null,
  /** The own picture that the trip already has stays. */
  val keepsOwn: Boolean = false,
  /** Marks an example, so that it can be taken out again. */
  val sample: Boolean = false,
) {
  class OwnPicture(val file: ByteArray, val cover: TripCover)

  internal fun payload(over: Payload = Payload(emptyMap())): Payload =
    payload(
      "title" to JsonPrimitive(title.trim()),
      "scene" to JsonPrimitive(scene.id),
      // Fields that this version does not know stay.
      "tripV1" to known(over + details.payload),
      "cover" to own?.let { json(it.cover) },
      "photo" to photo?.takeIf { own == null && !keepsOwn }?.let { json(it) },
      "drawn" to JsonPrimitive(true).takeIf { drawn && own == null && !keepsOwn },
      "sample" to JsonPrimitive(true).takeIf { sample },
    )
}

data class StopInput(
  val title: String,
  val kind: StopKind,
  /** No day keeps it as an idea. */
  val day: LocalDate? = null,
  /** No time means some time that day. */
  val time: LocalTime? = null,
  val endTime: LocalTime? = null,
  /** For a stay or an overnight journey. */
  val endDay: LocalDate? = null,
  val place: String? = null,
  val notes: String? = null,
  /** Null keeps what was saved before. */
  val details: StopDetails? = null,
  /** Null is the zone from before, or that of the trip. */
  val timeZone: ZoneId? = null,
  /** Where it ends, when that is another zone. */
  val endTimeZone: ZoneId? = null,
)

data class ExpenseInput(
  val title: String,
  val minor: Long,
  val currency: String,
  val day: LocalDate,
  val payer: String,
  val sharedBy: List<String>,
)

/** What a trip should know about the person who uses the app. */
class OwnLook(
  val member: String,
  val name: String,
  val face: String,
  /** It comes before the face. */
  val photo: ByteArray? = null,
)

/** Takes back a change. */
typealias Undo = () -> Unit

// The changes that screens make. Each one is saved completely or not at all.

/** Every trip of the person, their own and those they were invited to. */
fun RecordStore.trips(content: RecordStore.Content, now: Instant = Instant.now()): List<Trip> =
  Trip.all(content.records, now, Viewer(account, content.joined))

fun RecordStore.plan(
  id: String,
  content: RecordStore.Content,
  now: Instant = Instant.now(),
): TripPlan? = TripPlan.of(id, content.records, now, Viewer(account, content.joined))

fun RecordStore.createTrip(input: TripInput, people: List<String>): RecordStore.Created =
  createZone(
    "Trip",
    NewRecord("tupa.trip", input.payload(), file = input.own?.file),
    people.map { NewRecord("tupa.participant", payload("name" to JsonPrimitive(it.trim()))) },
  )

/** Keeps the wall clock, not the elapsed hours, when a plan crosses a clock change. */
private fun shifted(time: Instant, zone: ZoneId, days: Int) =
  JsonPrimitive(time.day(zone).plusDays(days.toLong()).at(time.clock(zone), zone).written)

private fun Stop.moved(days: Int) =
  payload(
    "start" to shifted(start, timeZone, days),
    "end" to end?.let { shifted(it, endTimeZone, days) },
  )

/**
 * Moving the start moves every plan with it, because people shift a whole trip far more often than
 * they shorten its beginning.
 */
fun RecordStore.updateTrip(plan: TripPlan, input: TripInput) {
  val before = plan.trip.record.payload
  val after = input.payload(before["tripV1"].fields ?: Payload(emptyMap()))
  // Only one of them stands behind a trip.
  val looks = listOf("photo", "drawn") + if (input.keepsOwn) emptyList() else listOf("cover", "assetId")
  val header =
    Write.Update(
      plan.trip.id,
      after,
      unset = looks.filter { it in before && it !in after },
      file = input.own?.file,
    )
  val (from, to) = plan.trip.details.startDay to input.details.startDay
  val shift = if (from == null || to == null) 0 else from.daysUntil(to)
  val moves = if (shift == 0) emptyList() else plan.stops.map { Write.Update(it.id, it.moved(shift)) }
  write(plan.trip.zoneId, listOf(header) + moves)
}

/** Gives a photo to a trip that came without one. */
fun RecordStore.dress(trip: Trip, photo: WorldPhoto) {
  write(trip.zoneId, listOf(Write.Update(trip.id, payload("photo" to json(photo)))))
}

/**
 * Chooses the currency to settle in, or none for each on its own. The rates that someone typed
 * belong to one currency.
 */
fun RecordStore.settle(trip: Trip, currency: String?, rates: Map<String, Double> = emptyMap()) {
  val details =
    trip.record.payload["tripV1"].fields.orEmpty() +
      mapOf(
        "settleCurrency" to currency?.let(::JsonPrimitive),
        "rates" to rates.takeIf { currency != null && it.isNotEmpty() }?.let { json(it) },
      )
  write(trip.zoneId, listOf(Write.Update(trip.id, payload("tripV1" to known(details)))))
}

fun RecordStore.addPeople(trip: Trip, names: List<String>) {
  val people = names.mapNotNull(::filled)
  if (people.isEmpty()) return
  write(trip.zoneId, people.map { Write.Create("tupa.participant", payload("name" to it)) })
}

/**
 * Removes the trip. Money keeps its history: the server refuses to delete a payment, the expense it
 * settled, or a person in that expense. Those stay behind unseen, because nothing shows them
 * without the trip.
 */
fun RecordStore.removeTrip(plan: TripPlan): Undo {
  val (kept, free) = plan.expenses.partition { it.locked }
  val needed =
    kept.flatMap { it.purchase.contributions + it.purchase.shares }.map { it.participant }.toSet()
  // Expenses go before the people in them. The trip itself goes last, so an interruption leaves
  // something to delete again.
  val ids =
    free.map { it.id } +
      plan.stops.map { it.id } +
      plan.ideas.map { it.id } +
      plan.tasks.map { it.id } +
      plan.trip.people.map { it.id }.filter { it !in needed } +
      plan.trip.id
  val zone = plan.trip.zoneId
  write(zone, ids.map { Write.Remove(it) })
  return { write(zone, ids.reversed().map { Write.Restore(it) }) }
}

/**
 * Saves a plan or an idea. Giving an idea a day turns it into a plan, and the other way round.
 * Returns the id of a new plan.
 */
fun RecordStore.saveStop(
  trip: Trip,
  input: StopInput,
  stop: Stop? = null,
  idea: Idea? = null,
): String? {
  if (input.day == null) {
    val after =
      payload(
        "name" to JsonPrimitive(input.title.trim()),
        "kind" to JsonPrimitive(input.kind.id),
        "notes" to
          filled(
            listOfNotNull(input.place, input.notes)
              .map { it.trim() }
              .filter { it.isNotEmpty() }
              .joinToString("\n")
          ),
      )
    val writes =
      if (idea != null) {
        val unset = if ("notes" !in after && idea.notes != null) listOf("notes") else emptyList()
        listOf(Write.Update(idea.id, after, unset))
      } else {
        listOfNotNull(Write.Create("tupa.place", after), stop?.let { Write.Remove(it.id) })
      }
    write(trip.zoneId, writes)
    return null
  }
  val after = stopPayload(input, input.day, trip.timeZone, stop)
  if (stop != null) {
    val unset = listOf("end", "anytime").filter { it in stop.record.payload && it !in after }
    write(trip.zoneId, listOf(Write.Update(stop.id, after, unset)))
    return null
  }
  val booked = input.kind in setOf(StopKind.Stay, StopKind.Flight, StopKind.Train)
  val creation = Write.Create(if (booked) "tupa.booking" else "tupa.event", after)
  return write(trip.zoneId, listOfNotNull(creation, idea?.let { Write.Remove(it.id) })).first()
}

private fun stopPayload(input: StopInput, day: LocalDate, tripZone: ZoneId, before: Stop?): Payload {
  val zone = input.timeZone ?: before?.timeZone ?: tripZone
  val endZone = input.endTimeZone ?: before?.endTimeZone ?: zone
  val details = before?.record?.payload?.get("itineraryV1").fields.orEmpty().toMutableMap<String, JsonElement?>()
  details["kind"] = JsonPrimitive(input.kind.id)
  details["timeZone"] = JsonPrimitive(zone.id)
  if (input.endTimeZone != null) details["endTimeZone"] = JsonPrimitive(input.endTimeZone.id)
  details["place"] = filled(input.place)
  details["notes"] = filled(input.notes)
  details += input.details?.payload.orEmpty()
  val start = day.at(input.time ?: LocalTime.NOON, zone)
  val end =
    if (input.time == null || input.endTime == null) null
    else {
      val end = (input.endDay ?: day).at(input.endTime, endZone)
      // Dinner from 22:00 to 00:30 ends the next day.
      if (end < start && input.endDay == null) day.plusDays(1).at(input.endTime, endZone) else end
    }
  return payload(
    "title" to JsonPrimitive(input.title.trim()),
    "start" to JsonPrimitive(start.written),
    "end" to end?.let { JsonPrimitive(it.written) },
    "anytime" to JsonPrimitive(true).takeIf { input.time == null },
    "itineraryV1" to known(details),
  )
}

/** Moves a plan to another day at the same time on the clock. */
fun RecordStore.move(trip: Trip, stop: Stop, to: LocalDate): Undo {
  write(trip.zoneId, listOf(Write.Update(stop.id, stop.moved(stop.day.daysUntil(to)))))
  val before =
    payload(
      "start" to JsonPrimitive(stop.start.written),
      "end" to stop.end?.let { JsonPrimitive(it.written) },
    )
  return { write(trip.zoneId, listOf(Write.Update(stop.id, before))) }
}

/** How someone looks: a face, or a picture of their own. */
fun RecordStore.dress(trip: Trip, person: Person, emoji: String? = null, file: ByteArray? = null) {
  val unset =
    listOfNotNull(
      if (file == null) "assetId".takeIf { person.assetId != null }
      else "emoji".takeIf { person.emoji != null }
    )
  val patch = payload("emoji" to emoji?.let(::JsonPrimitive))
  write(trip.zoneId, listOf(Write.Update(person.id, patch, unset, file)))
}

/**
 * Says that [person] is the one who uses the app, or adds them when nobody in the list is. The name
 * that the others know them by stays, except where it only says "Me", which is [naming].
 */
fun RecordStore.claim(trip: Trip, person: Person?, own: OwnLook, naming: Boolean = false) {
  val dressed = person?.emoji != null || person?.assetId != null
  val file = own.photo.takeUnless { dressed }
  val patch =
    payload(
      "member" to JsonPrimitive(own.member),
      "name" to filled(own.name).takeIf { person == null || naming },
      "emoji" to JsonPrimitive(own.face).takeIf { !dressed && file == null },
    )
  val write =
    if (person == null) Write.Create("tupa.participant", patch, file = file)
    else Write.Update(person.id, patch, file = file)
  write(trip.zoneId, listOf(write))
}

fun RecordStore.rename(trip: Trip, person: Person, name: String) {
  val after = name.trim()
  if (after.isEmpty() || after == person.name) return
  write(trip.zoneId, listOf(Write.Update(person.id, payload("name" to JsonPrimitive(after)))))
}

fun RecordStore.saveExpense(trip: Trip, input: ExpenseInput, before: Expense? = null) {
  // The form offers equal shares only. Another app may have split it differently, so keep its
  // split unless something that affects it changed.
  val split =
    before?.purchase?.takeIf { known ->
      known.totalMinor == input.minor &&
        (known.payers != null || known.payer == input.payer) &&
        known.shares.map { it.participant }.toSet() == input.sharedBy.toSet()
    }
  val purchase =
    Purchase(
      day = input.day,
      title = input.title.trim(),
      currency = input.currency,
      totalMinor = input.minor,
      payer = if (split == null) input.payer else split.payer,
      payers = split?.payers,
      shares = split?.shares ?: equalShares(input.minor, input.sharedBy),
    )
  val patch = payload("purchase" to json(purchase))
  val write =
    if (before == null) Write.Create("tupa.purchase", patch) else Write.Update(before.id, patch)
  write(trip.zoneId, listOf(write))
}

/** Records a transfer that has already happened. Returns its payments, to take them back. */
fun RecordStore.settle(trip: Trip, transfer: Transfer, day: LocalDate): List<Payment> {
  val rows = transfer.debts.map { it.paid(day) }
  val ids =
    write(trip.zoneId, rows.map { Write.Create("tupa.repayment", payload("repayment" to json(it))) })
  return ids.zip(rows, ::Payment)
}

/** Takes payments back that did not happen after all. */
fun RecordStore.takeBack(trip: Trip, payments: List<Payment>, today: LocalDate) {
  write(
    trip.zoneId,
    payments.map { (id, row) ->
      // It cannot be earlier than what it takes back.
      val reversal = json(row.copy(day = maxOf(today, row.day))).fields.orEmpty()
      Write.Create(
        "tupa.repaymentReversal",
        payload("reversal" to json(reversal + ("repaymentId" to JsonPrimitive(id)))),
      )
    },
  )
}

/** Puts an idea on a day, with no time yet. */
fun RecordStore.schedule(trip: Trip, idea: Idea, day: LocalDate): Undo {
  val input = StopInput(title = idea.name, kind = idea.kind, day = day, notes = idea.notes)
  val added = saveStop(trip, input, idea = idea)
  return {
    write(trip.zoneId, listOf(Write.Restore(idea.id)) + listOfNotNull(added?.let { Write.Remove(it) }))
  }
}

fun RecordStore.rename(trip: Trip, task: TripTask, title: String) {
  val after = title.trim()
  if (after.isEmpty() || after == task.title) return
  write(trip.zoneId, listOf(Write.Update(task.id, payload("title" to JsonPrimitive(after)))))
}

fun RecordStore.addTask(trip: Trip, title: String) {
  write(trip.zoneId, listOf(Write.Create("tupa.task", payload("title" to JsonPrimitive(title.trim())))))
}

fun RecordStore.setTask(trip: Trip, task: TripTask, done: Boolean) {
  write(trip.zoneId, listOf(Write.Update(task.id, payload("done" to JsonPrimitive(done)))))
}

/** Removes one record. */
fun RecordStore.remove(trip: Trip, id: String): Undo {
  write(trip.zoneId, listOf(Write.Remove(id)))
  return { write(trip.zoneId, listOf(Write.Restore(id))) }
}
