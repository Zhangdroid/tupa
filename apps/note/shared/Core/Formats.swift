import Foundation
import TupaMessages
import TupaTime

private var resources: URL { Bundle.module.resourceURL ?? Bundle.module.bundleURL }
func contents(_ file: String) throws -> Data {
  try Data(contentsOf: resources.appending(path: file))
}

/// Days, times, sums and names, written the way this language writes them.
public struct Formats: Sendable {
  public let t: Messages
  public let days: Days
  private let locale: Locale
  /// Knows the region and whether this person reads 24 hours.
  public private(set) var clocks: Locale

  public init(language: String) throws {
    t = try Messages(language: language, app: resources.appending(path: "messages"))
    days = Days(t)
    locale = Locale(identifier: t.language)
    clocks = locale
  }
  /// The same, with the clock of this locale.
  public func following(_ locale: Locale) -> Formats {
    var copy = self
    copy.clocks = locale
    return copy
  }

  private var isChinese: Bool { t.language.hasPrefix("zh") }
  private var isWide: Bool { isChinese || ["ja", "ko"].contains(t.language) }
  /// Without the year while it is this one.
  public func day(_ day: Day, today: Day = .today) -> String {
    if day.prefix(4) == today.prefix(4) { return days.short(day) }
    var style = Date.FormatStyle.dateTime.year().month(isChinese ? .wide : .abbreviated).day()
      .locale(locale)
    style.timeZone = .gmt
    return day.date.formatted(style)
  }
  public func range(_ from: Day, _ to: Day) -> String {
    if from == to { return day(from) }
    if isWide {
      let isSame = from.prefix(7) == to.prefix(7)
      let ending = isChinese && isSame ? "\(Int(to.suffix(2)) ?? 0)日" : day(to)
      return day(from) + "–" + ending
    }
    var style = Date.IntervalFormatStyle.interval.month(.abbreviated).day().locale(locale)
    if from.prefix(4) != Day.today.prefix(4) || to.prefix(4) != Day.today.prefix(4) {
      style = style.year()
    }
    style.timeZone = .gmt
    // An interval leaves out its end, so go into the last day.
    return style.format(from.date..<to.date.addingTimeInterval(3600))
  }
  public func clock(_ time: Date, _ zone: TimeZone = .current) -> String {
    var style = Date.FormatStyle.dateTime.hour().minute().locale(clocks)
    style.timeZone = zone
    return time.formatted(style)
  }
  /// 3:20 PM today, a weekday this week, and a date before that.
  public func when(_ time: Date, now: Date = .now) -> String {
    let (day, today) = (time.day(in: .current), now.day(in: .current))
    let ago = day.days(until: today)
    if ago <= 0 { return clock(time) }
    if ago == 1 { return t("common.yesterday") }
    if ago < 7 { return time.formatted(.dateTime.weekday(.wide).locale(locale)) }
    return self.day(day, today: today)
  }
  /// For a line of its own.
  public func moment(_ time: Date, _ zone: TimeZone = .current) -> String {
    let day = time.day(in: zone)
    let name = days.relative(day, today: Date.now.day(in: zone)) ?? self.day(day)
    // Chinese, Japanese and Korean put no comma between a day and a time.
    return name + (isWide ? " " : ", ") + clock(time, zone)
  }

  public func kind(_ kind: ThingKind) -> String { t("kind.\(kind.rawValue)") }
  public func name(_ thing: Thing) -> String { thing.title.isEmpty ? kind(thing.kind) : thing.title }
  public func facts(_ thing: Thing) -> [String] {
    thing.facts.map { fact in
      switch fact {
      case .days(let from, let to?): range(from, to)
      case .days(let day, nil): days.relative(day) ?? self.day(day)
      case .time(let time, let zone): moment(time, zone ?? .current)
      case .money(let amount, let currency): amount.formatted(.currency(code: currency).locale(clocks))
      case .minutes(let minutes): t("fact.minutes", ["minutes": minutes])
      case .words(let words): words
      }
    }
  }
  /// Everything someone may type to find it, also the month in full, since most photos have no name.
  public func searchWords(_ thing: Thing) -> [String] {
    var month: [String] = []
    if case .days(let day, _)? = thing.facts.first {
      var style = Date.FormatStyle.dateTime.year().month(.wide).locale(locale)
      style.timeZone = .gmt
      month = [day.date.formatted(style)]
    }
    return [kind(thing.kind), t("insert.all.\(thing.kind.rawValue)")] + facts(thing) + month
  }
  /// How far along a trip is.
  public func phase(_ trip: Trip, now: Date = .now) -> String? {
    let today = trip.today(now)
    guard !trip.from.isEmpty, trip.to >= today else { return nil }
    let ahead = today.days(until: trip.from)
    return ahead > 0
      ? t("trip.ahead", ["days": ahead])
      : t("trip.on", ["day": 1 - ahead, "of": trip.from.days(until: trip.to) + 1])
  }
}
