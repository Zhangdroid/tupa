package one.tupa.trip

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals
import one.tupa.records.RecordStore

/** The same cases as `src/core/core.test.ts`. */
class FindTest {
  private val store = RecordStore()
  private val details =
    TripDetails(
      startDay = LocalDate.parse("2027-04-05"),
      endDay = LocalDate.parse("2027-04-07"),
      timeZone = "Asia/Tokyo",
    )
  private val id = store.createTrip(TripInput("Kyoto", details), listOf("Lin")).id
  private val plan
    get() = TripPlan.of(id, store.content.value.records, Instant.parse("2027-04-01T00:00:00Z"))!!

  private fun found(text: String) =
    plan.find(text).map { hit ->
      when (hit) {
        is Hit.Plan -> "plan"
        is Hit.Thought -> "idea"
        is Hit.Cost -> "expense"
        is Hit.ToDo -> "task"
      } to hit.why
    }

  @Test
  fun looksThroughPlansIdeasAndTheListAlsoInNotesAndNumbers() {
    store.saveStop(
      plan.trip,
      StopInput(
        "Café Bibliotic",
        StopKind.Meal,
        day = LocalDate.parse("2027-04-06"),
        time = LocalTime.of(12, 30),
        details = StopDetails(confirmation = "KX-2201"),
        notes = "Ask for the garden\nNo shoes",
      ),
    )
    store.saveStop(plan.trip, StopInput("Garden walk", StopKind.Activity))
    store.addTask(plan.trip, "Buy garden shears")
    assertEquals(listOf<Pair<String, String?>>("plan" to null), found("cafe"))
    assertEquals(listOf<Pair<String, String?>>("plan" to "KX-2201"), found("kx-22"))
    assertEquals(
      listOf("plan" to "Ask for the garden", "idea" to null, "task" to null),
      found("Garden"),
    )
    // Every word counts, in any order.
    assertEquals(listOf<Pair<String, String?>>("plan" to "No shoes"), found("shoes cafe"))
    assertEquals(emptyList(), found("cafe tokyo"))
    assertEquals(emptyList(), found(" "))
  }
}
