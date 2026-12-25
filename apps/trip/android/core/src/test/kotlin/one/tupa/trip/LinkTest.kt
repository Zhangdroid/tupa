package one.tupa.trip

import java.time.LocalDate
import java.util.Base64
import java.util.zip.Deflater
import java.util.zip.Inflater
import java.util.zip.InflaterInputStream
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import one.tupa.records.RecordStore
import one.tupa.time.written

/** The same trip as in `src/core/link.test.ts`. */
private const val KYOTO =
  """{"type":"trip","trip":{"title":"Kyoto in spring","destination":"Kyoto, Japan","start":"2027-04-02",
  "end":"2027-04-05","tz":"Asia/Tokyo","currency":"jpy","travelers":[{"name":"Zoe"},{"name":"Ken"}],
  "destinations":[{"name":"Kyoto","country":"JP","latitude":35.01,"longitude":135.77},{"name":""},
  {"name":"Uji","country":"Japan","latitude":95,"longitude":0}],
  "days":[{"date":"2027-04-02","items":[
  {"kind":"flight","title":"UA 837","start":"2027-04-01T11:00","startTz":"America/Los_Angeles",
  "end":"2027-04-02T15:10","endTz":"Asia/Tokyo","from":{"code":"SFO"},"to":{"code":"NRT"},
  "confirmation":"K7","seat":"4A","number":"UA 837","price":{"amount":820.5,"currency":"usd"}},
  {"kind":"lodging","title":"Ryokan","start":"2027-04-02","end":"2027-04-05","room":"12"}]},
  {"date":"2027-04-03","items":[
  {"kind":"restaurant","title":"Dinner","timeOfDay":"evening","durationMinutes":90},
  {"kind":"transport","title":"Shinkansen to Osaka","start":"23:30","end":"00:40"},
  {"kind":"activity","title":"Tea","start":"2027-04-03T10:00","end":"2027-04-03T09:00"},
  {"kind":"activity","title":"Bad facts","start":"25:99","url":"javascript:alert(1)"}]}],
  "ideas":[{"kind":"activity","title":"Zoo","notes":"With Ken"}]}}"""

private fun link(json: String, version: Int = 3): String {
  val deflater = Deflater(9, true)
  deflater.setInput(json.toByteArray())
  deflater.finish()
  val room = ByteArray(json.length + 1024)
  val packed = room.copyOf(deflater.deflate(room))
  return "https://tupa.one/i#$version.${Base64.getUrlEncoder().withoutPadding().encodeToString(packed)}"
}

private fun unpacked(link: String) = Base64.getUrlDecoder().decode(link.substringAfter("#3."))

class LinkTest {
  private val store = RecordStore()

  private fun RecordStore.bring(link: String): TripPlan {
    val content = assertIs<LinkContent.OfTrip>(LinkContent.read(link))
    return plan(bring(content, "Me", "zoe").id, this.content.value)!!
  }

  @Test
  fun bringsATripWithEverythingInIt() {
    val plan = store.bring(link(KYOTO))
    val trip = plan.trip
    assertEquals("Kyoto in spring", trip.title)
    assertEquals("2027-04-02", trip.details.startDay.toString())
    assertEquals("JPY", trip.details.currency)
    assertEquals(listOf("Me", "Ken"), trip.people.map { it.name })
    assertEquals(
      listOf(TripDestination("Kyoto", country = "JP", latitude = 35.01, longitude = 135.77), TripDestination("Uji")),
      trip.destinations,
    )
    assertEquals(listOf("Zoo" to "With Ken"), plan.ideas.map { it.name to it.notes })
    val stops = plan.stops.associateBy { it.title }
    val flight = stops.getValue("UA 837")
    assertEquals("2027-04-01T18:00:00.000Z", flight.start.written)
    assertEquals("2027-04-02T06:10:00.000Z", flight.end?.written)
    assertEquals("SFO → NRT", flight.place)
    assertEquals(StopStatus.Booked, flight.details.status)
    assertEquals(Price(82050, "USD"), flight.details.price)
    assertEquals("2027-04-02T06:00:00.000Z", stops["Ryokan"]?.start?.written)
    assertEquals("2027-04-05T02:00:00.000Z", stops["Ryokan"]?.end?.written)
    assertEquals("2027-04-03T11:30:00.000Z", stops["Dinner"]?.end?.written)
    assertEquals("2027-04-03T15:40:00.000Z", stops["Shinkansen to Osaka"]?.end?.written)
    assertEquals(StopKind.Train, stops["Shinkansen to Osaka"]?.kind)
    // An end before the start is no end.
    assertNotNull(stops["Tea"])
    assertNull(stops["Tea"]?.end)
    assertTrue(stops.getValue("Bad facts").anytime)
    assertNull(stops.getValue("Bad facts").details.link)
  }

  @Test
  fun givesSomeoneElseACopy() {
    val plan = store.bring(link(KYOTO))
    val sent = plan.copyLink()!!
    assertTrue(LinkContent.isLink(sent))
    val whole = String(InflaterInputStream(unpacked(sent).inputStream(), Inflater(true)).readAllBytes())
    for (secret in listOf("K7", "4A", "820", "\"name\":\"Ken\"", plan.trip.id)) assertFalse(secret in whole, secret)
    val copy = RecordStore().bring(sent)
    fun facts(plan: TripPlan) =
      plan.stops.map { listOf(it.title, it.kind, it.start, it.end, it.place, it.timeZone, it.anytime) }
    assertEquals(facts(plan), facts(copy))
    assertEquals(plan.trip.destinations, copy.trip.destinations)
    assertEquals(plan.ideas.map { it.name to it.notes }, copy.ideas.map { it.name to it.notes })
    assertEquals(listOf("Me"), copy.trip.people.map { it.name })
    val flight = copy.stops.first { it.title == "UA 837" }.details
    assertEquals("UA 837", flight.number)
    assertContentEquals(listOf(null, null, null), listOf(flight.confirmation, flight.price, flight.seat))
  }

  @Test
  fun plansATripOnceMore() {
    val plan = store.bring(link(KYOTO))
    val _ = store.addTask(plan.trip, "Buy a rail pass")
    val old = store.plan(plan.trip.id, store.content.value)!!
    // 2027-04-02 to 04-05, seen in 2028.
    val draft = TripDraft.like(old, "USD", LocalDate.parse("2028-05-01"))
    assertEquals(LocalDate.parse("2029-03-30") to LocalDate.parse("2029-04-02"), draft.start to draft.end)
    assertEquals(old.trip.people.size - 1, draft.names.size)
    val made = store.createTrip((draft.input() as Checked.Ready).input, listOf("Me") + draft.people)
    store.write(made.zoneId, old.onceMore(TripDetails(startDay = draft.start, endDay = draft.end!!.minusDays(1))))
    val new = store.plan(made.id, store.content.value)!!
    val stops = new.stops.associateBy { it.title }
    // It still leaves the evening before, without its number and its code.
    assertEquals("2029-03-29", stops.getValue("UA 837").day.toString())
    assertEquals(listOf(null, null), stops.getValue("UA 837").details.let { listOf(it.number, it.confirmation) })
    // One day less, and nobody stays longer than the trip.
    assertEquals("2029-04-01T02:00:00.000Z", stops["Ryokan"]?.end?.written)
    assertEquals(listOf("Buy a rail pass"), new.tasks.map { it.title })
    assertTrue("Zoo" in new.ideas.map { it.name })
    assertEquals(0, new.expenses.size)
  }

  @Test
  fun addsPlansAndExpensesOnce() {
    val id = store.bring(link(KYOTO)).trip.id
    fun plan() = store.plan(id, store.content.value)!!
    // The first version called them bookings.
    val more = """{"type":"bookings","bookings":[{"kind":"activity","title":"Temple","start":"2027-04-04T10:00"}]}"""
    val stops = assertIs<LinkContent.Stops>(LinkContent.read(link(more, 1))).stops
    assertEquals(1, store.add(plan(), stops))
    assertEquals(0, store.add(plan(), stops))

    val spent =
      """{"type":"expenses","trip":{"title":"kyoto in SPRING"},"expenses":[
      {"title":"Lunch","amount":3001,"currency":"JPY","date":"2027-04-03"},
      {"title":"Taxi","amount":10.01,"currency":"USD","date":"2027-04-03","paidBy":"Zoe",
      "split":[{"name":"Ken","share":2},{"name":"Ada"}]}]}"""
    val content = assertIs<LinkContent.Costs>(LinkContent.read(link(spent)))
    assertEquals(id, content.hint.pick(store.trips(store.content.value))?.id)
    assertEquals(2, store.add(plan(), content.costs, "Zoe"))
    assertEquals(0, store.add(plan(), content.costs, "Zoe"))
    val people = plan().trip.people
    assertEquals(listOf("Me", "Ken", "Ada"), people.map { it.name })
    val bills = plan().expenses.map { it.purchase }.associateBy { it.title }
    assertEquals(people[0].id, bills["Lunch"]?.payer)
    assertEquals(listOf(1000L, 1000L, 1001L), bills["Lunch"]?.shares?.map { it.minor }?.sorted())
    assertEquals(people[0].id, bills["Taxi"]?.payer)
    assertEquals(667, bills["Taxi"]?.shares?.find { it.participant == people[1].id }?.minor)
    assertEquals(1001, bills["Taxi"]?.shares?.sumOf { it.minor })
  }

  @Test
  fun saysWhatIsWrong() {
    assertTrue(LinkContent.isLink("https://tupa.one/i#3.abcdefghij\n"))
    assertFalse(LinkContent.isLink("Dinner at 7.30"))
    assertFailsWith<LinkProblem.Newer> { LinkContent.read("https://tupa.one/i#9.abcdefghij") }
    for (text in listOf("#3.abcdefghij", "#0.abcdefghij", "nothing", link("""{"type":"trip","trip":{}}"""), link("[")))
      assertFailsWith<LinkProblem.Damaged>(text) { LinkContent.read(text) }
    val bomb = """{"type":"trip","trip":{"title":"${"a".repeat(1_100_000)}"}}"""
    assertFailsWith<LinkProblem.Large> { LinkContent.read(link(bomb)) }
    // Half of a link that was cut while it was copied.
    assertFailsWith<LinkProblem.Damaged> { LinkContent.read(link(KYOTO).dropLast(40)) }
    val deep = "[".repeat(900_000)
    assertFailsWith<LinkProblem.Damaged> { LinkContent.read(link(deep)) }
  }
}
