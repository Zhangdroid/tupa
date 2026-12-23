import Foundation
import TupaRecords

/// One field of a record that a person can read.
public struct Fact: Hashable, Sendable {
  /// The names that lead to it, such as `itineraryV1`, `place`.
  public var path: [String]
  public var value: JSON
}

/// For machines, or shown elsewhere. The original has all of it.
private let quiet: Set = ["assetId", "color", "width", "height", "version", "scene"]
private let names = ["title", "name", "subject", "label"]
private func isID(_ text: String) -> Bool { text.count == 36 && UUID(uuidString: text) != nil }

/// Reads any payload, also one of an app that this one has never heard of.
public func facts(of payload: Payload) -> [Fact] {
  var facts: [Fact] = []
  func walk(_ value: JSON, _ path: [String]) {
    if let name = path.last, quiet.contains(name) { return }
    switch value {
    case .null: return
    case .string(let text): if text.isEmpty || isID(text) { return }
    case .array(let entries):
      let words = entries.compactMap { entry -> String? in
        switch entry {
        case .string(let text): text.isEmpty || isID(text) ? nil : text
        case .int(let number): String(number)
        case .double(let number): String(number)
        default: nil
        }
      }
      if !words.isEmpty {
        facts.append(Fact(path: path, value: .string(words.joined(separator: ", "))))
      }
      for entry in entries where entry.object != nil { walk(entry, path) }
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
  let text = record.payload["content"]?.string ?? record.payload["excerpt"]?.string ?? ""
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

/// What the bytes are, because a record may not say it, or say it wrong.
public func sniff(_ data: Data) -> String? {
  let head = String(decoding: data.prefix(12).map { $0 < 128 ? $0 : 63 }, as: UTF8.self)
  let bytes = [UInt8](data.prefix(4))
  if head.hasPrefix("%PDF-") { return "application/pdf" }
  if bytes.starts(with: [0x89, 0x50, 0x4E, 0x47]) { return "image/png" }
  if bytes.starts(with: [0xFF, 0xD8, 0xFF]) { return "image/jpeg" }
  if head.hasPrefix("GIF8") { return "image/gif" }
  if head.hasPrefix("RIFF"), head.hasSuffix("WEBP") { return "image/webp" }
  if head.hasPrefix("ID3") { return "audio/mpeg" }
  guard head.dropFirst(4).hasPrefix("ftyp") else { return nil }
  // One family of containers, told apart by the four letters of its brand.
  let brand = head.dropFirst(8)
  if ["avif", "avis"].contains(brand) { return "image/avif" }
  if ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].contains(brand) {
    return "image/heic"
  }
  if brand == "qt  " { return "video/quicktime" }
  if brand.hasPrefix("M4A") { return "audio/mp4" }
  if brand.hasPrefix("iso") || brand.hasPrefix("mp4")
    || ["avc1", "M4V ", "MSNV", "dash"].contains(brand)
  {
    return "video/mp4"
  }
  return nil
}
