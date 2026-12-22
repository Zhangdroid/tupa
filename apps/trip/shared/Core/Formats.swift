import Foundation
import TupaMessages

/// Texts, dates, times and money the way one language writes them.
public struct Formats: Sendable {
  public let t: Messages
  public let locale: Locale

  public init(language: String) throws {
    t = try Messages(language: language, app: Bundle.module.url(forResource: "messages", withExtension: nil))
    locale = Locale(identifier: t.language)
  }

  private func text(_ day: Day, _ style: Date.FormatStyle) -> String {
    var style = style.locale(locale)
    style.timeZone = .gmt
    return day.date.formatted(style)
  }
  private var isChinese: Bool { t.language.hasPrefix("zh") }
  /// The short month in Chinese is a bare number, which reads like a fraction.
  private var short: Date.FormatStyle { .dateTime.month(isChinese ? .wide : .abbreviated).day() }

  public func day(_ day: Day) -> String { text(day, short) }
  public func longDay(_ day: Day) -> String {
    text(day, .dateTime.month(.wide).day().weekday(.wide))
  }
  public func weekday(_ day: Day) -> String { text(day, .dateTime.weekday(.abbreviated)) }

  /// Leaves the year out while it is this one.
  public func range(_ from: Day, _ to: Day, now: Date = .now) -> String {
    let year = now.day(in: .current).prefix(4)
    let first = from.prefix(4) == year && to.prefix(4) == year ? short : short.year()
    if from == to { return text(from, first) }
    if isChinese {
      // Within one month, naming the month once is enough.
      let ending: Date.FormatStyle = from.prefix(7) == to.prefix(7) ? .dateTime.day() : short
      return text(from, first) + "–" + text(to, ending)
    }
    var style = Date.IntervalFormatStyle.interval.month(.abbreviated).day().locale(locale)
    if first != short { style = style.year() }
    style.timeZone = .gmt
    // An interval leaves out its end, so go into the last day.
    return style.format(from.date..<to.date.addingTimeInterval(3600))
  }

  public func relativeDay(_ day: Day, in zone: TimeZone, now: Date = .now) -> String? {
    let today = now.day(in: zone)
    if day == today { return t("common.today") }
    if day == today.adding(1) { return t("common.tomorrow") }
    if day == today.adding(-1) { return t("common.yesterday") }
    return nil
  }

  public func phase(_ phase: Phase) -> String {
    switch phase {
    case .now(let day, let of): t("phase.now", ["day": day, "of": of])
    case .upcoming(let days): t("phase.upcoming", ["days": days])
    case .undated: t("phase.undated")
    case .past: t("phase.past")
    }
  }

  public func duration(minutes: Int) -> String {
    let (hours, rest) = minutes.quotientAndRemainder(dividingBy: 60)
    if hours == 0 { return t("trip.minutes", ["minutes": rest]) }
    if rest == 0 { return t("trip.hours", ["hours": hours]) }
    return t("trip.hoursMinutes", ["hours": hours, "minutes": rest])
  }

  public func money(_ minor: Int, _ currency: String) -> String {
    let digits = fractionDigits(currency)
    let value = Decimal(minor) / pow(10, digits)
    let whole = minor % (pow(10, digits) as NSDecimalNumber).intValue == 0
    return value.formatted(
      .currency(code: currency).presentation(.narrow).locale(locale)
        .precision(.fractionLength(whole ? 0 : digits)))
  }

  /// Destination, dates and company.
  public func facts(_ trip: Trip) -> [String] {
    [
      trip.details.destination.flatMap { $0 == trip.title ? nil : $0 },
      trip.details.startDay.map { range($0, trip.details.endDay ?? $0) },
      trip.people.count > 1 ? t("trip.people", ["count": trip.people.count]) : nil,
    ].compactMap(\.self)
  }
}
