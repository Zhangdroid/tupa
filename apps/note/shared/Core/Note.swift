import Foundation
import TupaMessages
import TupaRecords
import TupaTime

/// Notes are the same records that the main app shows and an assistant writes, so no app has a type of
/// its own.
public let noteType = "tupa.note"

public struct Note: Identifiable, Hashable, Sendable {
  public let id: String
  public let zoneId: String
  /// What it is called everywhere. Without a title of its own these are its first words.
  public let title: String
  /// Whether a person gave it that title.
  public let named: Bool
  /// Markdown.
  public let content: String
  public let tags: [String]
  public let star: Bool
  /// When its words last changed, in milliseconds. A star is no change.
  public let changed: Double
  /// Boxes that are not ticked off.
  public let open: Int
  public let refs: [Ref]
  let sample: Bool

  public init?(_ record: Record) {
    guard record.type == noteType else { return nil }
    let payload = record.payload
    func time(_ clock: String?) -> Double { Double(clock?.prefix(13) ?? "") ?? 0 }
    let own = payload["title"]?.string ?? ""
    (id, zoneId, content) = (record.id, record.zoneId, payload["content"]?.string ?? "")
    named = payload["untitled"]?.bool != true && !own.allSatisfy(\.isWhitespace)
    let first = named ? own : firstWords(content)
    title = first.isEmpty ? own : first
    tags = payload["tags"]?.array?.compactMap(\.string).filter { !$0.isEmpty } ?? []
    star = payload["star"]?.bool == true
    let edited = (payload["editedAt"]?.string).flatMap(Date.init(instant:))?.timeIntervalSince1970
    let (written, noted) = (time(record.clocks["p:content"]), time(record.clocks["p:editedAt"]))
    // An assistant writes the words without saying when, but the server knows.
    if let edited, written < noted + 60_000 {
      changed = edited * 1000
    } else {
      changed = written > 0 ? written : time(record.updatedAt)
    }
    open = boxes(in: content).count { !$0.done }
    refs = Ref.all(in: content)
    sample = payload["sample"]?.bool == true
  }

  public var date: Date { Date(timeIntervalSince1970: changed / 1000) }
  public var draft: Draft { Draft(title: named ? title : "", content: content) }

  /// The last one changed comes first.
  static func sorted(_ notes: [Note]) -> [Note] {
    notes.sorted { $0.changed == $1.changed ? $0.id > $1.id : $0.changed > $1.changed }
  }
}

/// What someone writes: a title that may be empty, and Markdown.
public struct Draft: Codable, Hashable, Sendable {
  public var title: String
  public var content: String
  public init(title: String = "", content: String = "") {
    (self.title, self.content) = (title, content)
  }
  /// Nothing worth keeping was written.
  public var isBlank: Bool { (title + content).allSatisfy(\.isWhitespace) }
}

// MARK: Words without signs

/// The words without the signs of Markdown.
public func plain(_ content: String) -> String {
  Page(content).lines.map(\.plain).joined(separator: "\n")
}
extension Line {
  public var plain: String {
    guard case .table(let table) = kind else { return words }
    return table.rows.map { $0.map { $0.map(\.text).joined() }.joined(separator: " ") }
      .joined(separator: "\n")
  }
}

/// The first words, for a note without a title.
public func firstWords(_ content: String, longest: Int = 80) -> String {
  // Only the beginning is read, because the wall asks for every note.
  let some = content.split(separator: "\n").prefix(6).joined(separator: "\n\n")
  let line = plain(some).split(separator: "\n").lazy
    .map { $0.trimmingCharacters(in: .whitespaces) }.first { !$0.isEmpty } ?? ""
  if line.count <= longest { return line }
  let cut = line.prefix(longest)
  // Chinese has no spaces to cut at.
  if let space = cut.lastIndex(of: " "), cut.distance(from: cut.startIndex, to: space) > longest / 2 {
    return String(cut[..<space])
  }
  return String(cut)
}

// MARK: What is open

/// A line with a box, and its place in the text.
struct BoxLine {
  let sign: String.Index
  let done: Bool
  let words: Substring
}
/// Lines with a box, without those inside code.
func boxes(in content: String) -> [BoxLine] {
  var result: [BoxLine] = []
  var fence: Substring?
  var start = content.startIndex
  while start < content.endIndex {
    let end = content[start...].firstIndex(where: \.isNewline) ?? content.endIndex
    let line = content[start..<end]
    start = end < content.endIndex ? content.index(after: end) : end
    if let open = fence {
      if line.hasPrefix(open) { fence = nil }
      continue
    }
    if line.hasPrefix("```") || line.hasPrefix("~~~") {
      fence = line.prefix(3)
      continue
    }
    let rest = line.drop { $0.isWhitespace || $0 == ">" }
    guard let point = rest.first, "-*+".contains(point), rest.count >= 5 else { continue }
    let sign = rest.index(rest.startIndex, offsetBy: 3)
    let after = rest.index(after: sign)
    guard rest.dropFirst().hasPrefix(" ["), " xX".contains(rest[sign]), rest[after] == "]" else {
      continue
    }
    result.append(
      BoxLine(sign: sign, done: rest[sign] != " ", words: rest[rest.index(after: after)...]))
  }
  return result
}

public struct OpenItem: Identifiable, Hashable, Sendable {
  public let note: Note
  /// Counted from the top of the note.
  public let index: Int
  public let words: String
  public let done: Bool
  public var id: String { "\(note.id) \(index) \(words)" }
}

extension Note {
  public var items: [OpenItem] {
    boxes(in: content).enumerated().map { index, box in
      OpenItem(
        note: self, index: index,
        words: plain(String(box.words)).trimmingCharacters(in: .whitespacesAndNewlines),
        done: box.done)
    }
  }
}

/// The same text with one box ticked or empty again. Every other sign stays as it was written.
public func tick(_ content: String, _ index: Int, _ done: Bool) -> String {
  let found = boxes(in: content)
  guard found.indices.contains(index) else { return content }
  var content = content
  let sign = found[index].sign
  content.replaceSubrange(sign...sign, with: done ? "x" : " ")
  return content
}

/// The notes that still matter: about a trip that is not over, kept on top, or changed in the last month.
/// Boxes that stayed empty on the packing list of an old trip do not greet anyone every day.
public func currentNotes(_ notes: [Note], _ trips: [Trip], now: Date = .now) -> [Note] {
  let ahead = Dictionary(trips.map { ($0.id, $0.to.isEmpty || $0.to >= $0.today(now)) }) { a, _ in a }
  return notes.filter { note in
    let about = note.refs.compactMap { ahead[$0.id] }
    if !about.isEmpty, !about.contains(true) { return note.star }
    return about.contains(true) || note.star
      || now.timeIntervalSince(note.date) < 31 * 86_400
  }
}

// MARK: Finding

func folded(_ words: String) -> String {
  words.precomposedStringWithCompatibilityMapping.lowercased()
}
/// The words that someone looks for, one by one.
public func parts(of q: String) -> [String] {
  folded(q).split(whereSeparator: \.isWhitespace).map(String.init)
}

/// Every word has to be somewhere: in the title, the words, a tag or the name of a record. `nameOf`
/// tells what a record is called today. The note itself holds the name it had before.
public func findNotes(_ notes: [Note], _ q: String, nameOf: (String) -> String?) -> [Note] {
  let parts = parts(of: q)
  if parts.isEmpty { return notes }
  return notes.filter { note in
    let words = SearchWords.shared.words(of: note)
    let names = folded(note.refs.compactMap { nameOf($0.id) }.joined(separator: "\n"))
    return parts.allSatisfy { words.contains($0) || names.contains($0) }
  }
}

/// Taking the signs out of thousands of notes is slow, so it is done once for each.
private final class SearchWords: @unchecked Sendable {
  static let shared = SearchWords()
  private final class Words {
    let text: String
    init(_ text: String) { self.text = text }
  }
  private let known = NSCache<NSString, Words>()
  func words(of note: Note) -> String {
    let key = "\(note.id) \(note.content.hashValue) \(note.title)" as NSString
    if let words = known.object(forKey: key) { return words.text }
    let words = folded(([note.title, plain(note.content)] + note.tags).joined(separator: "\n"))
    known.setObject(Words(words), forKey: key)
    return words
  }
}

// MARK: The wall

public struct NoteGroup: Identifiable, Hashable, Sendable {
  /// `first` for what is kept on top and the last month, then `year` or a year such as 2024.
  public let id: String
  public var notes: [Note]
}
/// By the time of the last change, with the notes that are kept on top before all others.
public func groupNotes(_ notes: [Note], today: Day, zone: TimeZone = .current) -> [NoteGroup] {
  var groups: [NoteGroup] = []
  func add(_ key: String, _ note: Note) {
    if let index = groups.firstIndex(where: { $0.id == key }) {
      groups[index].notes.append(note)
    } else {
      groups.append(NoteGroup(id: key, notes: [note]))
    }
  }
  for note in notes where note.star { add("first", note) }
  let month = today.adding(-30)
  for note in notes where !note.star {
    let day = note.date.day(in: zone)
    if day >= month {
      add("first", note)
    } else if day.prefix(4) == today.prefix(4) {
      add("year", note)
    } else {
      add(String(day.prefix(4)), note)
    }
  }
  return groups
}

/// The trip that is under way or begins within six weeks, with the notes about it.
public struct NearTrip: Hashable, Sendable {
  public let trip: Trip
  public let notes: [Note]
}
public func nearTrip(_ notes: [Note], _ trips: [Trip], now: Date = .now) -> NearTrip? {
  trips.filter { trip in
    let today = trip.today(now)
    return !trip.from.isEmpty && trip.to >= today && today.days(until: trip.from) <= 42
  }
  .sorted { $0.from < $1.from }.lazy
  .map { trip in NearTrip(trip: trip, notes: notes.filter(trip.isIn)) }
  .first { !$0.notes.isEmpty }
}
extension Trip {
  /// The trip itself or anything that lies in its zone, such as a plan.
  public func isIn(_ note: Note) -> Bool {
    note.refs.contains { $0.id == id || ($0.zoneId == zoneId && zoneId != note.zoneId) }
  }
}

/// The notes in which this record is.
public func mentions(_ notes: [Note], of id: String) -> [Note] {
  notes.filter { note in note.id != id && note.refs.contains { $0.id == id } }
}
