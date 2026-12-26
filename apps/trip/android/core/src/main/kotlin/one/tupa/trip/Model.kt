package one.tupa.trip

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.encodeToJsonElement
import one.tupa.records.JoinedZone
import one.tupa.records.Payload
import one.tupa.records.Record
import one.tupa.records.decoded
import one.tupa.records.fields
import one.tupa.records.flag
import one.tupa.records.list
import one.tupa.records.number
import one.tupa.records.text
import one.tupa.records.tupaJson
import one.tupa.records.whole
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.time.dayOf
import one.tupa.time.daysUntil
import one.tupa.time.instantOf
import one.tupa.time.through
import one.tupa.time.zoneOf
import one.tupa.world.Point
import one.tupa.world.WorldPhoto
import one.tupa.world.WorldRateNeed

@Serializable
enum class StopKind(val id: String) {
  @SerialName("activity") Activity("activity"),
  @SerialName("meal") Meal("meal"),
  @SerialName("stay") Stay("stay"),
  @SerialName("flight") Flight("flight"),
  @SerialName("train") Train("train"),
  @SerialName("transport") Transport("transport");

  companion object {
    /** Another app may have written a kind that Trip does not know. */
    fun of(id: String?) = entries.find { it.id == id } ?: Activity
  }
}

@Serializable
enum class SceneChoice(val id: String) {
  @SerialName("arch") Arch("arch"),
  @SerialName("tower") Tower("tower"),
  @SerialName("bridge") Bridge("bridge"),
  @SerialName("mountain") Mountain("mountain"),
  @SerialName("coast") Coast("coast"),
  @SerialName("city") City("city"),
}

sealed interface Phase {
  data class Now(val day: Int, val of: Int) : Phase

  data class Upcoming(val days: Int) : Phase

  data object Undated : Phase

  data object Past : Phase

  val rank: Int
    get() =
      when (this) {
        is Now -> 0
        is Upcoming -> 1
        Undated -> 2
        Past -> 3
      }
}

data class Person(
  val id: String,
  val name: String,
  /** The face that they or someone else chose, and their own picture, which comes first. */
  val emoji: String?,
  val assetId: String?,
  /** Their account, once they joined through an invitation. */
  val member: String?,
) {
  /** Whether they look in the trip as their account does. */
  fun wears(look: OwnLook): Boolean =
    if (look.id == look.face) emoji == look.face && assetId == null
    else assetId?.startsWith(look.id) ?: false

  /**
   * Whether their account looks different since the trip last took it over, which is [seen]. The
   * later change counts, so a face given to them in the trip stays until they change that of their
   * account. When nobody knows what the trip took, only a look that they chose replaces this one.
   */
  fun isBehind(look: OwnLook, seen: String?): Boolean =
    seen != look.id && (look.isChosen || seen != null) && !wears(look)
}

/** Who reads, and which zones belong to someone else. */
data class Viewer(val me: String? = null, val joined: Map<String, JoinedZone> = emptyMap())

/** What an own picture is like. [color] stands in while it loads. */
@Serializable data class TripCover(val width: Int, val height: Int, val color: String)

/** Somewhere a trip goes. Only the name is certain, because a person may have written it. */
@Serializable
data class TripDestination(
  val name: String,
  val detail: String? = null,
  val country: String? = null,
  val timeZone: String? = null,
  val currency: String? = null,
  val latitude: Double? = null,
  val longitude: Double? = null,
)

internal inline fun <reified T> json(value: T): JsonElement = tupaJson.encodeToJsonElement(value)

private fun word(text: String?) = text?.let(::JsonPrimitive)

data class TripDetails(
  /** The first destination in words, for readers that know only one. */
  val destination: String? = null,
  val destinations: List<TripDestination>? = null,
  val startDay: LocalDate? = null,
  val endDay: LocalDate? = null,
  val timeZone: String? = null,
  val currency: String? = null,
  val budgetMinor: Long? = null,
  /** Settle everything in this currency. Without it, each currency is settled on its own. */
  val settleCurrency: String? = null,
  /** Rates that a person typed: how much one unit of a currency is in [settleCurrency]. */
  val rates: Map<String, Double>? = null,
) {
  internal constructor(
    payload: Payload
  ) : this(
    destination = payload["destination"].text,
    destinations = payload["destinations"].decoded(),
    startDay = dayOf(payload["startDay"].text),
    endDay = dayOf(payload["endDay"].text),
    timeZone = payload["timeZone"].text,
    currency = payload["currency"].text,
    budgetMinor = payload["budgetMinor"].whole,
    settleCurrency = payload["settleCurrency"].text,
    rates = payload["rates"].decoded(),
  )

  /** Null clears a field. */
  internal val payload: Map<String, JsonElement?>
    get() =
      mapOf(
        "destination" to word(destination),
        "destinations" to destinations?.let { json(it) },
        "startDay" to word(startDay?.toString()),
        "endDay" to word(endDay?.toString()),
        "timeZone" to word(timeZone),
        "currency" to word(currency),
        "budgetMinor" to budgetMinor?.let(::JsonPrimitive),
        "settleCurrency" to word(settleCurrency),
        "rates" to rates?.let { json(it) },
      )
}

/** A trip without what is planned in it. */
data class Trip(
  val record: Record,
  val title: String,
  val details: TripDetails,
  val destinations: List<TripDestination>,
  /** The grain picture. It stands in when there is no photo, or no connection to load it. */
  val scene: SceneChoice,
  val photo: WorldPhoto?,
  /** An own picture instead: [assetId] names the file, [cover] says what it is like. */
  val assetId: String?,
  val cover: TripCover?,
  /** The person chose the drawing, so nothing else puts a photo there. */
  val drawn: Boolean,
  val timeZone: ZoneId,
  val phase: Phase,
  /** The first one made the trip. */
  val people: List<Person>,
  /** Who uses the app. Null right after they joined the trip of someone else. */
  val me: Person?,
  /** Who owns the trip, when it is someone else. */
  val owner: String?,
  val readOnly: Boolean,
) {
  val id
    get() = record.id

  /** Whether this day is one of the trip. */
  fun covers(day: LocalDate): Boolean {
    val first = details.startDay ?: return false
    return day >= first && day <= (details.endDay ?: first)
  }

  val zoneId
    get() = record.zoneId

  fun name(person: String) = people.find { it.id == person }?.name ?: "?"

  companion object {
    /** The current trip, then the nearest ahead, then those without dates, then the most recent. */
    fun all(
      records: List<Record>,
      now: Instant = Instant.now(),
      viewer: Viewer = Viewer(),
    ): List<Trip> {
      val zones = records.groupBy { it.zoneId }
      fun near(trip: Trip) = trip.details.startDay?.toEpochDay() ?: Long.MIN_VALUE
      return records
        .filter { it.type == "tupa.trip" }
        .map { tripOf(it, zones.getValue(it.zoneId), now, viewer) }
        .sortedWith(
          compareBy<Trip> { it.phase.rank }
            .thenBy { if (it.phase == Phase.Past) -near(it) else near(it) }
            .thenBy(byCreation) { it.record }
        )
    }
  }
}

@Serializable
enum class StopStatus(val id: String) {
  @SerialName("planned") Planned("planned"),
  @SerialName("booked") Booked("booked"),
  @SerialName("maybe") Maybe("maybe"),
}

/** What a booking costs. It is not an expense until someone adds it as one. */
@Serializable data class Price(val minor: Long, val currency: String)

/** The booking and everything else about a plan that is not needed at first. */
data class StopDetails(
  val address: String? = null,
  val latitude: Double? = null,
  val longitude: Double? = null,
  /** Nothing said means planned. */
  val status: StopStatus? = null,
  val confirmation: String? = null,
  val link: String? = null,
  /** The number of a flight or train, and the seat on it. */
  val number: String? = null,
  val seat: String? = null,
  /** The airline or railway, whom it was booked with, and the room of a stay. */
  val carrier: String? = null,
  val provider: String? = null,
  val room: String? = null,
  val price: Price? = null,
  /** Who takes part. Nothing said means everyone. */
  val people: List<String>? = null,
) {
  internal constructor(
    payload: Payload
  ) : this(
    address = payload["address"].text,
    latitude = payload["latitude"].number,
    longitude = payload["longitude"].number,
    status = StopStatus.entries.find { it.id == payload["status"].text },
    confirmation = payload["confirmation"].text,
    link = payload["link"].text,
    number = payload["number"].text,
    seat = payload["seat"].text,
    carrier = payload["carrier"].text,
    provider = payload["provider"].text,
    room = payload["room"].text,
    price = payload["price"].decoded(),
    people = payload["people"].list?.mapNotNull { it.text },
  )

  /** Null clears a field. */
  internal val payload: Map<String, JsonElement?>
    get() =
      mapOf(
        "address" to filled(address),
        "latitude" to latitude?.let(::JsonPrimitive),
        "longitude" to longitude?.let(::JsonPrimitive),
        "status" to filled(status?.id),
        "confirmation" to filled(confirmation),
        "link" to filled(link),
        "number" to filled(number),
        "seat" to filled(seat),
        "carrier" to filled(carrier),
        "provider" to filled(provider),
        "room" to filled(room),
        "price" to price?.let { json(it) },
        "people" to people?.let { json(it) },
      )
}

data class Stop(
  val record: Record,
  val title: String,
  val kind: StopKind,
  val start: Instant,
  val end: Instant?,
  val timeZone: ZoneId,
  val endTimeZone: ZoneId,
  val place: String?,
  val notes: String?,
  val details: StopDetails,
  /** The day is decided and the time is not. [start] then holds noon. */
  val anytime: Boolean,
) {
  val id
    get() = record.id

  val day: LocalDate = start.day(timeZone)
  val endDay: LocalDate? = end?.day(endTimeZone)

  /** Someone who typed a flight by hand did not say where its last clock stands. */
  val knowsLength
    get() = kind != StopKind.Flight || record.payload["itineraryV1"].fields?.get("endTimeZone") != null

  /** Both ends of a journey, which the title or the place names: "Kyoto to Nara", "PVG → HND". */
  val ends: Pair<String, String?>
    get() {
      for (text in listOfNotNull(place, title)) {
        val (from, to) = text.split(between).takeIf { it.size == 2 } ?: continue
        if (from.isNotEmpty() && to.isNotEmpty()) return from to to
      }
      // "To Nara" from a station says as much.
      val towards = toward.find(title)?.let { title.substring(it.range.last + 1) }
      return if (place != null && !towards.isNullOrEmpty()) place to towards else title to null
    }

  internal companion object {
    private val between = Regex("""\s*[→➔]\s*|\s+to\s+|\s*(?:到|至|开往|飞往)\s*""")
    private val toward = Regex("""^(?:[Tt][Oo]\s+|去|到|往)""")

    fun of(record: Record): Stop? {
      val details = record.payload["itineraryV1"].fields ?: return null
      val zone = zoneOf(details["timeZone"].text) ?: return null
      return Stop(
        record = record,
        title = record.payload["title"].text.orEmpty(),
        kind = StopKind.of(details["kind"].text),
        start = instantOf(record.payload["start"].text) ?: return null,
        end = instantOf(record.payload["end"].text),
        timeZone = zone,
        endTimeZone = zoneOf(details["endTimeZone"].text) ?: zone,
        place = details["place"].text,
        notes = details["notes"].text,
        details = StopDetails(details),
        anytime = record.payload["anytime"].flag ?: false,
      )
    }
  }
}

/** Somewhere to go or something to do without a day yet. */
data class Idea(
  val record: Record,
  val name: String,
  val kind: StopKind,
  val notes: String?,
  val point: Point? = null,
  val address: String? = null,
  /** What a plan has and the fields above don't, such as a booking. It waits for a day. */
  val planned: Planned? = null,
) {
  val id
    get() = record.id
}

/** Everything that an idea knows for the day it becomes a plan. */
data class Planned(
  val place: String? = null,
  val notes: String? = null,
  val time: LocalTime? = null,
  val endTime: LocalTime? = null,
  val details: StopDetails = StopDetails(),
  val timeZone: ZoneId? = null,
  val endTimeZone: ZoneId? = null,
) {
  /** Null where the fields of the idea itself say everything. */
  internal val payload: JsonElement?
    get() {
      val kept =
        details.payload.filterValues { it != null } +
          listOf("time" to clockText(time), "endTime" to clockText(endTime)).filter { it.second != null }
      if (kept.keys.all { it in setOf("address", "latitude", "longitude") }) return null
      val words =
        mapOf(
          "place" to filled(place),
          "notes" to filled(notes),
          "timeZone" to word(timeZone?.id),
          "endTimeZone" to word(endTimeZone?.id),
        )
      return known(kept + words)
    }

  internal companion object {
    /**
     * [said] is what the idea says now. An app that doesn't know these fields may have changed it,
     * and then its words count.
     */
    fun of(payload: Payload, said: String?): Planned {
      val place = payload["place"].text
      val notes = payload["notes"].text
      val same = words(place, notes) == said
      return Planned(
        place = place.takeIf { same },
        notes = if (same) notes else said,
        time = clockOf(payload["time"].text),
        endTime = clockOf(payload["endTime"].text),
        details = StopDetails(payload),
        timeZone = zoneOf(payload["timeZone"].text),
        endTimeZone = zoneOf(payload["endTimeZone"].text),
      )
    }

    fun of(stop: Stop) =
      Planned(
        stop.place,
        stop.notes,
        stop.start.clock(stop.timeZone).takeUnless { stop.anytime },
        stop.end?.clock(stop.endTimeZone),
        stop.details,
        stop.timeZone,
        stop.endTimeZone,
      )

    /** The place and the notes in the one field that every app shows for an idea. */
    fun words(place: String?, notes: String?): String? =
      listOfNotNull(place, notes)
        .map { it.trim() }
        .filter { it.isNotEmpty() }
        .joinToString("\n")
        .ifEmpty { null }

    private fun clockOf(text: String?) =
      text?.let { runCatching { LocalTime.parse(it) }.getOrNull() }

    private fun clockText(time: LocalTime?) =
      word(time?.truncatedTo(ChronoUnit.MINUTES)?.toString())
  }
}

data class TripTask(val id: String, val title: String, val done: Boolean)

data class Expense(
  val id: String,
  val purchase: Purchase,
  /** A payment for it was recorded. The server then refuses any change to it. */
  val locked: Boolean,
)

private val byCreation = compareBy<Record> { it.createdAt }.thenBy { it.id }

private fun tripOf(record: Record, zone: List<Record>, now: Instant, viewer: Viewer): Trip {
  val payload = record.payload
  val details = TripDetails(payload["tripV1"].fields ?: Payload(emptyMap()))
  val timeZone = zoneOf(details.timeZone) ?: ZoneId.systemDefault()
  val people =
    zone
      .filter { it.type == "tupa.participant" }
      .sortedWith(byCreation)
      .map {
        Person(
          id = it.id,
          name = it.payload["name"].text.orEmpty(),
          emoji = it.payload["emoji"].text,
          assetId = it.payload["assetId"].text,
          member = it.payload["member"].text,
        )
      }
  val access = viewer.joined[record.zoneId]
  return Trip(
    record = record,
    title = payload["title"].text.orEmpty(),
    details = details,
    destinations = destinationsOf(details),
    scene = SceneChoice.entries.find { it.id == payload["scene"].text } ?: SceneChoice.Arch,
    photo = payload["photo"].decoded(),
    assetId = payload["assetId"].text,
    cover = payload["cover"].decoded(),
    drawn = payload["drawn"].flag ?: false,
    timeZone = timeZone,
    phase = phaseOf(details, now.day(timeZone)),
    people = people,
    me =
      viewer.me?.let { id -> people.find { it.member == id } }
        ?: if (access == null) people.firstOrNull() else null,
    owner = access?.owner?.name,
    readOnly = access?.role == JoinedZone.Role.View,
  )
}

/** Older trips have one destination in words. */
private fun destinationsOf(details: TripDetails): List<TripDestination> {
  if (!details.destinations.isNullOrEmpty()) return details.destinations
  val words = details.destination?.takeIf { it.isNotEmpty() } ?: return emptyList()
  val parts = words.split(',', '，').map { it.trim() }.filter { it.isNotEmpty() }
  return listOf(
    TripDestination(
      name = parts.firstOrNull() ?: words,
      detail = parts.drop(1).joinToString(", ").ifEmpty { null },
      timeZone = details.timeZone ?: PlaceGuess.of(words)?.timeZone,
    )
  )
}

private fun phaseOf(details: TripDetails, today: LocalDate): Phase {
  val start = details.startDay ?: return Phase.Undated
  val last = details.endDay ?: start
  return when {
    today < start -> Phase.Upcoming(today.daysUntil(start))
    today > last -> Phase.Past
    else -> Phase.Now(start.daysUntil(today) + 1, start.daysUntil(last) + 1)
  }
}

/** Everything in one trip. */
data class TripPlan(
  val trip: Trip,
  /** Every day of the trip, plus any day outside its dates that has something on it. */
  val days: List<Date>,
  val ideas: List<Idea>,
  val papers: List<Paper>,
  val tasks: List<TripTask>,
  /** The latest day first. */
  val expenses: List<Expense>,
  /** Payments that were not taken back. */
  val payments: List<Payment>,
  val next: Stop?,
) {
  data class Date(val day: LocalDate, val stops: List<Stop>)

  val stops
    get() = days.flatMap { it.stops }

  private val bills
    get() = expenses.associate { it.id to it.purchase }

  /**
   * How long people usually stay in a hotel that they add on this day: until the next one, or until
   * they go home. Whoever travels through several places stays one night until they say more.
   */
  fun usualNights(day: LocalDate): Int {
    val last = trip.details.endDay ?: return 1
    if (nights(day).isNotEmpty() || trip.destinations.size > 1) return 1
    val stays = stops.filter { it.kind == StopKind.Stay }.map { it.day }
    if (stays.any { it == day }) return 1
    return maxOf(1, day.daysUntil((stays.filter { it > day } + last).min()))
  }

  /**
   * Nights of the trip without a hotel and not on the way. Only a gap beside other hotels is one:
   * whoever wrote down none may sleep at home or with friends.
   */
  val openNights: List<LocalDate>
    get() {
      val start = trip.details.startDay ?: return emptyList()
      val end = trip.details.endDay ?: return emptyList()
      if (stops.none { it.kind == StopKind.Stay }) return emptyList()
      val nights =
        stops.filter {
          it.kind == StopKind.Stay || it.kind in setOf(StopKind.Flight, StopKind.Train, StopKind.Transport)
        }
      return List(maxOf(0, start.daysUntil(end).toInt())) { start.plusDays(it.toLong()) }
        .filter { night -> nights.none { it.day <= night && (it.endDay ?: it.day) > night } }
    }

  /** Another place to stay for some of the same nights. Someone who only compares hotels has none. */
  fun otherStay(day: LocalDate, nights: Int, own: String?): Stop? =
    stops.find {
      it.id != own &&
        it.kind == StopKind.Stay &&
        it.details.status != StopStatus.Maybe &&
        it.day < day.plusDays(nights.toLong()) &&
        (it.endDay ?: it.day) > day
    }

  /** Where the night of this day is spent, unless its own plans say so. */
  fun nights(day: LocalDate): List<Stop> =
    stops.filter { it.kind == StopKind.Stay && it.day < day && (it.endDay ?: day) > day }

  /** The day to show when a trip opens: today during the trip, otherwise its first day. */
  fun openingDay(now: Instant = Instant.now()): LocalDate? {
    val today = now.day(trip.timeZone)
    return if (days.any { it.day == today }) today else days.firstOrNull()?.day
  }

  val owed: List<Transfer>
    get() = transfers(bills, payments.map { it.repayment })

  /** The currencies that need a rate for [currency], and the days they were paid on. */
  fun rateNeeds(currency: String): List<WorldRateNeed> =
    expenses
      .map { it.purchase }
      .filter { it.currency != currency }
      .groupBy { it.currency }
      .toSortedMap()
      .map { (from, paid) ->
        WorldRateNeed(from, currency, paid.minOf { it.day }, paid.maxOf { it.day })
      }

  /**
   * What was spent and who owes whom: in one currency when the trip settles in one and every rate
   * is known, otherwise in each currency. A rate that a person typed counts for every day.
   */
  fun settlement(found: Rates): Settlement {
    val target = trip.details.settleCurrency ?: return Settlement(spent, owed)
    val rates = Rates { currency, day ->
      trip.details.rates?.get(currency) ?: found.of(currency, day)
    }
    val bills = bills
    if (bills.isNotEmpty()) {
      val spent = total(bills.values, target, rates)
      val owed = transfers(owed, bills, target, rates)
      if (spent != null && owed != null) {
        val converted = bills.values.any { it.currency != target }
        return Settlement(listOf(target to spent), owed, converted = converted)
      }
    }
    val unknown = rateNeeds(target).filter { rates.of(it.from, it.end) == null }.map { it.from }
    return Settlement(spent, owed, unknown)
  }

  /** What was spent in each currency, the currency of the trip first. */
  val spent: List<Pair<String, Long>>
    get() =
      expenses
        .groupBy({ it.purchase.currency }) { it.purchase.totalMinor }
        .map { it.key to it.value.sum() }
        .sortedWith(compareBy({ it.first != trip.details.currency }, { it.first }))

  /**
   * What of everything was for [person], in one currency. Null while it can't be said in one: the
   * trip does not settle in it, or a rate is missing.
   */
  fun share(person: String, currency: String, found: Rates): Long? =
    expenses.sumOf { (_, purchase) ->
      val minor = purchase.shares.find { it.participant == person }?.minor ?: 0
      val rate =
        when {
          minor == 0L || purchase.currency == currency -> 1.0
          trip.details.settleCurrency != currency -> null
          else -> trip.details.rates?.get(purchase.currency) ?: found.of(purchase.currency, purchase.day)
        }
      convert(minor, purchase.currency, currency, rate ?: return null)
    }

  companion object {
    fun of(
      id: String,
      records: List<Record>,
      now: Instant = Instant.now(),
      viewer: Viewer = Viewer(),
    ): TripPlan? {
      val header = records.find { it.id == id && it.type == "tupa.trip" } ?: return null
      val zone = records.filter { it.zoneId == header.zoneId }
      val types = zone.sortedWith(byCreation).groupBy { it.type }
      fun all(type: String) = types[type].orEmpty()
      val trip = tripOf(header, zone, now, viewer)

      val stops = (all("tupa.event") + all("tupa.booking")).mapNotNull(Stop::of).sortedBy { it.start }
      val own = stops.groupBy { it.day }
      val planned =
        trip.details.startDay?.let { it.through(trip.details.endDay ?: it) }.orEmpty()
      val days =
        (own.keys + planned).sorted().map { day ->
          val (later, timed) = own[day].orEmpty().partition { it.anytime }
          Date(day, timed + later)
        }

      val reversed =
        all("tupa.repaymentReversal").mapNotNull { record ->
          record.payload["reversal"].fields?.get("repaymentId").text
        }
      val payments =
        all("tupa.repayment").mapNotNull { record ->
          record.payload["repayment"].decoded<Repayment>()?.let { Payment(record.id, it) }
        }
      val settled = payments.map { it.repayment.purchaseId }.toSet()

      return TripPlan(
        trip = trip,
        days = days,
        ideas =
          all("tupa.place").map {
            val kind = StopKind.of(it.payload["kind"].text)
            Idea(
              it,
              it.payload["name"].text.orEmpty(),
              kind,
              it.payload["notes"].text,
              it.payload["location"].fields?.let { at -> pointOf(at["lat"].number, at["lng"].number) },
              it.payload["address"].text,
              it.payload["planV1"].fields?.let { kept -> Planned.of(kept, it.payload["notes"].text) },
            )
          },
        papers = all("tupa.file").mapNotNull(Paper::of),
        tasks =
          all("tupa.task").map {
            TripTask(it.id, it.payload["title"].text.orEmpty(), it.payload["done"].flag ?: false)
          },
        expenses =
          all("tupa.purchase")
            .mapNotNull { record ->
              record.payload["purchase"].decoded<Purchase>()?.let {
                Expense(record.id, it, locked = record.id in settled)
              }
            }
            .sortedByDescending { it.purchase.day },
        payments = payments.filter { it.id !in reversed },
        // Someone is on a flight until it lands, but does not wait for a hotel to end.
        next =
          stops.find {
            val until = if (it.kind == StopKind.Stay) it.start else it.end ?: it.start
            !it.anytime && until >= now
          },
      )
    }
  }
}

/** The expense for the price of a plan, so that nobody adds it twice. */
fun TripPlan.expenseOf(stop: Stop): Expense? {
  val price = stop.details.price ?: return null
  return expenses.find { (_, purchase) ->
    purchase.totalMinor == price.minor &&
      purchase.currency == price.currency &&
      purchase.title.orEmpty().trim().equals(stop.title.trim(), ignoreCase = true)
  }
}
