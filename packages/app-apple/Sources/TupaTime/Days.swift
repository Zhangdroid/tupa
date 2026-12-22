import Foundation
import TupaMessages

/// Days written the way one language writes them, like `useDays` on the web.
public struct Days: Sendable {
  private let t: Messages
  private let locale: Locale
  public init(_ messages: Messages) {
    t = messages
    locale = Locale(identifier: messages.language)
  }

  private func text(_ day: Day, _ style: Date.FormatStyle) -> String {
    var style = style.locale(locale)
    style.timeZone = .gmt
    return day.date.formatted(style)
  }

  /// Dec 21. The short month in Chinese is a bare number, which reads like a fraction.
  public func short(_ day: Day) -> String {
    text(day, .dateTime.month(t.language.hasPrefix("zh") ? .wide : .abbreviated).day())
  }
  /// Monday, December 21
  public func long(_ day: Day) -> String {
    text(day, .dateTime.month(.wide).day().weekday(.wide))
  }
  /// Today, tomorrow or yesterday. Nothing for any other day.
  public func relative(_ day: Day, today: Day = .today) -> String? {
    switch day {
    case today: t("common.today")
    case today.adding(1): t("common.tomorrow")
    case today.adding(-1): t("common.yesterday")
    default: nil
    }
  }
}

extension Day {
  /// Where the person is now.
  public static var today: Day { Date.now.day(in: .current) }
}
