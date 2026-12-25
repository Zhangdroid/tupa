import Foundation
import TupaMessages

/// Texts, dates, times and money the way one language writes them.
public struct Formats: Sendable {
  public let t: Messages
  public let locale: Locale
  /// Knows the region and whether this person reads 24 hours.
  public private(set) var clocks: Locale

  public init(language: String) throws {
    t = try Messages(
      language: language, app: Bundle.module.url(forResource: "messages", withExtension: nil))
    locale = Locale(identifier: t.language)
    let own = Locale.current
    clocks = own.language.languageCode == locale.language.languageCode ? own : locale
  }

  /// The same, with the clock of this locale.
  public func following(_ locale: Locale) -> Formats {
    var copy = self
    copy.clocks = locale
    return copy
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
  /// Alone it is the other way round in Chinese: 十二月 when long, 12月 when short.
  public func month(_ day: Day) -> String {
    text(day, .dateTime.month(isChinese ? .abbreviated : .wide))
  }
  public func weekdayLong(_ day: Day) -> String { text(day, .dateTime.weekday(.wide)) }
  public func weekday(_ day: Day) -> String { text(day, .dateTime.weekday(.abbreviated)) }

  /// Leaves the year out while it is this one.
  public func range(_ from: Day, _ to: Day, now: Date = .now) -> String {
    let year = now.day(in: .current).prefix(4)
    let first = from.prefix(4) == year && to.prefix(4) == year ? short : short.year()
    if from == to { return text(from, first) }
    // Both would come out as 04/05–04/07.
    if isChinese || t.language == "ja" {
      // Within one month, naming the month once is enough.
      let ending: Date.FormatStyle =
        from.prefix(7) == to.prefix(7)
        ? .dateTime.day() : from.prefix(4) == to.prefix(4) ? short : first
      return text(from, first) + (isChinese ? "–" : "～") + text(to, ending)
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

  /// Hours and minutes the way this region writes them.
  public func clock(_ clock: String) -> String {
    guard let date = Date(day: "2000-01-01", clock: clock, in: .gmt) else { return clock }
    var style = Date.FormatStyle(date: .omitted, time: .shortened).locale(clocks)
    style.timeZone = .gmt
    return date.formatted(style)
  }

  /// The same in parts: 6:30 and AM. Chinese and Korean write the half of the day before the time.
  public func clockParts(_ clock: String) -> (before: String?, time: String, after: String?) {
    let text = self.clock(clock)
    guard let time = text.firstMatch(of: /\d{1,2}(?:[:.]\d{2})?/) else { return (nil, text, nil) }
    let half = { (part: Substring) -> String? in
      let words = part.trimmingCharacters(in: .whitespaces)
      return words.isEmpty ? nil : words
    }
    return (half(text[..<time.startIndex]), String(time.output), half(text[time.endIndex...]))
  }

  /// Written with AM and PM, which takes more room.
  public var halfDays: Bool { !clock("13:00").contains("13") }

  /// A sentence of the greeting with its tags.
  public func pieces(_ line: BriefLine) -> [Messages.Piece] {
    t.pieces(
      "brief." + line.text,
      line.values.mapValues { value -> any CustomStringConvertible in
        switch value {
        case .text(let text): text
        // 38, not 38.0.
        case .number(let number): Int(exactly: number) ?? number as any CustomStringConvertible
        case .clock(let time): clock(time)
        case .day(let day): self.day(day)
        }
      })
  }

  public func duration(minutes: Int) -> String {
    let (hours, rest) = minutes.quotientAndRemainder(dividingBy: 60)
    if hours == 0 { return t("trip.minutes", ["minutes": rest]) }
    if rest == 0 { return t("trip.hours", ["hours": hours]) }
    return t("trip.hoursMinutes", ["hours": hours, "minutes": rest])
  }

  /// Dollars, and yen and yuan, share a sign.
  private static let shared: Set = [
    "JPY", "CNY", "AUD", "CAD", "HKD", "MXN", "NZD", "SGD", "TWD",
  ]

  /// JP¥ beside ¥ in Chinese, and CN¥ beside ¥ in English, so that nobody takes yen for yuan. A
  /// plain $ is the US dollar, except in Traditional Chinese, where it is the one of Taiwan.
  private func style(_ currency: String) -> Decimal.FormatStyle.Currency {
    let full =
      Self.shared.contains(currency) || (currency == "USD" && t.language.hasPrefix("zh-Hant"))
    return .currency(code: currency).presentation(full ? .standard : .narrow).locale(locale)
  }

  public func money(_ minor: Int, _ currency: String) -> String {
    let digits = fractionDigits(currency)
    let value = Decimal(minor) / pow(10, digits)
    let whole = minor % (pow(10, digits) as NSDecimalNumber).intValue == 0
    return value.formatted(
      style(currency).precision(.fractionLength(whole ? 0 : digits)))
  }

  /// For little room: a long amount loses its cents, and one of millions is rounded, such as ¥1.2M.
  public func sum(_ minor: Int, _ currency: String) -> String {
    let exact = money(minor, currency)
    if exact.count <= 9 { return exact }
    let value = Decimal(minor) / pow(10, fractionDigits(currency))
    let whole = value.formatted(style(currency).precision(.fractionLength(0)))
    if whole.count <= 10 { return whole }
    return value.formatted(
      style(currency).notation(.compactName).precision(.significantDigits(1...3)))
  }

  /// Joins names in a row.
  public var comma: String { isChinese || t.language == "ja" ? "、" : ", " }

  /// Dates and places for a picture that already shows the name.
  public func caption(_ trip: Trip) -> String {
    let dates = trip.details.startDay.map { range($0, trip.details.endDay ?? $0) }
    let detail = trip.destinations.count == 1 ? trip.destinations[0].detail : nil
    return [dates, places(trip) ?? detail].compactMap(\.self).joined(separator: " · ")
  }

  /// Nothing when the name of the trip already says them.
  private func places(_ trip: Trip) -> String? {
    let names = trip.destinations.map(\.name)
    if names.allSatisfy({ trip.title.contains($0) }) { return nil }
    return names.joined(separator: comma)
  }

  /// Destination, dates and company.
  /// Each short one stays on one line, so that a date never loses its last sign to the next.
  public func facts(_ trip: Trip, people: Bool = true) -> [String] {
    let facts = [
      places(trip),
      trip.details.startDay.map { range($0, trip.details.endDay ?? $0) },
      people && trip.people.count > 1 ? t("trip.people", ["count": trip.people.count]) : nil,
    ]
    return facts.compactMap(\.self).map {
      $0.count > 24 ? $0 : $0.map(String.init).joined(separator: "\u{2060}")
    }
  }
}
