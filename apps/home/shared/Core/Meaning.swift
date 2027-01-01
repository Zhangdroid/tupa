import Foundation

/// What typed words mean besides themselves. It follows `web/core/data/meaning.ts`.
public struct Meaning: Hashable, Sendable {
  public var also: Query.Also
  /// The same for a person, such as `Photos` and `June 2026`.
  public var says: [String]
}

/// Between "photos" and "June" they say nothing.
private let small = Set(
  "in of from the for im in von aus vom de en del du des d’ au à le la の 的 의 에".split(separator: " ")
    .map(String.init))
/// What else people call a kind, in every language.
private let kindWords: [String: [String]] = {
  let resources = Bundle.module.resourceURL ?? Bundle.module.bundleURL
  guard let data = try? Data(contentsOf: resources.appending(path: "kind-words.json")) else {
    return [:]
  }
  return (try? JSONDecoder().decode([String: [String]].self, from: data)) ?? [:]
}()
/// How far back something may lie, when only the month is named, and how far ahead a trip may be.
private let (back, ahead) = (60, 3)

/// "photo" is as good as "photos", and "Foto" as "Fotos".
private func names(_ name: String, _ word: String) -> Bool {
  name == word || (word.count > 2 && name.hasPrefix(word) && name.count - word.count <= 2)
}
private func isEastern(_ text: String) -> Bool {
  text.unicodeScalars.contains { $0.properties.isIdeographic || (0x3040...0x30FF).contains($0.value)
    || (0xAC00...0xD7AF).contains($0.value) }
}

private func monthNames(_ locale: Locale, isWide: Bool) -> [String] {
  let format = DateFormatter()
  format.locale = locale
  let names = isWide ? format.standaloneMonthSymbols : format.shortStandaloneMonthSymbols
  return (names ?? []).map { $0.lowercased().trimmingCharacters(in: ["."]) }
}

/// What people say beside the words that the system knows.
private let spoken = [
  ("这个?(月|周)", "本$1"), ("這個?(月|週)", "本$1"), ("(上|本)个?星期", "$1周"), ("(上|本)個?星期", "$1週"),
]

/// "Last year" and "yesterday", in the language of the page or in English, and when that was.
private func relative(
  _ text: inout String, _ locales: [Locale], _ calendar: Calendar, _ now: Date
) -> (name: String, span: Query.Span)? {
  for locale in locales {
    let format = RelativeDateTimeFormatter()
    format.locale = locale
    format.dateTimeStyle = .named
    for unit in [Calendar.Component.year, .month, .weekOfYear, .day] {
      for away in [-1, 0] {
        var parts = DateComponents()
        // Foundation formats weeks through weekOfMonth. weekOfYear can yield an empty string.
        parts.setValue(away, for: unit == .weekOfYear ? .weekOfMonth : unit)
        var name = format.localizedString(from: parts).lowercased()
        if unit == .weekOfYear, away == 0, locale.language.languageCode?.identifier == "zh",
          let alias = ["这周", "這週", "本周", "本週"].first(where: { text.contains($0) })
        { name = alias }
        guard !name.isEmpty else { continue }
        guard let range = text.range(of: name) else { continue }
        let next = text[range.upperBound...].first?.isLetter ?? false
        let before = text[..<range.lowerBound].last?.isLetter ?? false
        if !isEastern(name), next || before { continue }
        guard let start = calendar.dateInterval(of: unit, for: now)?.start,
          let from = calendar.date(byAdding: unit, value: away, to: start),
          let to = calendar.date(byAdding: unit, value: away + 1, to: start)
        else { continue }
        text.replaceSubrange(range, with: " ")
        return (name, Query.Span(from: from, to: to))
      }
    }
  }
  return nil
}

/// "photos of June 2026" means a kind and a time. Nothing when the words are only words. The search
/// still finds the words themselves too, so a wrong guess hides nothing.
public func meaning(
  of text: String, kinds: [(kind: Kind, name: String)], locale: Locale, now: Date = .now,
  zone: TimeZone = .current
) -> Meaning? {
  var rest = text.precomposedStringWithCompatibilityMapping.lowercased()
  var year: Int?
  var month: Int?
  var date: Int?
  var kind: (kind: Kind, name: String)?

  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = zone
  calendar.locale = locale
  // Weeks begin on Sunday in English here, and on Monday elsewhere.
  calendar.firstWeekday = locale.language.languageCode == .english ? 1 : 2
  for (said, name) in spoken {
    rest = rest.replacingOccurrences(of: said, with: name, options: .regularExpression)
  }
  let then = relative(&rest, [locale, Locale(identifier: "en")], calendar, now)
  // Without spaces between the words, each is cut out.
  func cut(_ pattern: String) -> Int? {
    guard let range = rest.range(of: pattern, options: .regularExpression) else { return nil }
    let number = Int(rest[range].filter { $0.isASCII && $0.isNumber })
    rest.replaceSubrange(range, with: " ")
    return number
  }
  if let whole = rest.firstMatch(
    of: /(?:^|[^0-9])((?:19|20)[0-9]{2})[-\/.](1[0-2]|0?[1-9])[-\/.](3[01]|[12][0-9]|0?[1-9])(?![0-9])/)
  {
    (year, month, date) = (Int(whole.output.1), Int(whole.output.2), Int(whole.output.3))
    rest.replaceSubrange(whole.range, with: " ")
  }
  year = year ?? cut("[0-9]{4}\\s*[年년]")
  // Only behind a month is it the day of one: 12月24日.
  if month == nil,
    let both = rest.firstMatch(
      of: /(1[0-2]|0?[1-9])\s*[月월]\s*(3[01]|[12][0-9]|0?[1-9])\s*[日号號일]/)
  {
    (month, date) = (Int(both.output.1), Int(both.output.2))
    rest.replaceSubrange(both.range, with: " ")
  }
  month = month ?? cut("(?<![0-9])(1[0-2]|0?[1-9])\\s*[月월]")
  for one in kinds {
    let said = ([one.name.lowercased()] + (kindWords[one.kind.id] ?? [])).filter(isEastern)
    guard let range = said.lazy.compactMap({ rest.range(of: $0) }).first else { continue }
    kind = one
    rest.replaceSubrange(range, with: " ")
    break
  }

  let words = rest.split { $0.isWhitespace || $0 == "," }.map(String.init)
  let locales = [locale, Locale(identifier: "en")]
  let wide = locales.map { monthNames($0, isWide: true) }
  // Three letters alone are more often the start of a longer word.
  let short = words.count > 1 ? locales.map { monthNames($0, isWide: false) } : []
  var left: [String] = []
  func isMonth(_ at: Int) -> Bool {
    guard words.indices.contains(at) else { return false }
    let bare = words[at].trimmingCharacters(in: ["."])
    return (wide + short).contains { $0.contains(bare) }
  }
  for (at, word) in words.enumerated() {
    // Dec 24, and 24 December.
    if date == nil, let number = Int(word.trimmingCharacters(in: ["."])),
      (1...31).contains(number), isMonth(at - 1) || isMonth(at + 1)
    {
      date = number
      continue
    }
    if year == nil, word.count == 4, word.hasPrefix("19") || word.hasPrefix("20"),
      let number = Int(word)
    {
      year = number
      continue
    }
    let bare = word.trimmingCharacters(in: ["."])
    if month == nil, let at = (wide + short).lazy.compactMap({ $0.firstIndex(of: bare) }).first {
      month = at + 1
      continue
    }
    if kind == nil,
      let found = kinds.first(where: { one in
        names(one.name.lowercased(), word) || names(one.kind.id, word)
          || (kindWords[one.kind.id] ?? []).contains { names($0, word) }
      })
    {
      kind = found
      continue
    }
    left.append(word)
  }
  if kind == nil, then == nil, year == nil, month == nil { return nil }

  let thisYear = calendar.component(.year, from: now)
  func day(_ year: Int, _ month: Int) -> Date {
    calendar.date(from: DateComponents(year: year, month: month, day: 1)) ?? now
  }
  var during: [Query.Span] = []
  let isThen = year == nil && month == nil
  if isThen, let then {
    during = [then.span]
  } else if let month {
    let years = year.map { [$0] } ?? Array((thisYear - back)...(thisYear + ahead))
    during = years.compactMap { year in
      guard let date else { return Query.Span(from: day(year, month), to: day(year, month + 1)) }
      // Not every year has a 29 February.
      let first = day(year, month)
      guard let from = calendar.date(byAdding: .day, value: date - 1, to: first),
        calendar.component(.month, from: from) == month,
        let to = calendar.date(byAdding: .day, value: 1, to: from)
      else { return nil }
      return Query.Span(from: from, to: to)
    }
  } else if let year {
    during = [Query.Span(from: day(year, 1), to: day(year + 1, 1))]
  }

  var says = kind.map { [$0.name] } ?? []
  if isThen, let then {
    says.append(then.name)
  } else if !during.isEmpty {
    var style = Date.FormatStyle.dateTime
    if month != nil { style = style.month(.wide) }
    if date != nil { style = style.day() }
    if year != nil { style = style.year() }
    style = style.locale(locale)
    style.timeZone = zone
    let first = day(year ?? thisYear, month ?? 1)
    let named = calendar.date(byAdding: .day, value: (date ?? 1) - 1, to: first) ?? first
    says.append(named.formatted(style))
  }
  let q = left.filter { !small.contains($0) }.joined(separator: " ")
  return Meaning(
    also: Query.Also(
      types: kind?.kind.types, during: during.isEmpty ? nil : during, q: q.isEmpty ? nil : q),
    says: says)
}
