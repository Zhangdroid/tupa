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
