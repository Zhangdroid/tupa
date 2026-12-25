package one.tupa.trip

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertTrue
import one.tupa.records.RecordStore

/** The same case as `src/core/core.test.ts`. */
class CalendarTest {
  @Test
  fun hasEveryPlanWithItsTimeAndNamesEachSoThatItCanChange() {
    val store = RecordStore()
    val details =
      TripDetails(
        startDay = LocalDate.parse("2027-04-05"),
        endDay = LocalDate.parse("2027-04-07"),
        timeZone = "Asia/Tokyo",
      )
    val id = store.createTrip(TripInput("Kyoto", details), listOf("Lin")).id
    fun plan() = TripPlan.of(id, store.content.value.records, Instant.parse("2027-04-01T00:00:00Z"))!!
    val lunch =
      store.saveStop(
        plan().trip,
        StopInput(
          "Lunch",
          StopKind.Meal,
          day = LocalDate.parse("2027-04-06"),
          time = LocalTime.of(12, 30),
          endTime = LocalTime.of(13, 30),
          place = "Nishiki, stall 4",
          details = StopDetails(confirmation = "KX-2201", status = StopStatus.Maybe),
          notes = "No shoes; cash only\nAsk for the garden, which is behind the second door on the left side",
        ),
      )
    store.saveStop(plan().trip, StopInput("Gifts", StopKind.Activity, day = LocalDate.parse("2027-04-07")))
    val text = plan().toCalendar(CalendarWords("Number", "Booking", "Seat", "Room"))
    val lines = text.replace("\r\n ", "").split("\r\n")
    assertContains(lines, "UID:$lunch@tupa")
    assertContains(lines, "DTSTART:20270406T033000Z")
    assertContains(lines, "DTEND:20270406T043000Z")
    assertContains(lines, """LOCATION:Nishiki\, stall 4""")
    assertContains(lines, "STATUS:TENTATIVE")
    assertContains(
      lines,
      """DESCRIPTION:No shoes\; cash only\nAsk for the garden\, which is behind the second door on the left side\nBooking: KX-2201""",
    )
    assertContains(lines, "DTSTART;VALUE=DATE:20270407")
    assertContains(lines, "DTEND;VALUE=DATE:20270408")
    assertTrue(text.split("\r\n").all { it.toByteArray().size <= 75 })
  }
}
