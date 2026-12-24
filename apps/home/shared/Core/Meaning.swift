import Foundation

/// What typed words mean besides themselves. It follows `src/data/meaning.ts`.
public struct Meaning: Hashable, Sendable {
  public var also: Query.Also
  /// The same for a person, such as `Photos` and `June 2026`.
  public var says: [String]
}

/// Between "photos" and "June" they say nothing.
private let small = Set(
  "in of from the for im in von aus vom de en del du des d’ au à le la の 的 의 에".split(separator: " ")
    .map(String.init))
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

/// "photos of June 2026" means a kind and a time. Nothing when the words are only words. The search
/// still finds the words themselves too, so a wrong guess hides nothing.
public func meaning(
  of text: String, kinds: [(kind: Kind, name: String)], locale: Locale, now: Date = .now,
  zone: TimeZone = .current
) -> Meaning? {
  var rest = text.precomposedStringWithCompatibilityMapping.lowercased()
  var year: Int?
  var month: Int?
  var kind: (kind: Kind, name: String)?

  // Without spaces between the words, each is cut out.
  func cut(_ pattern: String) -> Int? {
    guard let range = rest.range(of: pattern, options: .regularExpression) else { return nil }
    let number = Int(rest[range].filter { $0.isASCII && $0.isNumber })
    rest.replaceSubrange(range, with: " ")
    return number
  }
  year = cut("[0-9]{4}\\s*[年년]")
  month = cut("(?<![0-9])(1[0-2]|0?[1-9])\\s*[月월]")
  for one in kinds where isEastern(one.name) {
    guard let range = rest.range(of: one.name.lowercased()) else { continue }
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
  for word in words {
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
      })
    {
      kind = found
      continue
    }
    left.append(word)
  }
  if kind == nil, year == nil, month == nil { return nil }

  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = zone
  let thisYear = calendar.component(.year, from: now)
  func day(_ year: Int, _ month: Int) -> Date {
    calendar.date(from: DateComponents(year: year, month: month, day: 1)) ?? now
  }
  var during: [Query.Span] = []
  if let month {
    let years = year.map { [$0] } ?? Array((thisYear - back)...(thisYear + ahead))
    during = years.map { Query.Span(from: day($0, month), to: day($0, month + 1)) }
  } else if let year {
    during = [Query.Span(from: day(year, 1), to: day(year + 1, 1))]
  }

  var says = kind.map { [$0.name] } ?? []
  if !during.isEmpty {
    var style = Date.FormatStyle.dateTime
    if month != nil { style = style.month(.wide) }
    if year != nil { style = style.year() }
    style = style.locale(locale)
    style.timeZone = zone
    says.append(day(year ?? thisYear, month ?? 1).formatted(style))
  }
  let q = left.filter { !small.contains($0) }.joined(separator: " ")
  return Meaning(
    also: Query.Also(
      types: kind?.kind.types, during: during.isEmpty ? nil : during, q: q.isEmpty ? nil : q),
    says: says)
}
