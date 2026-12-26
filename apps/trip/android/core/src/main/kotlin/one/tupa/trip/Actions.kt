package one.tupa.trip

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.math.sign
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.records.NewRecord
import one.tupa.records.Payload
import one.tupa.records.RecordStore
import one.tupa.records.Write
import one.tupa.records.fields
import one.tupa.records.text
import one.tupa.time.at
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.time.daysUntil
import one.tupa.time.instantOf
import one.tupa.time.written
import one.tupa.world.WorldPhoto

/** A record leaves out what is not known. */
internal fun filled(text: String?): JsonElement? =
  text?.trim()?.ifEmpty { null }?.let(::JsonPrimitive)

private fun payload(vararg values: Pair<String, JsonElement?>) = known(values.toMap())

internal fun known(values: Map<String, JsonElement?>) =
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
  /** What some of them share, when it is not the same for all. */
  val own: Map<String, Long>? = null,
)

/** What a trip should know about the person who uses the app. */
class OwnLook(
  val member: String,
  val name: String,
  val face: String,
  /** It comes before the face. */
  val photo: ByteArray? = null,
  /** The face, or the beginning of the hash of the photo. */
  val id: String = face,
  /** False while they show the face that everyone starts with. */
  val isChosen: Boolean = false,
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

private val Stop.times
  get() =
    payload(
      "start" to JsonPrimitive(start.written),
      "end" to end?.let { JsonPrimitive(it.written) },
    )

/**
 * By how many days new dates move the plans. A trip moves when both ends go the same way. When only
 * one does, it gets longer or shorter, and a booking keeps its day.
 */
fun TripDetails.daysMoved(next: TripDetails): Int {
  val from = startDay ?: return 0
  val to = next.startDay ?: return 0
  val start = from.daysUntil(to)
  val end = (endDay ?: from).daysUntil(next.endDay ?: to)
  return if (start.sign == end.sign) start else 0
}

/** What new dates do to the plans. The names are of booked plans to change, and of plans left out. */
data class DatesNote(val moves: Boolean, val rebook: String?, val leftOut: String?)

fun TripPlan.datesNote(next: TripDetails): DatesNote? {
  val from = trip.details.startDay ?: return null
  val to = next.startDay ?: return null
  val old = from..(trip.details.endDay ?: from)
  val new = to..(next.endDay ?: to)
  if (stops.isEmpty() || old == new) return null
  val shift = trip.details.daysMoved(next)
  return DatesNote(
    moves = shift != 0,
    // A ticket does not move along by itself.
    rebook = if (shift == 0) null else few(stops.filter { it.details.status == StopStatus.Booked }),
    leftOut = few(stops.filter { it.day in old && it.day.plusDays(shift.toLong()) !in new }),
  )
}

/** The first three by name, and how many more. */
private fun few(stops: List<Stop>): String? {
  if (stops.isEmpty()) return null
  val more = stops.size - 3
  return stops.take(3).joinToString { it.title } + if (more > 0) " +$more" else ""
}

/** Saves the trip itself. Returns how to take new dates back, when there are any. */
fun RecordStore.updateTrip(plan: TripPlan, input: TripInput): Undo? {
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
  val shift = plan.trip.details.daysMoved(input.details)
  val moving = if (shift == 0) emptyList() else plan.stops
  val zone = plan.trip.zoneId
  write(zone, listOf(header) + moving.map { Write.Update(it.id, it.moved(shift)) })
  val days = listOf("startDay", "endDay")
  val old = before["tripV1"].fields.orEmpty()
  val new = after["tripV1"].fields.orEmpty()
  if (days.all { old[it] == new[it] }) return null
  val back = payload("tripV1" to known(new + days.associateWith { old[it] }))
  return {
    write(zone, listOf(Write.Update(plan.trip.id, back)) + moving.map { Write.Update(it.id, it.times) })
  }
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

/** "Mia, Theo and Ana" are three people. */
fun namesIn(text: String): List<String> =
  text.split(Regex("[,，、;；&＆]|\\s(?i:and|und|et|y|和|と)\\s")).map(String::trim).filter(String::isNotEmpty)

/** "Passport, charger, umbrella" are three things for the list. A single comma can be a sentence. */
fun itemsIn(text: String): List<String> {
  fun split(by: String) = text.split(Regex(by)).map(String::trim).filter(String::isNotEmpty)
  return split("[、；;\n]|[,，](?!\\d)").takeIf { it.size > 2 } ?: split("[、；;\n]")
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
      plan.papers.map { it.id } +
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
    if (stop != null) {
      val _ = shelve(trip, stop, input)
      return null
    }
    val after = shelved(input, idea?.planned)
    val unset =
      listOfNotNull(
        "notes".takeIf { idea?.notes != null },
        "planV1".takeIf { idea?.planned != null },
      )
    val write =
      if (idea == null) Write.Create("tupa.place", after)
      else Write.Update(idea.id, after, unset.filter { it !in after })
    write(trip.zoneId, listOf(write))
    return null
  }
  val after = stopPayload(input.with(idea), input.day, trip.timeZone, stop)
  if (stop != null) {
    val unset = listOf("end", "anytime").filter { it in stop.record.payload && it !in after }
    write(trip.zoneId, listOf(Write.Update(stop.id, after, unset)))
    return null
  }
  val creation = Write.Create(typeOf(input.kind), after)
  val added = write(trip.zoneId, listOfNotNull(creation, idea?.let { Write.Remove(it.id) })).first()
  if (idea != null) handOver(trip, idea.id, added)
  return added
}

/** Adds a plan or an idea, and gives [onPlan] the plan. Returns how to take it out again. */
fun RecordStore.addStop(trip: Trip, input: StopInput, onPlan: (String) -> Unit = {}): Undo {
  if (input.day == null) return add(trip, Write.Create("tupa.place", shelved(input, null)))
  val added = saveStop(trip, input)
  added?.let(onPlan)
  return { write(trip.zoneId, listOfNotNull(added?.let { Write.Remove(it) })) }
}

/** Changes a plan that keeps a day, or an idea that stays one. Returns how to take it back. */
fun RecordStore.change(trip: Trip, input: StopInput, stop: Stop?, idea: Idea?): Undo {
  val _ = saveStop(trip, input, stop, idea)
  val record = stop?.record ?: idea?.record ?: return {}
  // What the change may have added goes again.
  val optional =
    if (stop == null) listOf("notes", "location", "address", "planV1") else listOf("end", "anytime")
  val back = Write.Update(record.id, record.payload, optional.filter { it !in record.payload })
  return { write(trip.zoneId, listOf(back)) }
}

private fun typeOf(kind: StopKind) =
  if (kind in setOf(StopKind.Stay, StopKind.Flight, StopKind.Train)) "tupa.booking" else "tupa.event"

/** A plan or an idea that comes from outside, where an end may lie before its start. */
internal fun creation(input: StopInput, tripZone: ZoneId): Write.Create {
  if (input.day == null) return Write.Create("tupa.place", shelved(input, null))
  val payload = stopPayload(input, input.day, tripZone, null)
  val start = instantOf(payload["start"].text)
  val end = instantOf(payload["end"].text)
  if (start == null || end == null || end >= start) return Write.Create(typeOf(input.kind), payload)
  return creation(input.copy(endTime = null, endDay = null), tripZone)
}

/** Put on a day without a form, an idea brings along what it kept. */
private fun StopInput.with(idea: Idea?): StopInput {
  if (idea == null) return this
  val kept = idea.planned
  val full =
    if (details != null || kept == null) this
    else
      copy(
        time = time ?: kept.time,
        endTime = if (time == null) kept.endTime else endTime,
        place = place ?: kept.place,
        notes = if (notes == idea.notes) kept.notes else notes,
        details = kept.details,
        timeZone = timeZone ?: kept.timeZone,
        endTimeZone = endTimeZone ?: kept.endTimeZone,
      )
  // An idea may know where it is. That still holds while it has its name and no other place.
  val known = full.details ?: StopDetails()
  val moved = !place.isNullOrBlank() || title.trim() != idea.name.trim()
  if (idea.point == null || moved || known.latitude != null) return full
  return full.copy(
    details =
      known.copy(
        latitude = idea.point.latitude,
        longitude = idea.point.longitude,
        address = known.address ?: idea.address,
      )
  )
}

/** Takes the day from a plan, which then waits among the ideas with everything it knows. */
fun RecordStore.shelve(trip: Trip, stop: Stop, input: StopInput): Undo {
  val idea = Write.Create("tupa.place", shelved(input, Planned.of(stop)))
  val added = write(trip.zoneId, listOf(idea, Write.Remove(stop.id))).first()
  handOver(trip, stop.id, added)
  return {
    write(trip.zoneId, listOf(Write.Restore(stop.id), Write.Remove(added)))
    handOver(trip, added, stop.id)
  }
}

private fun shelved(input: StopInput, before: Planned?): Payload {
  val old = before ?: Planned()
  // Without details nobody saw a form, so nothing was emptied there.
  val form =
    if (input.details == null) old
    else old.copy(details = input.details, time = input.time, endTime = input.endTime)
  val plan =
    form.copy(
      place = input.place,
      notes = input.notes,
      timeZone = input.timeZone ?: old.timeZone,
      endTimeZone = input.endTimeZone ?: old.endTimeZone,
    )
  return payload(
    "name" to JsonPrimitive(input.title.trim()),
    "kind" to JsonPrimitive(input.kind.id),
    "notes" to filled(Planned.words(input.place, input.notes)),
    "location" to
      plan.details.point?.let {
        payload("lat" to JsonPrimitive(it.latitude), "lng" to JsonPrimitive(it.longitude))
      },
    "address" to filled(plan.details.address),
    "planV1" to plan.payload,
  )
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
  return { write(trip.zoneId, listOf(Write.Update(stop.id, stop.times))) }
}

/** How someone looks: a face, or a picture of their own. */
fun RecordStore.dress(trip: Trip, person: Person, emoji: String? = null, file: ByteArray? = null) {
  val patch = payload("emoji" to emoji?.let(::JsonPrimitive))
  write(trip.zoneId, listOf(Write.Update(person.id, patch, undressed(person, file), file)))
}

/** What a new look takes away. Someone has a face or a picture, never both. */
private fun undressed(person: Person, file: ByteArray?) =
  listOfNotNull(
    if (file == null) "assetId".takeIf { person.assetId != null }
    else "emoji".takeIf { person.emoji != null }
  )

/**
 * Says that [person] is the one who uses the app, or adds them when nobody in the list is. The name
 * that the others know them by stays, except where it only says "Me", which is [naming]. A look that
 * they have in the trip gives way only to one that they chose themselves.
 */
fun RecordStore.claim(trip: Trip, person: Person?, own: OwnLook, naming: Boolean = false) {
  val dresses = own.isChosen || (person?.emoji == null && person?.assetId == null)
  val file = own.photo.takeIf { dresses }
  val patch =
    payload(
      "member" to JsonPrimitive(own.member),
      "name" to filled(own.name).takeIf { person == null || naming },
      "emoji" to JsonPrimitive(own.face).takeIf { dresses && file == null },
    )
  val write =
    if (person == null) Write.Create("tupa.participant", patch, file = file)
    else {
      val unset = if (dresses) undressed(person, file) else emptyList()
      Write.Update(person.id, patch, unset, file)
    }
  write(trip.zoneId, listOf(write))
}

fun RecordStore.rename(trip: Trip, person: Person, name: String) {
  val after = name.trim()
  if (after.isEmpty() || after == person.name) return
  write(trip.zoneId, listOf(Write.Update(person.id, payload("name" to JsonPrimitive(after)))))
}

/** Returns how to take the change back. */
fun RecordStore.saveExpense(trip: Trip, input: ExpenseInput, before: Expense? = null): Undo {
  val known = before?.purchase?.takeIf { it.totalMinor == input.minor }
  // The form knows one person who paid. Another app may know several.
  val payers = known?.payers
  // It may also have given the unit that is left over to someone else.
  val same =
    known?.shares?.takeIf { shares ->
      input.own == null &&
        !isUneven(shares) &&
        shares.map { it.participant }.toSet() == input.sharedBy.toSet()
    }
  val purchase =
    Purchase(
      day = input.day,
      title = input.title.trim(),
      currency = input.currency,
      totalMinor = input.minor,
      payer = input.payer.takeIf { payers == null },
      payers = payers,
      shares = same ?: splitShares(input.minor, input.sharedBy, input.own.orEmpty()).first,
    )
  val patch = payload("purchase" to json(purchase))
  if (before == null) return add(trip, Write.Create("tupa.purchase", patch))
  write(trip.zoneId, listOf(Write.Update(before.id, patch)))
  val old = payload("purchase" to json(before.purchase))
  return { write(trip.zoneId, listOf(Write.Update(before.id, old))) }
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
fun RecordStore.schedule(trip: Trip, idea: Idea, day: LocalDate, time: LocalTime? = null): Undo =
  schedule(trip, idea, StopInput(title = idea.name, kind = idea.kind, day = day, time = time, notes = idea.notes))

/** The same with what a form says about it. */
fun RecordStore.schedule(trip: Trip, idea: Idea, input: StopInput): Undo {
  val added = saveStop(trip, input, idea = idea)
  return {
    write(trip.zoneId, listOf(Write.Restore(idea.id)) + listOfNotNull(added?.let { Write.Remove(it) }))
    if (added != null) handOver(trip, added, idea.id)
  }
}

fun RecordStore.rename(trip: Trip, task: TripTask, title: String) {
  val after = title.trim()
  if (after.isEmpty() || after == task.title) return
  write(trip.zoneId, listOf(Write.Update(task.id, payload("title" to JsonPrimitive(after)))))
}

/** Returns how to take it from the list again. */
fun RecordStore.addTask(trip: Trip, title: String): Undo =
  add(trip, Write.Create("tupa.task", payload("title" to JsonPrimitive(title.trim()))))

/** Adds one record. Returns how to take it out again. */
private fun RecordStore.add(trip: Trip, one: Write.Create): Undo {
  val added = write(trip.zoneId, listOf(one))
  return { write(trip.zoneId, added.map { Write.Remove(it) }) }
}

fun RecordStore.setTask(trip: Trip, task: TripTask, done: Boolean) {
  write(trip.zoneId, listOf(Write.Update(task.id, payload("done" to JsonPrimitive(done)))))
}

/** Removes one record. */
fun RecordStore.remove(trip: Trip, id: String): Undo {
  write(trip.zoneId, listOf(Write.Remove(id)))
  return { write(trip.zoneId, listOf(Write.Restore(id))) }
}
