import Foundation
import TupaCore

/// Wire dates are civil days. The caller supplies today in the destination's time zone.
public enum Schedule {
  public static func span(_ start: Day?, _ end: Day?, _ today: Day) -> Int64 {
    func civil(_ day: Day?) -> Int32 {
      guard let day else { return 0 }
      guard day.isCalendarDay else { return -1 }
      return Int32(day.replacingOccurrences(of: "-", with: "")) ?? -1
    }
    return tupa_span(civil(start), civil(end), civil(today))
  }

  public static func next(anytime: Bool, stay: Bool, start: Date, end: Date?, now: Date) -> Bool {
    func order(_ value: Date) -> Int32 { Int32(value.compare(now).rawValue) }
    return tupa_next(anytime ? 1 : 0, stay ? 1 : 0, order(start), end.map(order) ?? 2) == 1
  }

  public static func gap(_ seconds: TimeInterval, flight: Bool, stay: Bool) -> (free: Int, clash: Bool) {
    let age = Int32(min(Double(Int32.max), max(Double(Int32.min), seconds.rounded(.down))))
    let result = tupa_gap(age, flight ? 1 : 0, stay ? 1 : 0)
    return (Int(result >> 1), result & 1 != 0)
  }

  public static func allowance(transit: Bool, stay: Bool, hasEnd: Bool) -> TimeInterval? {
    let minutes = tupa_allowance(transit ? 1 : 0, stay ? 1 : 0, hasEnd ? 1 : 0)
    return minutes < 0 ? nil : TimeInterval(minutes) * 60
  }

  public static func evening(end: Date, now: Date?, in zone: TimeZone) -> String? {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    func minutes(_ date: Date) -> Int32 {
      let parts = calendar.dateComponents([.hour, .minute], from: date)
      return Int32(parts.hour! * 60 + parts.minute!)
    }
    let start = tupa_evening(minutes(end), now.map(minutes) ?? 0)
    return start < 0 ? nil : String(format: "%02d:%02d", start / 60, start % 60)
  }

  public static func walkingMinutes(_ kilometers: Double) -> Int? {
    guard kilometers.isFinite, kilometers >= 0 else { return nil }
    let result = tupa_walk(Int32(min(Double(Int32.max), (kilometers * 100_000).rounded())))
    return result < 0 ? nil : Int(result)
  }

  public static func greeting(_ hour: Int) -> String {
    ["night", "morning", "afternoon", "evening"][Int(tupa_greeting(Int32(hour)))]
  }

  public enum Detail: Int32 { case none, flight, arrival, offset, stay }

  public static func detail(
    days: Int, timedFlight: Bool, weather: Bool, offset: Int, stay: Bool
  ) -> Detail {
    Detail(rawValue: tupa_preview(
      Int32(clamping: days), timedFlight ? 1 : 0, weather ? 1 : 0, Int32(offset), stay ? 1 : 0)) ?? .none
  }
}
