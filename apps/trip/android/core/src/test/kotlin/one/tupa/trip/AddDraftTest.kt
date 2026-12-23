package one.tupa.trip

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import one.tupa.records.RecordStore

private val tuesday = LocalDate.parse("2027-04-06")

class AddDraftTest {
  private val store = RecordStore()
  private val id =
    store
      .createTrip(
        TripInput(
          "Kyoto",
          TripDetails(
            startDay = LocalDate.parse("2027-04-05"),
            endDay = LocalDate.parse("2027-04-11"),
            currency = "JPY",
            timeZone = "Asia/Tokyo",
          ),
        ),
        listOf("Lin", "Mia"),
      )
      .id
  private val now = Instant.parse("2027-04-06T03:00:00Z")
  private val plan
    get() = TripPlan.of(id, store.content.value.records, now)!!

  private val empty =
    AddDraft(
      plan.sentenceContext("USD", monthFirst = true, today = tuesday),
      Layers(StopValues.of(plan, "USD", day = tuesday)),
      Layers(ExpenseValues.of(plan, "USD", now = now)),
    )

  private fun save(draft: AddDraft): Stop {
    val input = assertIs<Checked.Ready<StopInput>>(draft.stop.values.input(draft.name, plan)).input
    val stop = store.saveStop(plan.trip, input)
    return plan.stops.first { it.id == stop }
  }

  @Test
  fun aLineBecomesAPlan() {
    val draft = empty.write("Dinner with Mia tomorrow at 7").settle()
    assertEquals("Dinner", draft.text)
    assertEquals(AddKind.Plan(StopKind.Meal), draft.kind)
    val stop = save(draft)
    assertEquals(tuesday.plusDays(1), stop.day)
    // 19:00 in Kyoto.
    assertEquals(Instant.parse("2027-04-07T10:00:00Z"), stop.start)
    assertNull(stop.details.people)
  }

  /** The words go when someone leaves the line, and a field of that moment does not know it yet. */
  @Test
  fun aFieldFromBeforeKeepsTheFacts() {
    val typed = empty.write("Dinner tomorrow at 7")
    val draft = typed.settle().withStop(typed.stop.with(StopValues.Notes, "By the river"))
    assertEquals(tuesday.plusDays(1) to LocalTime.of(19, 0), draft.stop[StopValues.Day] to draft.stop[StopValues.Time])
    assertEquals("By the river", draft.stop[StopValues.Notes])
  }

  @Test
  fun aNewSentenceDropsTheOldFacts() {
    var draft = empty.write("Dinner tomorrow at 7").settle()
    draft = draft.write("").write("Museum on Friday")
    assertEquals(LocalDate.parse("2027-04-09"), draft.stop[StopValues.Day])
    assertNull(draft.stop[StopValues.Time])
    assertEquals("Museum", draft.name)
  }

  @Test
  fun anotherNameKeepsTheFacts() {
    val draft = empty.write("Dinner tomorrow at 7").settle().write("Dinner at the inn")
    assertEquals(LocalTime.of(19, 0), draft.stop[StopValues.Time])
  }

  @Test
  fun aToDoKeepsAllItsWords() {
    val draft = empty.write("Dinner tomorrow at 7").settle().choose(AddKind.Task)
    assertEquals("Dinner tomorrow at 7", draft.name)
    assertTrue(!draft.wantsForm && draft.isReady)
  }

  @Test
  fun speakingGoesOnOrBeginsAnew() {
    var draft = empty.hear("Dinner", "").hear("Dinner tomorrow at 7", "").settle()
    assertEquals("Dinner" to LocalTime.of(19, 0), draft.name to draft.stop[StopValues.Time])
    // The last words come after the end and are not said twice.
    draft = draft.hear("Dinner tomorrow at 8", "").settle()
    assertEquals("Dinner" to LocalTime.of(20, 0), draft.name to draft.stop[StopValues.Time])
    val more = draft.hear("with Mia", draft.text).settle()
    assertEquals(LocalTime.of(20, 0), more.stop[StopValues.Time])
    val other = draft.hear("Museum on Friday", draft.text).settle()
    assertEquals("Museum" to null, other.name to other.stop[StopValues.Time])
  }

  @Test
  fun moneyWaitsForAnAmount() {
    val draft = empty.choose(AddKind.Expense).write("Taxi")
    assertTrue(!draft.isReady)
    val paid = draft.write("Taxi 2400 yen")
    assertEquals("Taxi", paid.name)
    val input = assertIs<Checked.Ready<ExpenseInput>>(paid.expense.values.input(paid.name)).input
    assertEquals(2400L to 2, input.minor to input.sharedBy.size)
  }

  @Test
  fun saysWhatIsWrong() {
    val values = StopValues.of(plan, "USD", day = tuesday)
    assertEquals(Checked.Mistake("error.what"), values.input(" ", plan))
    assertEquals("error.amount", assertIs<Checked.Mistake>(values.copy(price = "a").input("A", plan)).text)
    val odd = values.copy(details = StopDetails(link = "not a link"))
    assertEquals("error.link", assertIs<Checked.Mistake>(odd.input("A", plan)).text)
    val linked = values.copy(details = StopDetails(link = "booking.com/x")).input("A", plan)
    assertEquals("https://booking.com/x", assertIs<Checked.Ready<StopInput>>(linked).input.details?.link)
  }

  @Test
  fun changingOnlyTheNameChangesNothingElse() {
    val before = save(empty.write("Ryokan for 3 nights"))
    assertEquals(3, before.day.until(before.endDay!!).days)
    val values = StopValues.of(plan, "USD", stop = before)
    val input = assertIs<Checked.Ready<StopInput>>(values.input("Inn", plan, before)).input
    store.saveStop(plan.trip, input, before)
    val after = plan.stops.single()
    assertEquals("Inn", after.title)
    assertEquals(before.start to before.end, after.start to after.end)
  }
}
