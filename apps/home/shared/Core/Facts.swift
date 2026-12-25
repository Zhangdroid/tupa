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

/// What the bytes are, because a record may not say it, or say it wrong.
public func sniff(_ data: Data) -> String? {
  let head = String(decoding: data.prefix(12).map { $0 < 128 ? $0 : 63 }, as: UTF8.self)
  let bytes = [UInt8](data.prefix(4))
  if head.hasPrefix("%PDF-") { return "application/pdf" }
  if bytes.starts(with: [0x89, 0x50, 0x4E, 0x47]) { return "image/png" }
  if bytes.starts(with: [0xFF, 0xD8, 0xFF]) { return "image/jpeg" }
  if head.hasPrefix("GIF8") { return "image/gif" }
  if head.hasPrefix("RIFF"), head.hasSuffix("WEBP") { return "image/webp" }
  if bytes == [0x49, 0x49, 0x2A, 0] || bytes == [0x4D, 0x4D, 0, 0x2A] { return "image/tiff" }
  if head.hasPrefix("RIFF"), head.hasSuffix("WAVE") { return "audio/wav" }
  if head.hasPrefix("RIFF"), head.hasSuffix("AVI ") { return "video/x-msvideo" }
  if head.hasPrefix("FORM"), head.hasSuffix("AIFF") || head.hasSuffix("AIFC") {
    return "audio/aiff"
  }
  if head.hasPrefix("ID3") { return "audio/mpeg" }
  if head.hasPrefix("fLaC") { return "audio/flac" }
  if head.hasPrefix("MThd") { return "audio/midi" }
  let start = data.prefix(64)
  if head.hasPrefix("OggS") {
    return start.range(of: Data("theora".utf8)) == nil ? "audio/ogg" : "video/ogg"
  }
  if bytes == [0x1A, 0x45, 0xDF, 0xA3] {
    return start.range(of: Data("matroska".utf8)) == nil ? "video/webm" : "video/x-matroska"
  }
  if head.hasPrefix("{\\rtf") { return "application/rtf" }
  // Sound without a label begins with its first frame.
  if bytes.count > 2, bytes[0] == 0xFF, bytes[2] >> 4 != 15, bytes[2] >> 2 & 3 != 3 {
    if bytes[1] & 0xE6 == 0xE2 { return "audio/mpeg" }
    if bytes[1] & 0xF6 == 0xF0 { return "audio/aac" }
  }
  guard head.dropFirst(4).hasPrefix("ftyp") else { return nil }
  // One family of containers, told apart by the four letters of its brand.
  let brand = head.dropFirst(8)
  if ["avif", "avis"].contains(brand) { return "image/avif" }
  if ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].contains(brand) {
    return "image/heic"
  }
  if brand == "qt  " { return "video/quicktime" }
  if brand.hasPrefix("3g") { return "video/3gpp" }
  if brand.hasPrefix("M4A") || brand.hasPrefix("M4B") { return "audio/mp4" }
  if brand.hasPrefix("iso") || brand.hasPrefix("mp4")
    || ["avc1", "M4V ", "MSNV", "dash"].contains(brand)
  {
    return "video/mp4"
  }
  return nil
}
