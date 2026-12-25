package one.tupa.trip

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.Base64
import java.util.Currency
import java.util.zip.DataFormatException
import java.util.zip.Deflater
import java.util.zip.Inflater
import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.roundToLong
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.time.daysUntil
import one.tupa.records.RecordStore
import one.tupa.records.Write
import one.tupa.records.fields
import one.tupa.records.list
import one.tupa.records.number
import one.tupa.records.text
import one.tupa.records.uuid7
import one.tupa.time.at
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.time.dayOf
import one.tupa.time.zoneOf

/**
 * What stands in a link such as `https://tupa.one/i#3.<data>`, made by an assistant or by someone who
 * sends a copy of a trip. The data is JSON, compressed with raw DEFLATE and written as base64url. It
 * stands behind the `#`, so no server ever sees it. `src/core/link.ts` and `shared/Core/Link.swift`
 * read the same links.
 *
 * A link is from outside, so every field is read on its own. A fact that makes no sense is left out,
 * and the rest still arrives.
 */
sealed interface LinkContent {
  data class OfTrip(
    val title: String,
    val destination: String?,
    /** Every place of the trip, in a copy of one. An assistant names only the first. */
    val destinations: List<TripDestination>,
    val start: LocalDate?,
    val end: LocalDate?,
    val timeZone: ZoneId,
    val currency: String?,
    val people: List<String>,
    val stops: List<StopInput>,
  ) : LinkContent

  /** Something for a trip that is there already. */
  sealed interface Addition : LinkContent {
    val hint: Hint
  }

  data class Stops(val stops: List<StopInput>, override val hint: Hint) : Addition

  data class Costs(val costs: List<Cost>, override val hint: Hint) : Addition

  /** Which trip it is for, as far as the assistant knew. */
  data class Hint(val title: String?, val start: LocalDate?, val end: LocalDate?) {
    /**
     * The trip that an addition most likely belongs to: the one that the link names, else one on the
     * same dates, else the first, which is the one under way or the next.
     */
    fun pick(trips: List<Trip>): Trip? =
      title?.let { name -> trips.find { it.title.trim().equals(name, ignoreCase = true) } }
        ?: start?.let { from ->
          trips.find {
            val first = it.details.startDay ?: return@find false
            first <= (end ?: from) && (it.details.endDay ?: first) >= from
          }
        }
        ?: trips.firstOrNull()
  }

  data class Cost(
    val title: String,
    val minor: Long,
    val currency: String,
    val day: LocalDate?,
    val payer: String?,
    /** Nobody named means everyone. The number is a part of the whole. */
    val shares: List<Pair<String, Long>>,
  )

  companion object {
    private val data = Regex("""(?:^|#)\d{1,6}\.[\w-]{8,}=*$""")

    /** Whether this text is, or ends in, the data of a link. */
    fun isLink(text: String): Boolean = data.containsMatchIn(text.trim())

    /** Reads a whole link or the part behind its `#`. Throws [LinkProblem]. */
    fun read(link: String): LinkContent {
      val fragment = link.substring(link.indexOf('#') + 1).trim()
      if (fragment.length > LONGEST) throw LinkProblem.Large()
      val (version, packed) =
        Regex("""(\d{1,6})\.([\w-]+)=*""").matchEntire(fragment)?.destructured
          ?: throw LinkProblem.Damaged()
      if (version.toInt() == 0) throw LinkProblem.Damaged()
      if (version.toInt() > VERSION) throw LinkProblem.Newer()
      return try {
        content(Json.parseToJsonElement(inflate(Base64.getUrlDecoder().decode(packed))))
      } catch (_: IllegalArgumentException) {
        // Neither the letters nor the JSON of a link.
        throw LinkProblem.Damaged()
      }
    }
  }
}

/** Why a link does not open. [id] is the end of the text that says so. */
sealed class LinkProblem(val id: String) : Exception(id) {
  class Damaged : LinkProblem("damaged")

  class Large : LinkProblem("large")

  class Newer : LinkProblem("newer")
}

private const val VERSION = 3
private const val LONGEST = 200_000
private const val MOST = 1_000_000

/** Stops as soon as a small link grows into something huge. */
private fun inflate(packed: ByteArray): String {
  val inflater = Inflater(true)
  try {
    inflater.setInput(packed)
    // One spare byte tells data that fills the room from data that overflows it.
    val room = ByteArray(MOST + 1)
    var size = 0
    while (!inflater.finished()) {
      val more = inflater.inflate(room, size, room.size - size)
      size += more
      if (size > MOST) throw LinkProblem.Large()
      if (more == 0 && !inflater.finished()) throw LinkProblem.Damaged()
    }
    return Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(room, 0, size)).toString()
  } catch (_: DataFormatException) {
    throw LinkProblem.Damaged()
  } catch (_: CharacterCodingException) {
    throw LinkProblem.Damaged()
  } finally {
    inflater.end()
  }
}

// Reading

private fun word(value: JsonElement?, longest: Int = 300): String? = cut(value.text, longest)

/** Leaves out what is empty, and never cuts an emoji in half. */
private fun cut(text: String?, longest: Int): String? {
  val short = text?.trim()?.take(longest) ?: return null
  return (if (short.lastOrNull()?.isHighSurrogate() == true) short.dropLast(1) else short)
    .trim()
    .ifEmpty { null }
}

private fun objects(value: JsonElement?): List<JsonObject> = value.list?.mapNotNull { it.fields }.orEmpty()

private fun day(value: JsonElement?): LocalDate? = dayOf(word(value)?.take(10))

private val wallClock = Regex("""(?:^|T)((?:[01]\d|2[0-3]):[0-5]\d)$""")

private fun clock(value: JsonElement?): LocalTime? =
  word(value)?.let(wallClock::find)?.let { LocalTime.parse(it.groupValues[1]) }

private fun currency(value: JsonElement?): String? =
  try {
    word(value)?.uppercase()?.let { Currency.getInstance(it).currencyCode }
  } catch (_: IllegalArgumentException) {
    null
  }

private fun price(value: JsonObject?): Price? {
  val amount = value?.get("amount").number?.takeIf { it >= 0 && it < 1e12 } ?: return null
  val code = currency(value?.get("currency")) ?: return null
  return Price((amount * 10.0.pow(fractionDigits(code))).roundToLong(), code)
}

/** Only both together say where something is. */
private fun point(latitude: JsonElement?, longitude: JsonElement?): Pair<Double, Double>? {
  val north = latitude.number?.takeIf { abs(it) <= 90 } ?: return null
  val east = longitude.number?.takeIf { abs(it) <= 180 } ?: return null
  return north to east
}

private fun destination(item: JsonObject): TripDestination? {
  val point = point(item["latitude"], item["longitude"])
  return TripDestination(
    name = word(item["name"]) ?: return null,
    detail = word(item["detail"]),
    country = word(item["country"])?.takeIf { it.matches(Regex("[A-Z]{2}")) },
    timeZone = zoneOf(word(item["timeZone"]))?.id,
    currency = currency(item["currency"]),
    latitude = point?.first,
    longitude = point?.second,
  )
}

private fun content(json: JsonElement): LinkContent {
  val all = json.fields ?: throw LinkProblem.Damaged()
  val trip = all["trip"].fields.orEmpty()
  val start = day(trip["start"])
  val end = day(trip["end"])
  val hint = LinkContent.Hint(word(trip["title"]), start, end)
  return when (all["type"].text) {
    "trip" -> {
      val title = hint.title ?: throw LinkProblem.Damaged()
      val destination = word(trip["destination"])
      val place = PlaceGuess.of(destination ?: title)
      val zone = zoneOf(word(trip["tz"])) ?: zoneOf(place?.timeZone) ?: ZoneId.systemDefault()
      LinkContent.OfTrip(
        title,
        destination,
        objects(trip["destinations"]).mapNotNull(::destination).take(40),
        start,
        start?.let { maxOf(it, end ?: it) },
        zone,
        currency(trip["currency"]) ?: place?.currency,
        objects(trip["travelers"]).mapNotNull { word(it["name"], 80) },
        objects(trip["days"]).flatMap { on ->
          objects(on["items"]).mapNotNull { stop(it, day(on["date"]), zone) }
        } + objects(trip["ideas"]).mapNotNull { stop(it, null, zone, isIdea = true) },
      )
    }
    "expenses" -> LinkContent.Costs(objects(all["expenses"]).mapNotNull(::cost).orDamaged(), hint)
    // The first version called them bookings.
    "add",
    "bookings" ->
      LinkContent.Stops(
        objects(all["items"] ?: all["bookings"]).mapNotNull { stop(it, null, null) }.orDamaged(),
        hint,
      )
    else -> throw LinkProblem.Damaged()
  }
}

private fun <T> List<T>.orDamaged() = ifEmpty { throw LinkProblem.Damaged() }

private val rail =
  Regex("""\b(train|rail|shinkansen|tgv|eurostar)\b|新干线|高铁|火车|列车""", RegexOption.IGNORE_CASE)

private fun kind(item: JsonObject): StopKind =
  when (item["kind"].text) {
    "flight" -> StopKind.Flight
    "lodging" -> StopKind.Stay
    "restaurant" -> StopKind.Meal
    "transport" -> {
      val words = listOfNotNull(word(item["title"]), word(item["carrier"])).joinToString(" ")
      if (item["mode"].text == "train" || rail.containsMatchIn(words)) StopKind.Train
      else StopKind.Transport
    }
    else -> StopKind.Activity
  }

/** When a part of the day begins, for a plan that names no time. */
private val parts =
  mapOf("morning" to 9, "afternoon" to 14, "evening" to 19, "night" to 21)
    .mapValues { LocalTime.of(it.value, 0) }

private fun stop(item: JsonObject, on: LocalDate?, tripZone: ZoneId?, isIdea: Boolean = false): StopInput? {
  val title = word(item["title"]) ?: return null
  val kind = kind(item)
  val day = if (isIdea) null else day(item["start"]) ?: on
  var time = clock(item["start"]) ?: parts[item["timeOfDay"].text]
  val zone = zoneOf(word(item["startTz"])) ?: tripZone
  var endTime = clock(item["end"])
  var endDay = day(item["end"])
  val minutes = item["durationMinutes"].number?.takeIf { it > 0 && it < 1e6 }
  if (day != null && time != null && endTime == null && endDay == null && minutes != null) {
    val here = zone ?: ZoneOffset.UTC
    val end = day.at(time, here).plusSeconds((minutes * 60).toLong())
    endTime = end.clock(here)
    endDay = end.day(here)
  }
  if (day != null && endDay != null && endDay < day) endDay = null
  // A stay that names no hours is still a stay from day to day.
  if (kind == StopKind.Stay && day != null && endDay != null && endDay > day) {
    time = time ?: LocalTime.of(15, 0)
    endTime = endTime ?: LocalTime.of(11, 0)
  }
  val place = item["place"].fields.orEmpty()
  val way =
    listOf(item["from"], item["to"])
      .mapNotNull { one -> one.fields?.let { word(it["code"]) ?: word(it["name"]) ?: word(it["address"]) } }
      .joinToString(" → ")
  val point = point(place["lat"], place["lng"])
  val confirmation = word(item["confirmation"])
  return StopInput(
    title = title,
    kind = kind,
    day = day,
    time = time,
    endTime = endTime,
    endDay = endDay,
    place = way.ifEmpty { word(place["name"]) ?: word(place["address"]) },
    notes = word(item["notes"], 8000),
    details =
      StopDetails(
        address = word(place["address"]),
        latitude = point?.first,
        longitude = point?.second,
        status =
          when (word(item["status"])) {
            "booked" -> StopStatus.Booked
            "maybe" -> StopStatus.Maybe
            null -> StopStatus.Booked.takeIf { confirmation != null }
            else -> null
          },
        confirmation = confirmation,
        link = word(item["url"], 2048)?.takeIf(::opens),
        number = word(item["number"]),
        seat = word(item["seat"]),
        carrier = word(item["carrier"]),
        provider = word(item["provider"]),
        room = word(item["room"]),
        price = price(item["price"].fields),
      ),
    timeZone = zone,
    endTimeZone = zoneOf(word(item["endTz"])).takeIf { it != zone },
  )
}

/** A page on the web, and nothing else that a tap could start. */
private fun opens(link: String): Boolean =
  try {
    java.net.URI(link).let { it.scheme?.lowercase() in setOf("http", "https") && it.host != null }
  } catch (_: java.net.URISyntaxException) {
    false
  }

private fun cost(item: JsonObject): LinkContent.Cost? {
  val price = price(item)?.takeIf { it.minor > 0 } ?: return null
  val split = objects(item["split"]).filter { word(it["name"], 80) != null }
  val exact = split.all { it["amount"].number != null }
  return LinkContent.Cost(
    title = word(item["title"]) ?: word(item["merchant"]) ?: return null,
    minor = price.minor,
    currency = price.currency,
    day = day(item["date"]),
    payer = word(item["paidBy"], 80),
    shares =
      split.map {
        val part = (if (exact) it["amount"] else it["share"]).number ?: 1.0
        // Whole numbers, as the shares are worked out without fractions.
        word(it["name"], 80)!! to (part.coerceIn(0.0, 1e9) * 1000).roundToLong()
      },
  )
}

// Writing

/**
 * A link that gives someone else their own copy of this trip: its plans, ideas and notes. Costs, the
 * people, seats and booking codes stay out. The whole copy stands in the link. Null when there is too
 * much for one.
 */
fun TripPlan.copyLink(): String? {
  val deflater = Deflater(Deflater.BEST_COMPRESSION, true)
  val json = forOthers().toString().toByteArray()
  // Data that does not get smaller needs a little more room.
  val room = ByteArray(json.size + 1024)
  deflater.setInput(json)
  deflater.finish()
  val size = deflater.deflate(room)
  deflater.end()
  val data = Base64.getUrlEncoder().withoutPadding().encodeToString(room.copyOf(size))
  return "https://tupa.one/i#$VERSION.$data".takeIf { data.length <= LONGEST - 10 && json.size <= MOST }
}

private fun said(vararg values: Pair<String, Any?>): JsonObject =
  known(
    values.associate { (key, value) ->
      key to
        when (value) {
          is String -> JsonPrimitive(value)
          is Number -> JsonPrimitive(value)
          is List<*> -> JsonArray(value.filterIsInstance<JsonElement>())
          is JsonElement -> value
          else -> null
        }
    }
  )

/** Not called `copy`: a data class has one of its own, which holds everything. */
private fun TripPlan.forOthers(): JsonObject {
  val details = trip.details
  return said(
    "type" to "trip",
    "trip" to
      said(
        "title" to (cut(trip.title, 200) ?: "Trip"),
        "destination" to cut(details.destination, 200),
        "destinations" to trip.destinations.map { json(it) },
        "start" to details.startDay?.toString(),
        "end" to details.startDay?.let { (details.endDay ?: it).toString() },
        "tz" to trip.timeZone.id,
        "currency" to details.currency,
        "days" to
          days
            .filter { it.stops.isNotEmpty() }
            .map { said("date" to it.day.toString(), "items" to it.stops.map(::copied)) },
        "ideas" to
          ideas.map {
            JsonObject(words(it.kind) + said("title" to (cut(it.name, 200) ?: "–"), "notes" to cut(it.notes, 2000)))
          },
      ),
  )
}

private fun words(kind: StopKind): JsonObject =
  when (kind) {
    StopKind.Flight -> said("kind" to "flight")
    StopKind.Stay -> said("kind" to "lodging")
    StopKind.Meal -> said("kind" to "restaurant")
    StopKind.Activity -> said("kind" to "activity")
    StopKind.Train -> said("kind" to "transport", "mode" to "train")
    StopKind.Transport -> said("kind" to "transport", "mode" to "other")
  }

private fun copied(stop: Stop): JsonObject {
  fun at(moment: Instant, zone: ZoneId) = "${moment.day(zone)}T${moment.clock(zone)}"
  val details = stop.details
  val moves = stop.kind in setOf(StopKind.Flight, StopKind.Train, StopKind.Transport)
  val point = if (moves || details.longitude == null) null else details.latitude
  val here =
    said(
        "name" to cut(stop.place, 200),
        "address" to cut(details.address, 300),
        "lat" to point,
        "lng" to details.longitude.takeIf { point != null },
      )
      .takeIf { "name" in it || "address" in it }
  val way = stop.place?.split(" → ")?.takeIf { moves && it.size == 2 }
  val ends =
    if (way == null) listOf((if (moves) "from" else "place") to here)
    else listOf("from", "to").zip(way) { key, name -> key to cut(name, 200)?.let { said("name" to it) } }
  val item =
    said(
      "title" to (cut(stop.title, 200) ?: "–"),
      "start" to if (stop.anytime) stop.day.toString() else at(stop.start, stop.timeZone),
      "end" to stop.end?.let { at(it, stop.endTimeZone) },
      "startTz" to stop.timeZone.id,
      "endTz" to stop.endTimeZone.id.takeIf { stop.endTimeZone != stop.timeZone },
      "status" to details.status?.id.takeIf { details.status == StopStatus.Maybe },
      "url" to details.link,
      "notes" to cut(stop.notes, 2000),
      "number" to cut(details.number, 20).takeIf { moves },
      "carrier" to cut(details.carrier, 100).takeIf { moves },
      *ends.toTypedArray(),
    )
  return JsonObject(words(stop.kind) + item)
}

// Saving

/**
 * Makes the trip of a link. [me] is what the list calls the person who uses the app, and [known] is
 * the name that the one who made the link may know them by.
 */
fun RecordStore.bring(link: LinkContent.OfTrip, me: String, known: String?): RecordStore.Created {
  val others = link.people.filter { it != me && !it.equals(known?.trim(), ignoreCase = true) }
  val made =
    createTrip(
      TripInput(
        link.title,
        TripDetails(
          destination = link.destination,
          destinations = link.destinations.ifEmpty { null },
          startDay = link.start,
          endDay = link.end,
          timeZone = link.timeZone.id,
          currency = link.currency,
        ),
        PlaceGuess.of(link.destination ?: link.title)?.scene ?: SceneChoice.Arch,
      ),
      listOf(me) + others,
    )
  if (link.stops.isNotEmpty()) write(made.zoneId, link.stops.map { creation(it, link.timeZone) })
  return made
}

/**
 * What another trip like this one begins with: its plans on the same days of the new trip, its ideas
 * and its list. Without dates, or after the last day, a plan waits as an idea.
 */
fun TripPlan.onceMore(next: TripDetails): List<Write> {
  val copy = content(forOthers()) as? LinkContent.OfTrip ?: return emptyList()
  val before = trip.details.startDay
  val last = trip.details.endDay ?: before
  val start = next.startDay
  val end = next.endDay ?: start
  val shift = if (before != null && start != null) before.daysUntil(start).toLong() else null
  val plans =
    copy.stops.map { stop ->
      val was = stop.day
      val wasIn = was != null && last != null && was <= last
      val day = shift?.let { was?.plusDays(it) }?.takeUnless { wasIn && end != null && it > end }
      val leaves = shift?.let { stop.endDay?.plusDays(it) }
      stop.copy(
        day = day,
        // Nobody stays longer than the trip.
        endDay = if (wasIn && leaves != null && end != null) minOf(leaves, end) else leaves,
        // The next flight has a number of its own.
        details = stop.details?.copy(number = null),
      )
    }
  return plans.map { creation(it, trip.timeZone) } +
    tasks.map { Write.Create("tupa.task", said("title" to it.title)) }
}

/** Adds plans and ideas that the trip does not have yet. Returns how many. */
@JvmName("addStops")
fun RecordStore.add(plan: TripPlan, stops: List<StopInput>): Int {
  fun key(day: LocalDate?, title: String) = "${day ?: ""} ${title.lowercase()}"
  val here =
    plan.days.flatMap { date -> date.stops.map { key(date.day, it.title) } } +
      plan.ideas.map { key(null, it.name) }
  val fresh = stops.filter { key(it.day, it.title) !in here.toSet() }
  if (fresh.isNotEmpty()) {
    write(plan.trip.zoneId, fresh.map { creation(it, plan.trip.timeZone) })
  }
  return fresh.size
}

/** Adds expenses that the trip does not have yet. A name that nobody has joins the trip. */
@JvmName("addCosts")
fun RecordStore.add(plan: TripPlan, costs: List<LinkContent.Cost>, known: String?): Int {
  val trip = plan.trip
  val today = Instant.now().day(trip.timeZone)
  fun key(title: String?, minor: Long, currency: String, day: LocalDate) =
    listOf(title.orEmpty(), minor, currency, day)
  val here = plan.expenses.map { it.purchase }.map { key(it.title, it.totalMinor, it.currency, it.day) }.toSet()
  val fresh = costs.filter { key(it.title, it.minor, it.currency, it.day ?: today) !in here }
  if (fresh.isEmpty()) return 0
  val me = trip.me ?: trip.people.firstOrNull()
  val people = mutableMapOf<String, String>()
  for (person in trip.people) people.putIfAbsent(person.name.lowercase(), person.id)
  if (known != null && me != null) people[known.trim().lowercase()] = me.id
  val writes = mutableListOf<Write>()
  fun id(name: String) =
    people.getOrPut(name.lowercase()) {
      uuid7().also { writes += Write.Create("tupa.participant", said("name" to name), id = it) }
    }
  for (cost in fresh) for (name in listOfNotNull(cost.payer) + cost.shares.map { it.first }) id(name)
  val everyone = people.values.distinct()
  for (cost in fresh) {
    val weights = cost.shares.groupBy({ id(it.first) }, { it.second }).mapValues { it.value.sum() }
    val purchase =
      Purchase(
        day = cost.day ?: today,
        title = cost.title,
        currency = cost.currency,
        totalMinor = cost.minor,
        payer = cost.payer?.let(::id) ?: me?.id ?: everyone.firstOrNull() ?: continue,
        shares = weightedShares(cost.minor, weights).ifEmpty { equalShares(cost.minor, everyone) },
      )
    writes += Write.Create("tupa.purchase", said("purchase" to json(purchase)))
  }
  write(trip.zoneId, writes)
  return fresh.size
}
