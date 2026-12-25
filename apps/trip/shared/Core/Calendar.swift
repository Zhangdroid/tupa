import Foundation
import TupaTime

/// The words for what a calendar has no field for.
public struct CalendarWords: Sendable {
  let number, confirmation, seat, room: String
  public init(number: String, confirmation: String, seat: String, room: String) {
    (self.number, self.confirmation, self.seat, self.room) = (number, confirmation, seat, room)
  }
}

private func escaped(_ text: String) -> String {
  text.replacing("\r\n", with: "\n").reduce(into: "") { done, letter in
    switch letter {
    case "\\", ";", ",": done += "\\" + String(letter)
    case "\n": done += "\\n"
    default: done.append(letter)
    }
  }
}

private func utc(_ date: Date) -> String {
  date.formatted(
    Date.ISO8601FormatStyle(dateSeparator: .omitted, timeSeparator: .omitted, timeZone: .gmt))
}

/// A line of the format holds 75 bytes, and what is longer goes on after a space.
private func folded(_ line: String) -> String {
  var lines: [String] = []
  var now = ""
  for letter in line.unicodeScalars {
    let more = String(letter)
    if now.utf8.count + more.utf8.count > 75 {
      lines.append(now)
      now = " "
    }
    now += more
  }
  return (lines + [now]).joined(separator: "\r\n")
}

extension TripPlan {
  /// All plans of a trip as a file that every calendar reads. Each plan keeps its name, so a second
  /// file changes the plans that are there instead of adding them again. The same as
  /// `src/core/calendar.ts`.
  public func calendar(_ words: CalendarWords) -> String {
    let head = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Tupa//Trip//EN", "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH", "X-WR-CALNAME:" + escaped(trip.title),
    ]
    let events = days.flatMap(\.stops).flatMap { Self.event($0, words) }
    return (head + events + ["END:VCALENDAR"]).map { folded($0) + "\r\n" }.joined()
  }

  private static func event(_ stop: Stop, _ words: CalendarWords) -> [String] {
    let details = stop.details
    // The clock of a record begins with the time of its last change.
    let changed = Int(stop.record.updatedAt.prefix(while: \.isNumber)) ?? 0
    var place = [stop.place, details.address].compactMap(\.self)
    if place.count == 2, place[0] == place[1] { place.removeLast() }
    let more = [
      (words.number, details.number), (words.confirmation, details.confirmation),
      (words.seat, details.seat), (words.room, details.room),
    ]
    let about =
      [stop.notes].compactMap(\.self)
      + more.compactMap { name, value in value.map { name + ": " + $0 } }
    var lines = [
      "BEGIN:VEVENT", "UID:\(stop.id)@tupa",
      "DTSTAMP:" + utc(Foundation.Date(timeIntervalSince1970: Double(changed) / 1000)),
      "SEQUENCE:\(max(0, changed / 1000 - 1_700_000_000))",
    ]
    if stop.anytime {
      let plain = { (day: Day) in day.replacing("-", with: "") }
      lines.append("DTSTART;VALUE=DATE:" + plain(stop.day))
      lines.append("DTEND;VALUE=DATE:" + plain(stop.day.adding(1)))
    } else {
      lines.append("DTSTART:" + utc(stop.start))
      if let end = stop.end { lines.append("DTEND:" + utc(end)) }
    }
    lines.append("SUMMARY:" + escaped(stop.title))
    if !place.isEmpty { lines.append("LOCATION:" + escaped(place.joined(separator: ", "))) }
    if let latitude = details.latitude, let longitude = details.longitude {
      lines.append("GEO:\(latitude);\(longitude)")
    }
    if !about.isEmpty { lines.append("DESCRIPTION:" + escaped(about.joined(separator: "\n"))) }
    if let link = details.link { lines.append("URL:" + link.filter { !$0.isWhitespace }) }
    if details.status == .maybe { lines.append("STATUS:TENTATIVE") }
    // Someone in a hotel or with a free afternoon can still be asked for a meeting.
    if stop.anytime || stop.kind == .stay { lines.append("TRANSP:TRANSPARENT") }
    return lines + ["END:VEVENT"]
  }
}
