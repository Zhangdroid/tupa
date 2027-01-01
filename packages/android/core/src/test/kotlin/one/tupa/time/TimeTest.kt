package one.tupa.time

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import one.tupa.messages.Messages

class TimeTest {
  private val newYork = ZoneId.of("America/New_York")
  private val day = LocalDate.parse("2027-04-06")

  @Test
  fun wallClocks() {
    val nine = day.at(LocalTime.of(9, 0), ZoneId.of("Asia/Tokyo"))
    assertEquals("2027-04-06T00:00:00.000Z", nine.written)
    // Skipped by daylight saving, then repeated by it.
    val skipped = LocalDate.parse("2027-03-14").at(LocalTime.of(2, 30), newYork)
    assertEquals(LocalTime.of(3, 0), skipped.clock(newYork))
    val repeated = LocalDate.parse("2027-11-07").at(LocalTime.of(1, 30), newYork)
    assertEquals("2027-11-07T05:30:00.000Z", repeated.written)
  }

  @Test
  fun readsWhatRecordsHold() {
    assertEquals(Instant.EPOCH, instantOf("1970-01-01T00:00:00Z"))
    assertEquals(Instant.EPOCH, instantOf("1970-01-01T01:00:00.000+01:00"))
    for (bad in listOf(null, "", "yesterday", "2027-04-06")) assertNull(instantOf(bad))
    assertNull(zoneOf("Mars/Base"))
    assertNull(dayOf("2027-13-01"))
  }

  @Test
  fun writesDays() {
    val en = Days(Messages("en"), ComputerPatterns, halfDays = true)
    val zh = Days(Messages("zh-Hans"), ComputerPatterns, halfDays = false)
    assertEquals("Tuesday, April 6", en.long(day))
    assertEquals("Apr 6" to "4月6日", en.short(day) to zh.short(day))
    val month = day.plusDays(31)
    assertEquals("4月6日–5月7日", zh.range(day, month, day))
    assertEquals("4月6日–7日", zh.range(day, day.plusDays(1), day))
    assertEquals("2027年4月6日–7日", zh.range(day, day.plusDays(1), day.minusYears(1)))
    val ja = Days(Messages("ja"), ComputerPatterns, halfDays = false)
    assertEquals("4月6日～7日", ja.range(day, day.plusDays(1), day))
    assertEquals("Tomorrow", en.relative(day.plusDays(1), day))
    assertEquals("15:05", zh.clock(LocalTime.of(15, 5)))
    assertEquals("3:05 PM", en.clock(LocalTime.of(15, 5)).replace('\u202F', ' '))
  }
}
