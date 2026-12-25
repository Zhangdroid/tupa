package one.tupa.trip

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/** The words for what a calendar has no field for. */
data class CalendarWords(
  val number: String,
  val confirmation: String,
  val seat: String,
  val room: String,
)

private fun escaped(text: String) =
  text.replace(Regex("""[\\;,]""")) { "\\" + it.value }.replace(Regex("""\r?\n"""), "\\\\n")

private val clock = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC)

private fun utc(instant: Instant) = clock.format(instant)

private fun plain(day: LocalDate) = day.format(DateTimeFormatter.BASIC_ISO_DATE)

/** A line of the format holds 75 bytes, and what is longer goes on after a space. */
private fun folded(line: String): String {
  val lines = mutableListOf<String>()
  var now = StringBuilder()
  var size = 0
  for (point in line.codePoints()) {
    val letter = String(Character.toChars(point))
    val more = letter.toByteArray().size
    if (size + more > 75) {
      lines += now.toString()
      now = StringBuilder(" ")
      size = 1
    }
    now.append(letter)
    size += more
  }
  return (lines + now.toString()).joinToString("\r\n")
}

/**
 * All plans of a trip as a file that every calendar reads. Each plan keeps its name, so a second
 * file changes the plans that are there instead of adding them again. The same as
 * `src/core/calendar.ts`.
 */
fun TripPlan.toCalendar(words: CalendarWords): String {
  val head =
    listOf(
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Tupa//Trip//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:" + escaped(trip.title),
    )
  return (head + stops.flatMap { event(it, words) } + "END:VCALENDAR").joinToString("") {
    folded(it) + "\r\n"
  }
}

private fun event(stop: Stop, words: CalendarWords): List<String> {
  val details = stop.details
  // The clock of a record begins with the time of its last change.
  val changed = stop.record.updatedAt.takeWhile { it.isDigit() }.toLongOrNull() ?: 0
  val place = listOfNotNull(stop.place, details.address).distinct().joinToString(", ")
  val about =
    listOfNotNull(
      stop.notes,
      details.number?.let { "${words.number}: $it" },
      details.confirmation?.let { "${words.confirmation}: $it" },
      details.seat?.let { "${words.seat}: $it" },
      details.room?.let { "${words.room}: $it" },
    )
  return buildList {
    add("BEGIN:VEVENT")
    add("UID:${stop.id}@tupa")
    add("DTSTAMP:" + utc(Instant.ofEpochMilli(changed)))
    add("SEQUENCE:" + maxOf(0, changed / 1000 - 1_700_000_000))
    if (stop.anytime) {
      add("DTSTART;VALUE=DATE:" + plain(stop.day))
      add("DTEND;VALUE=DATE:" + plain(stop.day.plusDays(1)))
    } else {
      add("DTSTART:" + utc(stop.start))
      stop.end?.let { add("DTEND:" + utc(it)) }
    }
    add("SUMMARY:" + escaped(stop.title))
    if (place.isNotEmpty()) add("LOCATION:" + escaped(place))
    if (details.latitude != null && details.longitude != null) {
      add("GEO:${details.latitude};${details.longitude}")
    }
    if (about.isNotEmpty()) add("DESCRIPTION:" + escaped(about.joinToString("\n")))
    details.link?.let { add("URL:" + it.replace(Regex("""\s"""), "")) }
    if (details.status == StopStatus.Maybe) add("STATUS:TENTATIVE")
    // Someone in a hotel or with a free afternoon can still be asked for a meeting.
    if (stop.anytime || stop.kind == StopKind.Stay) add("TRANSP:TRANSPARENT")
    add("END:VEVENT")
  }
}
