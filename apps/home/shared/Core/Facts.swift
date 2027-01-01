import Foundation
import TupaRecords

/// One field of a record that a person can read.
public struct Fact: Hashable, Sendable {
  /// The names that lead to it, such as `itineraryV1`, `place`.
  public var path: [String]
  public var value: JSON
}

/// For machines, or shown elsewhere. The original has all of it.
private let quiet: Set = [
  "assetId", "addedAt", "color", "width", "height", "version", "scene", "id", "alt", "sample", "latitude",
  "longitude", "lat", "lng",
]
private let names = ["title", "name", "subject", "label"]
private func isID(_ text: String) -> Bool { text.count == 36 && UUID(uuidString: text) != nil }

/// A place on the map also has a country, a currency and a time zone. People want its name.
private func place(in value: JSON) -> String? {
  guard let fields = value.object, fields["timeZone"]?.string != nil else { return nil }
  return fields["name"]?.string
}

/// Reads any payload, also one of an app that this one has never heard of.
public func facts(of payload: Payload, comma: String = ", ") -> [Fact] {
  var facts: [Fact] = []
  func walk(_ value: JSON, _ path: [String]) {
    if let name = path.last, quiet.contains(name) { return }
    // Who took the picture on the cover stands on the picture. It is not about the trip.
    if path.last == "photo", value.object?["url"]?.string != nil { return }
    if !path.isEmpty, let place = place(in: value) {
      facts.append(Fact(path: path, value: .string(place)))
      return
    }
    switch value {
    case .null: return
    case .string(let text):
      // An address inside a photo or a place is for the app. One of the thing itself stays.
      let isAddress = path.count > 2 && (text.hasPrefix("https://") || text.hasPrefix("http://"))
      if text.isEmpty || isID(text) || isAddress { return }
    case .array(let entries):
      let words = entries.compactMap { entry -> String? in
        if let place = place(in: entry) { return place }
        return switch entry {
        case .string(let text): text.isEmpty || isID(text) ? nil : text
        case .int(let number): String(number)
        case .double(let number): String(number)
        default: nil
        }
      }
      if !words.isEmpty {
        facts.append(Fact(path: path, value: .string(words.joined(separator: comma))))
      }
      for entry in entries where entry.object != nil && place(in: entry) == nil {
        walk(entry, path)
      }
      return
    case .object(let fields):
      // The order of the fields is not kept, so they always stand in the same one.
      for (name, field) in sorted(fields) { walk(field, path + [name]) }
      return
    default: break
    }
    facts.append(Fact(path: path, value: value))
  }
  walk(.object(payload), [])
  // A trip has the time zone of its own and that of its place. Entries of one list may be alike.
  return facts.enumerated().filter { at, fact in
    !facts[..<at].contains {
      $0.value == fact.value && $0.path.last == fact.path.last && $0.path != fact.path
    }
  }.map(\.element)
}

private let first = [
  "title", "name", "start", "startDay", "end", "endDay", "day", "takenAt", "destination", "place",
  "content",
]
private func sorted(_ fields: Payload) -> [(String, JSON)] {
  func place(_ name: String) -> Int { first.firstIndex(of: name) ?? first.count }
  return fields.map { ($0, $1) }.sorted { (place($0.0), $0.0) < (place($1.0), $1.0) }
}

/// The words that a person would call it by. Nothing when the record has none.
public func title(of record: Record) -> String? {
  let inner = sorted(record.payload).compactMap(\.1.object)
  for fields in [record.payload] + inner {
    for name in names {
      if let text = fields[name]?.string?.trimmingCharacters(in: .whitespacesAndNewlines),
        !text.isEmpty
      {
        return text
      }
    }
  }
  // A passage of a book is known by its first words.
  let text =
    ([record.payload] + inner).lazy
    .compactMap { $0["content"]?.string ?? $0["excerpt"]?.string }.first ?? ""
  let line = text.trimmingCharacters(in: .whitespacesAndNewlines).prefix { !$0.isNewline }
  return line.isEmpty ? nil : line.count > 80 ? line.prefix(80) + "…" : String(line)
}

/// `startDay` becomes "Start day", and `itineraryV1` "Itinerary".
public func readable(_ name: String) -> String {
  let words = name.replacing(/V\d+$/, with: "").replacing(/[_-]+/, with: " ")
    .replacing(/([a-z\d])([A-Z])/) { "\($0.1) \($0.2)" }
    .lowercased().trimmingCharacters(in: .whitespaces)
  return words.prefix(1).uppercased() + words.dropFirst()
}
