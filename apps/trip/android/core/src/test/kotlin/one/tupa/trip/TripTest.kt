package one.tupa.trip

import java.io.File
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.messages.Messages
import one.tupa.time.Schedule
import one.tupa.records.JoinedZone
import one.tupa.records.RecordStore
import one.tupa.records.Write
import one.tupa.records.tupaJson
import one.tupa.time.ComputerPatterns
import one.tupa.time.Days
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.world.WorldFlight
import one.tupa.world.Spots

internal fun formats(language: String, halfDays: Boolean = false) =
  Formats(Days(tripMessages(language), ComputerPatterns, halfDays))

private val now = Instant.parse("2027-04-06T00:00:00Z")
private val tokyo = ZoneId.of("Asia/Tokyo")

private fun day(text: String) = LocalDate.parse(text)

private fun time(text: String) = LocalTime.parse(text)

private fun details(start: String, end: String) =
  TripDetails(startDay = day(start), endDay = day(end), timeZone = "Asia/Tokyo")

/** The same cases as `web/core/core.test.ts`, so every app treats a trip the same way. */
class TripTest {
  private val store = RecordStore()
  private val input = TripInput("Kyoto", details("2027-04-05", "2027-04-07"), SceneChoice.Tower)
  private val id = store.createTrip(input, listOf("Lin", "Mia")).id
  private val lunch = StopInput("Lunch", StopKind.Meal, day("2027-04-06"), time("12:30"))

  private fun RecordStore.read(id: String, viewer: Viewer = Viewer()) =
    TripPlan.of(id, content.value.records, now, viewer)!!

  private val plan
    get() = store.read(id)

  private val trip
    get() = plan.trip

  private val today
    get() = plan.days[1].stops

  @Test
  fun listsEveryDay() {
    store.saveStop(trip, lunch)
    assertEquals(listOf(5, 6, 7), plan.days.map { it.day.dayOfMonth })
    assertEquals(listOf(0, 1, 0), plan.days.map { it.stops.size })
    assertEquals(day("2027-04-06"), plan.openingDay(now))
    assertEquals(Phase.Now(2, 3), trip.phase)
    assertEquals("Lunch", plan.next?.title)
  }

  @Test
  fun takesChangesBack() {
    val out = store.addStop(trip, lunch)
    val stop = plan.next!!
    val undo = store.change(trip, lunch.copy(title = "Supper", endTime = time("19:00")), stop, null)
    assertEquals("Supper", plan.next?.title)
    undo()
    assertEquals(stop.record.payload, plan.next?.record?.payload)
    out()
    assertNull(plan.next)

    val open = lunch.copy(day = null, time = null)
    val gone = store.addStop(trip, open)
    val idea = plan.ideas.single()
    val back = store.change(trip, open.copy(notes = "Cash"), null, idea)
    assertEquals("Cash", plan.ideas.single().notes)
    back()
    assertEquals(idea.record.payload, plan.ideas.single().record.payload)
    gone()
    assertTrue(plan.ideas.isEmpty())

    val off = store.addTask(trip, "Adapter")
    assertEquals(1, plan.tasks.size)
    off()
    assertTrue(plan.tasks.isEmpty())
  }

  @Test
  fun knowsFreeTime() {
    val day = lunch.day!!
    fun add(kind: StopKind, from: Int, to: Int) =
      store.addStop(trip, StopInput("$from", kind, day, LocalTime.of(from, 0), endTime = LocalTime.of(to, 0)))
    add(StopKind.Activity, 9, 15)
    add(StopKind.Meal, 12, 13)
    add(StopKind.Meal, 16, 17)
    val timed = plan.days.single { it.day == day }.stops
    val between = pauses(timed)
    assertEquals(listOf(null, -180, 60), between.map { it?.free })
    assertEquals("9", between[1]?.clash?.title)
    assertEquals(LocalTime.of(18, 0), freeEvening(timed, day, trip.timeZone, Instant.EPOCH))
    assertEquals(timed[0].id, plan.cameFrom(timed[1])?.id)
    assertEquals(null, plan.cameFrom(timed[0]))
    assertEquals(listOf(0, 10, 35, null), listOf(0.05, 0.5, 2.0, 5.0).map(::onFoot))
    assertTrue(Schedule.gap(-1, false, false).clash)
    assertEquals(0, Schedule.gap(59, false, false).free)
    assertEquals(LocalTime.of(18, 30), Schedule.evening(LocalTime.of(18, 5), null))
    assertEquals(LocalTime.of(18, 30), Schedule.evening(LocalTime.NOON, LocalTime.of(18, 5)))
    assertEquals(20, onFoot(1.0))
    assertNull(onFoot(5.0))
    assertEquals(null, freeEvening(emptyList(), day, trip.timeZone, Instant.EPOCH))

    store.addStop(trip, StopInput("Somewhere", StopKind.Activity))
    assertEquals(listOf("Somewhere"), plan.ideasFor(day, LocalTime.of(17, 0)).map { it.name })
    assertEquals(emptyList(), plan.ideasFor(day, null))
  }

  @Test
  fun preservesMinorUnitsInDrafts() {
    assertEquals(42L, splitShares(42, emptyList()).second)
    assertFalse(isUneven(emptyList()))
    val (shares, _) = splitShares(1000, listOf("c", "b", "a"), mapOf("b" to 201L))
    assertEquals(listOf(201L, 400L, 399L), shares.map { it.minor })
    val large = equalShares(9_007_199_254_740_991, listOf("b", "c", "a"))
    assertEquals(listOf(3_002_399_751_580_331L, 3_002_399_751_580_330L, 3_002_399_751_580_330L), large.map { it.minor })
  }

  @Test
  fun splitsByOwnAmounts() {
    fun split(among: List<String>, own: Map<String, Long>): Pair<Map<String, Long>, Long> {
      val (shares, left) = splitShares(1000, among, own)
      return shares.associate { it.participant to it.minor } to left
    }
    assertEquals(mapOf("a" to 250L, "b" to 500L, "c" to 250L) to 0L, split(listOf("a", "b", "c"), mapOf("b" to 500L)))
    assertEquals(200L, split(listOf("a", "b"), mapOf("a" to 300L, "b" to 500L)).second)
    assertEquals(-200L, split(listOf("a", "b"), mapOf("a" to 1200L)).second)
    assertEquals(listOf(null, 0L, 0L, 1250L), listOf("", "0", "0.00", "12.5").map { parseShare(it, "USD") })

    val (lin, mia) = trip.people.map { it.id }
    val input = ExpenseInput("Dinner", 9_000, "JPY", lunch.day!!, lin, listOf(lin, mia), mapOf(mia to 2_000))
    val _ = store.saveExpense(trip, input)
    val saved = plan.expenses.single()
    assertEquals(7_000L, saved.purchase.shares.find { it.participant == lin }?.minor)
    val values = ExpenseValues.of(plan, "JPY", saved)
    assertEquals(mapOf(lin to "7000", mia to "2000"), values.own)
    assertEquals("form.over", values.copy(price = "8000").shareMistake?.text)
    val _ = store.saveExpense(trip, input.copy(own = null), saved)
    assertFalse(isUneven(plan.expenses.single().purchase.shares))
  }

  @Test
  fun keepsHowLongAPlanLasts() {
    fun end(start: String, end: String?, next: String, kind: StopKind = StopKind.Meal) =
      StopValues("JPY", kind = kind, time = time(start), endTime = end?.let(::time)).movedEnd(time(next))
    assertEquals(time("21:45"), end("19:30", "21:00", "20:15"))
    assertEquals(time("21:30"), end("22:00", "00:30", "19:00"))
    assertEquals(time("00:30"), end("19:30", "21:00", "23:00"))
    assertNull(end("19:30", null, "20:00"))
    // A hotel has a time to arrive and one to leave.
    assertEquals(time("11:00"), end("15:00", "11:00", "16:00", StopKind.Stay))
  }

  /** A hotel does not stay "on now" for days, but a flight is until it lands. */
  @Test
  fun doesNotWaitForAHotelToEnd() {
    store.saveStop(
      trip,
      StopInput(
        "Hotel",
        StopKind.Stay,
        day("2027-04-05"),
        time("15:00"),
        time("11:00"),
        day("2027-04-07"),
      ),
    )
    assertNull(plan.next)
    assertEquals(1, plan.nights(day("2027-04-06")).size)
    val flight = StopInput("Flight", StopKind.Flight, lunch.day, time("08:00"), time("10:00"))
    store.saveStop(trip, flight)
    assertEquals("Flight", plan.next?.title)
  }

  /** It lands before it left, by the clocks of the two airports. */
  @Test
  fun aFlightBringsItsAirports() {
    val from = WorldFlight.End("Haneda", "HND", "Tokyo", 35.55, 139.78, "Asia/Tokyo", lunch.day!!, "16:55", "3")
    val to = from.copy(airport = "LAX", city = "Los Angeles", timeZone = "America/Los_Angeles", time = "09:55")
    val flight = WorldFlight("NH 106", "ANA", from, to)
    val empty = StopValues("JPY", StopKind.Flight, lunch.day, details = StopDetails(number = "nh 106"))
    val form = Layers(empty).fly(flight, "Terminal 3")
    assertEquals("Tokyo → Los Angeles", flight.title)
    fun save(form: Layers<StopValues>) =
      store.saveStop(trip, (form.values.input(flight.title, plan) as Checked.Ready).input)
    save(form)
    val saved = today.single()
    assertEquals(Triple("Haneda", "Terminal 3", "ANA"), Triple(saved.place, saved.details.address, saved.details.carrier))
    assertEquals(9 * 60L, Duration.between(saved.start, saved.end).toMinutes())
    // With another number it is another flight, whose airports nobody asked for.
    val other = form.with(StopValues.Number, "NH 107").values.input("Other", plan) as Checked.Ready
    assertNull(other.input.endTimeZone)
  }

  @Test
  fun knowsTheNumberOfAFlight() {
    assertEquals(listOf("NH 106", "U2-4123", "BA7A"), listOf(" nh 106", "u2-4123", "ba7a").map(::flightNumber))
    assertEquals(listOf(null, null, null, null), listOf(null, "", "123 456", "Haneda").map(::flightNumber))
  }

  @Test
  fun ideaBecomesPlanAndBack() {
    store.saveStop(trip, lunch.copy(day = null, notes = "Cash only"))
    val idea = plan.ideas.single()
    store.saveStop(trip, lunch.copy(notes = idea.notes), idea = idea)
    assertTrue(plan.ideas.isEmpty())
    assertEquals("Cash only", today.single().notes)
    store.saveStop(trip, lunch.copy(day = null), stop = today.single())
    assertEquals(0 to 1, today.size to plan.ideas.size)
  }

  @Test
  fun anytimeComesLastAndDropsItsEnd() {
    store.saveStop(trip, lunch.copy(endTime = time("13:30")))
    store.saveStop(trip, lunch.copy(title = "Dinner", time = time("19:00")))
    store.saveStop(trip, lunch.copy(time = null), stop = today[0])
    assertEquals(listOf("Dinner", "Lunch"), today.map { it.title })
    assertTrue(today[1].anytime && today[1].end == null)
  }

  @Test
  fun endsAfterMidnight() {
    store.saveStop(trip, lunch.copy(time = time("22:00"), endTime = time("00:30")))
    assertEquals(day("2027-04-07"), today.single().endDay)
  }

  @Test
  fun movesPlansWithTheTrip() {
    store.saveStop(trip, lunch)
    store.updateTrip(plan, input.copy(details = details("2027-05-05", "2027-05-07")))
    assertEquals(day("2027-05-06"), plan.days[1].day)
    assertEquals(time("12:30"), today.single().start.clock(tokyo))
  }

  /** A trip that gets longer leaves its bookings alone, and undo brings the dates back. */
  @Test
  fun keepsPlansWhenOneEndMoves() {
    store.saveStop(trip, lunch)
    fun save(from: String, to: String) = store.updateTrip(plan, input.copy(details = details(from, to)))
    save("2027-04-04", "2027-04-07")
    assertEquals(day("2027-04-06"), plan.next?.day)
    save("2027-04-03", "2027-04-08")
    assertEquals(day("2027-04-06"), plan.next?.day)
    val undo = save("2027-04-10", "2027-04-16")!!
    assertEquals(day("2027-04-13"), plan.next?.day)
    undo()
    assertEquals(day("2027-04-06"), plan.next?.day)
    assertEquals(day("2027-04-03") to day("2027-04-08"), trip.details.startDay to trip.details.endDay)
    assertNull(save("2027-04-03", "2027-04-08"))
  }

  @Test
  fun saysWhatNewDatesDoToThePlans() {
    fun note(from: String, to: String) = plan.datesNote(details(from, to))
    assertNull(note("2027-04-06", "2027-04-08"))
    val train =
      lunch.copy(kind = StopKind.Train, day = day("2027-04-07"), details = StopDetails(status = StopStatus.Booked))
    store.saveStop(trip, lunch)
    for ((index, title) in listOf("A", "B", "C", "D").withIndex()) {
      store.saveStop(trip, train.copy(title = title, time = time("08:0$index")))
    }
    assertNull(note("2027-04-05", "2027-04-07"))
    assertEquals(DatesNote(true, "A, B, C +1", null), note("2027-04-07", "2027-04-09"))
    assertEquals(DatesNote(false, null, "A, B, C +1"), note("2027-04-05", "2027-04-06"))
  }

  @Test
  fun knowsHowLongSomeoneStays() {
    assertEquals(2, plan.usualNights(day("2027-04-05")))
    assertEquals(1, plan.usualNights(day("2027-04-07")))
    val inn = lunch.copy(title = "Inn", kind = StopKind.Stay, day = day("2027-04-06"), endDay = day("2027-04-07"))
    store.saveStop(trip, inn.copy(endTime = time("11:00")))
    assertEquals(1, plan.usualNights(day("2027-04-05")))
    assertEquals(1, plan.usualNights(day("2027-04-06")))
  }

  @Test
  fun countsTheNightsWithoutAPlaceToStay() {
    assertEquals(emptyList<LocalDate>(), plan.openNights)
    val inn = lunch.copy(title = "Inn", kind = StopKind.Stay, day = day("2027-04-06"), endDay = day("2027-04-07"))
    store.saveStop(trip, inn.copy(endTime = time("11:00")))
    assertEquals(listOf(day("2027-04-05")), plan.openNights)
    // Another hotel for the same night is worth a word, one for the night before is not.
    val other = plan.otherStay(day("2027-04-05"), 2, null)
    assertEquals("Inn" to null, other?.title to plan.otherStay(day("2027-04-05"), 1, null))
    assertEquals(null, plan.otherStay(day("2027-04-06"), 1, other?.id))
    val bus = inn.copy(title = "Night bus", kind = StopKind.Transport, day = day("2027-04-05"), endDay = day("2027-04-06"))
    store.saveStop(trip, bus.copy(endTime = time("07:00")))
    assertEquals(emptyList<LocalDate>(), plan.openNights)
  }

  private val booked =
    StopDetails(confirmation = "KX-88", seat = "12A", price = Price(4_200, "JPY"), latitude = 35.0, longitude = 135.7)

  /** Without a day, a booking waits with everything it knows. */
  @Test
  fun keepsABookingWhileItsDayIsOpen() {
    store.saveStop(
      trip,
      lunch.copy(endTime = time("13:30"), place = "Giro Giro", notes = "Window", details = booked),
    )
    val stop = plan.next!!
    val undo = store.shelve(trip, stop, StopInput("Lunch", StopKind.Meal, place = stop.place, notes = stop.notes))
    val idea = plan.ideas.single()
    assertEquals("Giro Giro\nWindow", idea.notes)
    assertEquals(booked to 35.0, idea.planned?.details to idea.point?.latitude)
    // The form of an idea shows all of it.
    val form = StopValues.of(plan, "USD", idea = idea)
    assertEquals(listOf<Any?>("Giro Giro", "Window", time("12:30"), "4200"), listOf(form.place, form.notes, form.time, form.price))
    val back = store.schedule(trip, idea, day("2027-04-07"))
    val after = plan.next!!
    assertEquals(day("2027-04-07"), after.day)
    assertEquals(time("12:30") to time("13:30"), after.start.clock(tokyo) to after.end?.clock(tokyo))
    assertEquals(Triple("Giro Giro", "Window", booked), Triple(after.place, after.notes, after.details))
    back()
    undo()
    assertTrue(plan.ideas.isEmpty())
    assertEquals(day("2027-04-06"), plan.next?.day)
  }

  @Test
  fun forgetsWhatSomeoneEmptiedInAnIdea() {
    val open = lunch.copy(day = null, time = null, details = StopDetails(confirmation = "KX-88"))
    store.saveStop(trip, open)
    assertEquals("KX-88", plan.ideas.single().planned?.details?.confirmation)
    store.saveStop(trip, open.copy(details = StopDetails()), idea = plan.ideas.single())
    assertNull(plan.ideas.single().planned)
  }

  @Test
  fun believesNewerNotesOfAnotherApp() {
    store.saveStop(trip, lunch.copy(day = null, notes = "Window", details = booked))
    val notes = JsonObject(mapOf("notes" to JsonPrimitive("Terrace")))
    store.write(trip.zoneId, listOf(Write.Update(plan.ideas.single().id, notes)))
    val kept = plan.ideas.single().planned
    assertEquals("Terrace" to "KX-88", kept?.notes to kept?.details?.confirmation)
  }

  /** An assistant may know where an idea is. */
  @Test
  fun anIdeaTakesItsPlaceToTheDay() {
    val at = JsonObject(mapOf("lat" to JsonPrimitive(35.0), "lng" to JsonPrimitive(135.7)))
    val place = mapOf("name" to JsonPrimitive("Tea house"), "address" to JsonPrimitive("1 Lane"), "location" to at)
    store.write(trip.zoneId, listOf(Write.Create("tupa.place", JsonObject(place))))
    store.schedule(trip, plan.ideas.single(), day("2027-04-06"))
    assertEquals(StopDetails("1 Lane", 35.0, 135.7), today.single().details)
  }

  @Test
  fun findsTheExpenseOfAPlan() {
    store.saveStop(trip, lunch.copy(details = booked))
    val who = trip.people.first().id
    val cost = ExpenseInput("Lunch", 900, "JPY", lunch.day!!, who, listOf(who))
    store.saveExpense(trip, cost)
    assertNull(plan.expenseOf(today.single()))
    store.saveExpense(trip, cost.copy(title = " lunch", minor = 4_200))
    assertEquals(4_200L, plan.expenseOf(today.single())?.purchase?.totalMinor)
  }

  /** A plan keeps its hours on another day, and undo brings it back. */
  @Test
  fun movesOnePlan() {
    store.saveStop(trip, lunch.copy(endTime = time("13:30")))
    val before = plan.next!!
    val undo = store.move(trip, before, day("2027-04-07"))
    val after = plan.next!!
    assertEquals(day("2027-04-07"), after.day)
    assertEquals(time("12:30") to time("13:30"), after.start.clock(tokyo) to after.end?.clock(tokyo))
    undo()
    assertEquals(before.start to before.end, plan.next?.start to plan.next?.end)
  }

  @Test
  fun renamesAPerson() {
    val (lin, mia) = trip.people
    store.rename(trip, lin, " Linh ")
    store.rename(trip, mia, "  ")
    assertEquals(listOf("Linh", "Mia"), trip.people.map { it.name })
    store.saveExpense(trip, ExpenseInput("Tea", 800, "JPY", lunch.day!!, lin.id, listOf(lin.id)))
    val tea = plan.expenses.single().purchase
    assertTrue(tea.involves(lin.id) && !tea.involves(mia.id))
  }

  @Test
  fun importedWeightsBreakExactTiesByParticipant() {
    val shares = weightedShares(2, mapOf("c" to 10L, "b" to 3L, "a" to 1L))
    assertEquals(mapOf("b" to 1L, "c" to 1L), shares.associate { it.participant to it.minor })
  }

  @Test
  fun amounts() {
    for ((text, currency, minor) in
      listOf(
        Triple("1,280.5", "EUR", 128_050L),
        Triple("12,50", "EUR", 1_250L),
        Triple("1.280", "EUR", 128_000L),
        Triple("12,800", "JPY", 12_800L),
      )) assertEquals(minor, parseAmount(text, currency), text)
    for (bad in listOf("", "0", "-5", "1.2.3", "12.345,6x", "ten", "٣")) {
      assertNull(parseAmount(bad, "EUR"), bad)
    }
    assertNull(parseAmount("9.5", "JPY"))
    assertEquals(123456789L, parseAmount("1,234,567.89", "USD"))
    assertEquals(128050L, parseAmount("1’280,5", "EUR"))
    assertEquals(9L, parseAmount("0.009", "KWD"))
    assertEquals(9007199254740991L, parseAmount("90071992547409.91", "USD"))
    assertNull(parseAmount("90071992547409.92", "USD"))
    assertNull(parseAmount("1234,567", "EUR"))
    assertNull(parseAmount("1.2.3", "EUR"))
    assertEquals("0.05", amountText(5, "EUR"))
    val examples = listOf(null, 1.1, 0.9, 0.0064, 0.0007).map(::exampleAmount)
    assertEquals(listOf("1", "1", "1", "100", "1000"), examples)
  }

  @Test
  fun anIdeaGoesToADayAndBack() {
    store.saveStop(trip, StopInput("Tea house", StopKind.Activity, notes = "Quiet"))
    val idea = plan.ideas.single { it.name == "Tea house" }
    val undo = store.schedule(trip, idea, day("2027-04-06"))
    val stop = plan.stops.single { it.title == "Tea house" }
    assertEquals(Triple(day("2027-04-06"), true, "Quiet"), Triple(stop.day, stop.anytime, stop.notes))
    assertTrue(plan.ideas.none { it.name == "Tea house" })
    undo()
    assertTrue(plan.stops.none { it.title == "Tea house" })
    assertEquals("Quiet", plan.ideas.single { it.name == "Tea house" }.notes)
    // The same from its form, where the name changed too.
    val named = StopInput("The tea house", StopKind.Activity, day("2027-04-06"))
    val back = store.schedule(trip, plan.ideas.single { it.name == "Tea house" }, named)
    assertEquals("The tea house", plan.stops.single { "tea" in it.title }.title)
    back()
    assertTrue(plan.stops.none { "tea" in it.title } && plan.ideas.any { it.name == "Tea house" })
  }

  @Test
  fun aTaskKeepsItsNameWhenNothingIsTyped() {
    store.addTask(trip, "Adapter")
    fun task() = plan.tasks.single()
    store.rename(trip, task(), "  ")
    assertEquals("Adapter", task().title)
    store.rename(trip, task(), " Two adapters ")
    assertEquals("Two adapters", task().title)
  }

  @Test
  fun cancelsDebtsSettlesAndKeepsHistory() {
    val (lin, mia) = trip.people.map { it.id }
    for ((payer, minor) in listOf(lin to 6_001L, mia to 2_000L)) {
      store.saveExpense(trip, ExpenseInput("Food", minor, "JPY", lunch.day!!, payer, listOf(lin, mia)))
    }
    val transfer = plan.owed.single()
    assertEquals(Triple(mia, lin, 2), Triple(transfer.from, transfer.to, transfer.debts.size))
    assertTrue(transfer.minor in 2_000..2_001)
    assertEquals(listOf("JPY" to 8_001L), plan.spent)
    assertEquals(listOf("JPY" to -transfer.minor), standing(plan.owed, mia))
    assertEquals(4_001L, plan.share(lin, "JPY", { _, _ -> null })?.plus(plan.share(mia, "JPY", { _, _ -> null })!! - 4_000))

    // Paid by mistake: the debt comes back, and the payment is gone from the page.
    val wrong = store.settle(trip, transfer, day("2027-04-07"))
    assertEquals(wrong.toSet(), plan.payments.toSet())
    store.takeBack(trip, wrong, day("2027-04-06"))
    assertEquals(emptyList(), plan.payments)
    assertEquals(transfer.minor, plan.owed.single().minor)

    store.settle(trip, transfer, day("2027-04-07"))
    assertTrue(plan.owed.isEmpty())
    val line = repaid(plan.payments).single()
    assertEquals(Triple(mia, lin, transfer.minor), Triple(line.from, line.to, line.minor))
    assertEquals(listOf(true, true), plan.expenses.map { it.locked })

    val undo = store.removeTrip(plan)
    val left = store.content.value.records
    assertTrue(Trip.all(left, now).isEmpty())
    assertEquals(2, left.count { it.type == "tupa.participant" })
    undo()
    assertEquals(2, plan.expenses.size)
  }

  @Test
  fun samples() {
    for (language in Messages.languages) {
      val store = RecordStore()
      store.addSamples(language, now)
      val trips = Trip.all(store.content.value.records, now)
      assertEquals(
        listOf(Phase.Now(2, 7), Phase.Upcoming(38), Phase.Upcoming(150), Phase.Undated, Phase.Past),
        trips.map { it.phase },
      )
      val plan = store.read(trips[0].id)
      assertTrue(plan.days.size == 7 && plan.ideas.isNotEmpty() && plan.tasks.isNotEmpty())
      assertTrue(plan.owed.isNotEmpty() && plan.trip.destinations.size > 1)
      val flight = plan.stops.first { it.kind == StopKind.Flight }
      assertEquals("Asia/Taipei" to "Asia/Tokyo", flight.timeZone.id to flight.endTimeZone.id)
      assertEquals(time("08:20"), flight.start.clock(flight.timeZone))
      assertNotNull(flight.ends.second)
      assertEquals(1, plan.nights(plan.days[1].day).size)
      val shared = plan.stops.firstNotNullOf { it.details.people }
      assertTrue(shared.all { id -> plan.trip.people.any { it.id == id } })
      assertEquals(7, sampleWeather("JP", now)?.days?.size)
      val today = now.day(ZoneOffset.UTC)
      assertEquals(
        listOf("Forecast", "Usual", "Measured"),
        listOf(1L, 60L, -60L).map { sampleDay(today.plusDays(it), "JP", now)?.kind?.name },
      )
    }
  }

  @Test
  fun namesBothEnds() {
    for ((words, ends) in
      listOf(
        ("Kyoto to Nara" to null) to ("Kyoto" to "Nara"),
        ("Flight" to "PVG → HND") to ("PVG" to "HND"),
        ("去奈良" to "京都") to ("京都" to "奈良"),
        ("上海到东京" to null) to ("上海" to "东京"),
        ("Night train" to null) to ("Night train" to null),
      )) {
      val stop = store.saveStop(trip, StopInput(words.first, StopKind.Train, lunch.day, place = words.second))
      assertEquals(ends, plan.stops.first { it.id == stop }.ends)
    }
  }

  @Test
  fun leadsToAPlace() {
    store.saveStop(trip, StopInput("Tea", StopKind.Meal, day("2027-04-05")))
    val exact = StopDetails(latitude = 35.5, longitude = 135.25)
    store.saveStop(trip, StopInput("Tea & cake", StopKind.Meal, day("2027-04-06"), details = exact))
    val (words, point) = plan.stops.map { MapLinks(it, near = "Kyoto") }
    assertTrue(words.google.endsWith("destination=Tea%2C%20Kyoto"), words.google)
    assertNull(words.uber)
    assertTrue(point.google.endsWith("destination=35.5%2C135.25"))
    assertTrue("nickname%5D=Tea%20%26%20cake" in point.uber!!)
    assertTrue(point.lyft!!.startsWith("lyft://ridetype?id=lyft&destination"))
  }

  @Test
  fun aMapSaysWhatItCannotShow() {
    val day = day("2027-04-05")
    fun at(latitude: Double) = StopDetails(latitude = latitude, longitude = 135.7)
    store.saveStop(trip, StopInput("Temple", StopKind.Activity, day, details = at(35.0)))
    store.saveStop(trip, StopInput("Garden", StopKind.Activity, day, details = at(35.1)))
    store.saveStop(trip, StopInput("Market", StopKind.Activity, day.plusDays(1), details = at(35.2)))
    store.saveStop(trip, StopInput("Slow morning", StopKind.Activity, day))
    store.saveStop(trip, StopInput("Kyoto to Nara", StopKind.Train, day))
    val still = plan.places(Spots.Known(), isDemo = false)
    assertEquals(3 to 0, still.placed.size to still.lost.size)
    // Each day has its own way.
    assertEquals(listOf(2), still.ways().map { it.size })
    assertEquals(emptyList(), still.ways(day.plusDays(1)))
    // Samples look nothing up, and a train lies between places.
    assertEquals(listOf("Slow morning"), plan.places(Spots.Known(), isDemo = true).lost.map { it.title })
    // Ideas stand beside the plans, on no way.
    store.saveStop(trip, StopInput("Tea house", StopKind.Meal, details = at(35.15)))
    store.saveStop(trip, StopInput("Try a public bath", StopKind.Activity))
    val more = plan.places(Spots.Known(), isDemo = true)
    assertEquals(listOf("Tea house"), more.ideas.map { it.stop.title })
    assertEquals(listOf("Try a public bath"), more.lostIdeas.map { it.name })
    assertEquals(3 to listOf(2), more.placed.size to more.ways().map { it.size })
  }

  @Test
  fun takesSeveralPlacesApart() {
    val given = tupaJson.decodeFromString<List<List<String>>>(File("../../shared/Tests/places.json").readText())
    for (line in given)
      assertEquals(line.drop(2), placesIn(line[0], Locale.forLanguageTag(line[1])), line[0])
  }

  @Test
  fun guessesPlacesInEveryLanguage() {
    val given = tupaJson.decodeFromString<List<List<String>>>(File("../../shared/Tests/guesses.json").readText())
    for (line in given) {
      val guess = PlaceGuess.of(line[0])
      assertEquals(line.drop(1), listOf(guess?.timeZone, guess?.currency), line[0])
    }
  }

  @Test
  fun guessesPlaces() {
    for ((text, guess) in
      listOf(
        "京都" to PlaceGuess("Asia/Tokyo", "JPY", SceneChoice.Tower),
        "去冰岛看极光" to PlaceGuess("Atlantic/Reykjavik", "ISK", SceneChoice.Mountain),
        "New York" to PlaceGuess("America/New_York", "USD", SceneChoice.City),
        "Lisbon, Portugal" to PlaceGuess("Europe/Lisbon", "EUR", SceneChoice.Bridge),
        "A week in Kyoto" to PlaceGuess("Asia/Tokyo", "JPY", SceneChoice.Tower),
        "South Africa" to PlaceGuess("Africa/Johannesburg", "ZAR", SceneChoice.Coast),
        "Nowhere" to null,
        "" to null,
      )) assertEquals(guess, PlaceGuess.of(text), text)
  }

  @Test
  fun writesFormats() {
    val en = formats("en")
    assertEquals("€1,280.50" to "¥9,840", en.money(128_050, "EUR") to en.money(9_840, "JPY"))
    // Yen and yuan share a sign, so the one from abroad says where it is from.
    val zh = formats("zh-Hans")
    assertEquals("JP¥9,840" to "¥60", zh.money(9_840, "JPY") to zh.money(6_000, "CNY"))
    assertEquals("CN¥60" to "$60", en.money(6_000, "CNY") to en.money(6_000, "USD"))
    assertEquals("¥30.8M" to "¥9,840", en.sum(30_800_000, "JPY") to en.sum(9_840, "JPY"))
    assertEquals("Tomorrow", en.phase(Phase.Upcoming(1)))
    assertEquals("1 h 30 min", en.duration(90))
    for (language in Messages.languages) {
      assertTrue(formats(language).caption(trip).isNotEmpty(), language)
    }
  }

  @Test
  fun knowsWhoReads() {
    val (zone, id) = store.createTrip(TripInput("T"), listOf("Me", "Ken"))
    val own = store.read(id).trip
    assertEquals(Triple("Me", null, false), Triple(own.me?.name, own.owner, own.readOnly))
    val access = JoinedZone(JoinedZone.Role.View, JoinedZone.Owner("Zoe"))
    val viewer = Viewer("ken", mapOf(zone to access))
    val new = store.read(id, viewer).trip
    assertEquals(Triple(null, "Zoe", true), Triple(new.me, new.owner, new.readOnly))
    store.claim(new, new.people[1], OwnLook("ken", "Ken Mori", "🐨"))
    val known = store.read(id, viewer).trip
    assertEquals("Ken" to "🐨", known.me?.name to known.me?.emoji)
    store.dress(known, known.people[1], file = "face".toByteArray())
    val dressed = store.read(id).trip.people[1]
    assertEquals(null to 64, dressed.emoji to dressed.assetId?.length)
    val patch = JsonObject(mapOf("member" to JsonPrimitive("someone-else")))
    store.write(zone, listOf(Write.Update(known.people[0].id, patch)))
    assertNull(store.read(id, Viewer("other")).trip.me)
    assertEquals(known.people[1].id, store.read(id, viewer).trip.me?.id)
  }

  @Test
  fun takesOverOnlyALookThatSomeoneChose() {
    val id = store.createTrip(TripInput("T"), listOf("Lin", "Mia")).id
    fun trip() = store.read(id).trip
    fun mia() = trip().people[1]
    store.dress(trip(), mia(), emoji = "🐸")
    store.claim(trip(), mia(), OwnLook("mia", "Mia", "🌸"))
    assertEquals("🐸" to "mia", mia().emoji to mia().member)
    store.claim(trip(), mia(), OwnLook("mia", "Mia", "🌸", "a photo".toByteArray(), isChosen = true))
    assertEquals(null to 64, mia().emoji to mia().assetId?.length)
    store.claim(trip(), mia(), OwnLook("mia", "Mia", "🦊", isChosen = true))
    assertEquals("🦊" to null, mia().emoji to mia().assetId)
  }

  @Test
  fun keepsOneLook() {
    fun look(input: TripInput) = store.updateTrip(plan, input).let { trip }
    assertTrue(look(input.copy(drawn = true)).drawn)
    val cover = TripCover(4, 3, "#204060")
    val own = look(input.copy(own = TripInput.OwnPicture("sea".toByteArray(), cover)))
    assertTrue(own.cover == cover && own.assetId != null && !own.drawn)
    assertEquals(own.assetId, look(input.copy(keepsOwn = true)).assetId)
    val drawn = look(input.copy(drawn = true))
    assertTrue(drawn.assetId == null && drawn.cover == null && drawn.drawn)
    assertFalse(look(input).drawn)
  }

  @Test
  fun settlesATripInTheChosenCurrency() {
    val id =
      store.createTrip(TripInput("T", TripDetails(currency = "JPY")), listOf("A", "B")).id
    fun plan() = store.read(id)
    val people = plan().trip.people.map { it.id }
    for ((currency, minor, payer) in listOf(Triple("JPY", 10_000L, 0), Triple("USD", 4_000L, 1))) {
      store.saveExpense(
        plan().trip,
        ExpenseInput(currency, minor, currency, day("2026-06-01"), people[payer], people),
      )
    }
    val nobody = Rates { _, _ -> null }
    assertEquals(listOf("JPY", "USD"), plan().settlement(nobody).spent.map { it.first })
    store.settle(plan().trip, "USD")
    assertEquals(listOf("JPY"), plan().rateNeeds("USD").map { it.from })
    assertEquals(listOf("JPY"), plan().settlement(nobody).unknown)
    val bank = plan().settlement { _, _ -> 0.006 }
    assertEquals(listOf("USD" to 10_000L), bank.spent)
    assertTrue(bank.converted)
    // B owes 30 dollars for the first and gets 20 back for the second.
    assertEquals(listOf(people[1] to 1_000L), bank.owed.map { it.from to it.minor })
    // A typed rate wins, and everything else about the trip stays.
    store.settle(plan().trip, "USD", mapOf("JPY" to 0.01))
    assertEquals(14_000L, plan().settlement { _, _ -> 0.006 }.spent[0].second)
    assertEquals("JPY", plan().trip.details.currency)
    store.settle(plan().trip, null as String?)
    assertEquals(null to null, plan().trip.details.let { it.settleCurrency to it.rates })
  }

  @Test
  fun keepsAndClearsWhatTheFormSaves() {
    val details = StopDetails(status = StopStatus.Booked, confirmation = " K7 ", people = listOf("a"))
    val inn = StopInput("Inn", StopKind.Stay, day("2027-04-06"), details = details)
    store.saveStop(trip, inn)
    assertEquals("K7" to StopStatus.Booked, today[0].details.let { it.confirmation to it.status })
    // Nothing said about details keeps them.
    store.saveStop(trip, inn.copy(details = null), today[0])
    assertEquals("K7", today[0].details.confirmation)
    store.saveStop(trip, inn.copy(details = StopDetails()), today[0])
    assertEquals(StopDetails(), today[0].details)
  }

  @Test
  fun readsAnOlderDestinationAndRemovesAPhoto() {
    val store = RecordStore()
    store.addSamples("en", now)
    val before = Trip.all(store.content.value.records, now)[0]
    assertEquals("Sorasak" to "JP", before.photo?.author to before.destinations[0].country)
    val older = before.details.copy(destinations = null)
    store.updateTrip(store.read(before.id), TripInput("K", older, SceneChoice.Tower))
    val after = store.read(before.id).trip
    assertNull(after.photo)
    assertEquals(listOf("Kyoto" to "Japan"), after.destinations.map { it.name to it.detail })
  }
}
