import Foundation
import TupaCore

/// A calendar day as `YYYY-MM-DD`. It has no time zone, and days sort as text.
public typealias Day = String

private let utc: Calendar = {
  var calendar = Calendar(identifier: .iso8601)
  calendar.timeZone = .gmt
  return calendar
}()
private let dayLength: TimeInterval = 86_400

extension Day {
  /// An exact Gregorian calendar day, without interpreting a device time zone.
  public var isCalendarDay: Bool {
    let fields = split(separator: "-", omittingEmptySubsequences: false)
    guard fields.count == 3, fields[0].count == 4, fields[1].count == 2, fields[2].count == 2,
      fields.allSatisfy({ $0.utf8.allSatisfy { (48...57).contains($0) } }),
      let year = Int32(fields[0]), let month = Int32(fields[1]), let day = Int32(fields[2])
    else { return false }
    let result = tupa_date(year, month, day, 0)
    return result != 0 && result % 100 == day
  }

  /// Midnight in UTC, for counting and for date pickers and formats set to UTC.
  public var date: Date {
    (try? Date(self, strategy: .iso8601.year().month().day())) ?? .distantPast
  }
  /// The day in UTC.
  public init(utc date: Date) {
    self = date.formatted(.iso8601.year().month().day())
  }
  public func adding(_ days: Int) -> Day {
    Day(utc: date.addingTimeInterval(Double(days) * dayLength))
  }
  public func days(until other: Day) -> Int {
    Int((other.date.timeIntervalSince(date) / dayLength).rounded())
  }
  public func through(_ last: Day) -> [Day] {
    (0...Swift.max(0, days(until: last))).map(adding)
  }
}

extension Date {
  public init?(instant text: String) {
    for fractional in [true, false] {
      let style = Date.ISO8601FormatStyle(includingFractionalSeconds: fractional)
      if let date = try? style.parse(text) {
        self = date
        return
      }
    }
    return nil
  }
  public var instant: String { formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }

  /// The same wall clock, moved so that it reads as UTC.
  private func wall(in zone: TimeZone) -> Date {
    addingTimeInterval(Double(zone.secondsFromGMT(for: self)))
  }
  public func day(in zone: TimeZone) -> Day { Day(utc: wall(in: zone)) }
  /// Hours and minutes, such as `09:30`.
  public func clock(in zone: TimeZone) -> String {
    let parts = utc.dateComponents([.hour, .minute], from: wall(in: zone))
    return [parts.hour!, parts.minute!].map { ($0 < 10 ? "0" : "") + String($0) }
      .joined(separator: ":")
  }

  /// The instant a wall clock in `zone` shows this day and time. When clocks go forward, a time that
  /// never happens moves to the first one that does. When they go back, the earlier one is used.
  public init?(day: Day, clock: String, in zone: TimeZone) {
    let parts = clock.split(separator: ":").compactMap { Int($0) }
    guard parts.count == 2, (0..<24).contains(parts[0]), (0..<60).contains(parts[1]) else {
      return nil
    }
    let wall = day.date.addingTimeInterval(Double(parts[0] * 3600 + parts[1] * 60))
    for shift in stride(from: 0.0, through: 180 * 60, by: 15 * 60) {
      let shifted = wall.addingTimeInterval(shift)
      let found = [-dayLength, dayLength]
        .map { shifted.addingTimeInterval(-Double(zone.secondsFromGMT(for: shifted + $0))) }
        .filter { $0.wall(in: zone) == shifted }
      if let first = found.min() {
        self = first
        return
      }
    }
    return nil
  }
}
