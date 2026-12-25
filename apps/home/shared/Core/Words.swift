import Foundation
import TupaMessages
import TupaRecords

public func messages(language: String) throws -> Messages {
  let resources = Bundle.module.resourceURL ?? Bundle.module.bundleURL
  return try Messages(language: language, app: resources.appending(path: "messages"))
}

/// The names of apps on the server, by their path.
public struct InstalledApp: Codable, Hashable, Sendable {
  public var path: String
  public var name: String
  public var names: [String: String]?
}

/// Everything on these pages that is written: names, days, sizes and amounts.
public struct Words: Sendable {
  let t: Messages
  public let locale: Locale
  let apps: [InstalledApp]
  let home: TimeZone
  /// `locale` follows the choices of the person, such as the clock.
  public init(
    _ messages: Messages, locale: Locale, apps: [InstalledApp] = [], home: TimeZone = .current
  ) {
    (t, self.locale, self.apps, self.home) = (messages, locale, apps, home)
  }
  private var isChinese: Bool { t.language.hasPrefix("zh") }
  /// What stands between two sentences.
  public var gap: String { isChinese || t.language == "ja" ? "" : " " }
  /// A name in Latin letters stands a little apart from the Chinese words around it.
  public func apart(_ pieces: [Messages.Piece]) -> [Messages.Piece] {
    guard isChinese else { return pieces }
    return pieces.enumerated().map { at, piece in
      guard at > 0, case .text(let text) = piece, case .tag(let name, let before) = pieces[at - 1],
        name == "b", before.last?.isASCII == true, text.first?.isASCII == false
      else { return piece }
      return .text(" " + text)
    }
  }

  public func word(_ name: String) -> String {
    let key = "word." + name
    let known = t(key)
    return known == key ? readable(name) : known
  }
  public func appName(_ id: String) -> String {
    let path = id.split(separator: ".").last.map(String.init) ?? id
    guard let app = apps.first(where: { $0.path == path }) else { return readable(path) }
    return app.names?[t.language] ?? app.name
  }
  public func typeName(_ type: String) -> String {
    let name = type.split(separator: ".").last.map(String.init) ?? type
    // An app of someone else may call it "item". The name of the app says more.
    guard t("word." + name) == "word." + name, let app = appOf(type) else { return word(name) }
    return appName(app)
  }
  public func kind(_ kind: Kind) -> String {
    kind.id.hasPrefix("app:") ? appName(String(kind.id.dropFirst(4))) : t("kind." + kind.id)
  }
  /// What a person calls it, or what it is when it has no name.
  public func title(_ record: Record) -> String {
    HomeCore.title(of: record) ?? typeName(record.type)
  }
  public func reader(_ reader: Reader) -> String {
    switch reader.sort {
    case .token: t("who.token")
    case .link: t("who.link")
    default: reader.name == nil || reader.name == reader.id ? appName(reader.id) : reader.name!
    }
  }
  /// Their names for a sentence. Links come last, where their words stand inside it.
  public func readers(_ all: [Reader]) -> [String] {
    let known = all.filter { $0.sort != .link }.map(reader).reduce(into: [String]()) {
      names, name in
      if !names.contains(name) { names.append(name) }
    }
    guard all.contains(where: { $0.sort == .link }) else { return known }
    let link = t("who.link")
    return known + [known.isEmpty ? link : link.prefix(1).lowercased() + link.dropFirst()]
  }
  public func list(_ names: [String]) -> String {
    var seen: Set<String> = []
    let names = names.filter { seen.insert($0).inserted }
    // The system leaves no space around the last word in Chinese.
    if isChinese {
      return names.count < 3 ? names.joined(separator: " 和 ") : names.joined(separator: "、")
    }
    return names.formatted(.list(type: .and).locale(locale))
  }

  private func text(_ date: Date, _ style: Date.FormatStyle, _ zone: TimeZone) -> String {
    var style = style.locale(locale)
    style.timeZone = zone
    return date.formatted(style)
  }
  private var month: Date.FormatStyle.Symbol.Month { isChinese ? .wide : .abbreviated }

  /// Without the year when it is this one.
  public func date(_ date: Date, zone: TimeZone? = nil) -> String {
    let zone = zone ?? home
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    let isThisYear = calendar.component(.year, from: date) == calendar.component(.year, from: .now)
    let style = Date.FormatStyle.dateTime.month(month).day()
    return text(date, isThisYear ? style : style.year(), zone)
  }
  public func moment(_ date: Date, zone: TimeZone? = nil) -> String {
    text(date, .dateTime.year().month(month).day().hour().minute(), zone ?? home)
  }
  /// The day of a thing, or when it was deleted. A photo has the day of the place it shows.
  public func day(_ item: Item) -> String {
    if !item.record.deleted, let there = wall(item.record.payload["takenAt"]?.string) {
      return date(there, zone: .gmt)
    }
    // An expense and a trip have a day and no hour, so it is the same day everywhere.
    if !item.record.deleted {
      for name in ["purchase", "repayment", "reversal", "tripV1"] {
        let inside = item.record.payload[name]
        if let day = inside?["day"]?.string ?? inside?["startDay"]?.string,
          let there = instant("\(day)T00:00:00Z")
        {
          return date(there, zone: .gmt)
        }
      }
    }
    return instant(item.occurred).map { date($0) } ?? ""
  }
  /// When a trip is, which its line in a list would not say, because it stands where it last changed.
  public func days(of record: Record) -> String? {
    let trip = record.payload["tripV1"]
    guard let first = trip?["startDay"]?.string, let start = instant(first + "T00:00:00Z") else {
      return nil
    }
    let last = trip?["endDay"]?.string ?? first
    guard last != first, let end = instant(last + "T00:00:00Z") else { return date(start, zone: .gmt) }
    return date(start, zone: .gmt) + " – " + date(end, zone: .gmt)
  }
  public func ago(_ date: Date) -> String {
    if -date.timeIntervalSinceNow < 60 { return t("common.justNow") }
    var style = Date.RelativeFormatStyle(presentation: .named, unitsStyle: .wide)
    style.locale = locale
    return date.formatted(style)
  }
  public func bytes(_ count: Int) -> String {
    Int64(count).formatted(.byteCount(style: .file, spellsOutZero: false).locale(locale))
  }
  public func count(_ number: Int) -> String { number.formatted(.number.locale(locale)) }

  /// Between short names in a row, where a sentence would be too long.
  public var comma: String {
    ["zh", "ja"].contains(locale.language.languageCode?.identifier) ? "、" : ", "
  }
  public func field(_ fact: Fact) -> String { word(fact.path.last ?? "") }
  /// `zone` is where it happens. A dinner in Kyoto is at six there, wherever the reader is.
  public func value(
    _ fact: Fact, currency: String? = nil, zone: String? = nil, endZone: String? = nil
  ) -> String {
    let name = fact.path.last ?? ""
    switch fact.value {
    case .bool(let value): return t(value ? "common.yes" : "common.no")
    case .int, .double:
      let number = fact.value.double!
      if let currency, name == "amount" {
        return Decimal(number).formatted(Decimal.FormatStyle.Currency(code: currency).locale(locale))
      }
      if let currency, name.lowercased().hasSuffix("minor") {
        let style = Decimal.FormatStyle.Currency(code: currency).locale(locale)
        // Yen has no smaller coin, and most others have a hundred of them.
        let digits = Self.withoutCents.contains(currency) ? 0 : 2
        return (Decimal(number) / pow(10, digits)).formatted(style)
      }
      return number.formatted(.number.precision(.fractionLength(0...6)).locale(locale))
    case .string(let value):
      if name == "kind" || name == "status" {
        let known = t("word.\(value)")
        return known == "word.\(value)" ? value : known
      }
      if name.lowercased() == "currency" {
        return locale.localizedString(forCurrencyCode: value) ?? value
      }
      if name.lowercased().hasSuffix("timezone") {
        return TimeZone(identifier: value)?.localizedName(for: .generic, locale: locale) ?? value
      }
      if name == "mime" { return value.split(separator: "/").last.map { $0.uppercased() } ?? value }
      if name == "takenAt", let there = wall(value) { return moment(there, zone: .gmt) }
      if value.wholeMatch(of: /\d{4}-\d\d-\d\d/) != nil, let day = instant(value + "T00:00:00Z") {
        return text(day, .dateTime.year().month(month).day(), .gmt)
      }
      if value.wholeMatch(of: /\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)/) != nil,
        let at = instant(value)
      {
        let there = (name == "end" ? endZone ?? zone : zone).flatMap { TimeZone(identifier: $0) }
        return moment(at, zone: there)
      }
      return value
    default: return ""
    }
  }
  private static let withoutCents: Set = [
    "JPY", "KRW", "VND", "CLP", "ISK", "XOF", "XAF", "PYG", "UGX",
  ]
}

/// What the clock on the wall showed there, written as if that place were on UTC. Nothing for a time
/// that does not say where it belongs.
private func wall(_ time: String?) -> Date? {
  guard let time, let match = time.wholeMatch(of: /(\d{4}-\d\d-\d\dT[\d:.]+)[+-]\d\d:\d\d/) else {
    return nil
  }
  return instant(match.1 + "Z")
}

extension Record {
  /// When it was last changed, or deleted. The clock of the server begins with milliseconds.
  public var changed: Date? {
    Double(updatedAt.prefix(13)).map { Date(timeIntervalSince1970: $0 / 1000) }
  }
}

/// With or without parts of a second.
public func instant(_ text: String) -> Date? {
  (try? Date(text, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
    ?? (try? Date(text, strategy: .iso8601))
}
