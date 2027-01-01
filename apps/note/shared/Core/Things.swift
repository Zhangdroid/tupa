import Foundation
import TupaRecords
import TupaTime

public let tripType = "tupa.trip"
public let photoType = "tupa.photo"

/// What people call a record.
public enum ThingKind: String, CaseIterable, Sendable {
  case trip, photo, video, audio, document, note, book, bookmark, plan, task, reminder, place, person
  case organization, expense, email, workout, collection, other

  private var names: [String] {
    switch self {
    case .document: ["document", "file"]
    case .plan: ["event", "booking"]
    case .person: ["person", "contact"]
    case .expense: ["expense", "purchase"]
    case .other: []
    default: [rawValue]
    }
  }
  private static let known: [String: ThingKind] = Dictionary(
    uniqueKeysWithValues: allCases.flatMap { kind in kind.names.map { ("tupa." + $0, kind) } })
  public init(type: String) { self = Self.known[type] ?? .other }

  /// What lies in the zone of the person and is worth a card. Trips come from zones of their own.
  static var types: Set<String> { Set(known.keys).subtracting([tripType]) }
}

/// Everything of the person that a note can hold. The trips lie beside it.
public let personal = PersonalRecords(types: ThingKind.types, beside: tripType)

public enum Fact: Hashable, Sendable {
  case days(Day, Day?)
  case time(Date, TimeZone?)
  case money(Double, String)
  case minutes(Int)
  case words(String)
}

/// A record that can be put into a note.
public struct Thing: Identifiable, Hashable, Sendable {
  public let ref: Ref
  public let kind: ThingKind
  /// Empty when nobody gave it a name.
  public let title: String
  public let facts: [Fact]
  /// The file of a photo.
  public let file: String?
  public let color: String?
  /// How much wider than high a photo is, if its record says so.
  public let ratio: Double?
  public let createdAt: String
  public let trip: Trip?
  public var id: String { ref.id }

  public init(_ record: Record) {
    let payload = record.payload
    ref = Ref(type: record.type, zoneId: record.zoneId, id: record.id)
    kind = ThingKind(type: record.type)
    let title = titleOf(kind, payload)
    self.title = title
    facts = factsOf(kind, payload, title: title)
    file = kind == .photo ? payload["assetId"]?.string : nil
    color = payload["color"]?.string
    let (wide, high) = (payload["width"]?.double ?? 0, payload["height"]?.double ?? 0)
    ratio = wide > 0 && high > 0 ? wide / high : nil
    createdAt = record.createdAt
    trip = kind == .trip ? Trip(record) : nil
  }
}

private func text(_ value: JSON?) -> String {
  value?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
}
private func words(_ values: JSON?...) -> [Fact] {
  values.map(text).filter { !$0.isEmpty }.map(Fact.words)
}

private func titleOf(_ kind: ThingKind, _ payload: Payload) -> String {
  let inner = payload.sorted { $0.key < $1.key }.compactMap(\.value.object)
  for fields in [payload] + inner {
    for name in ["title", "name", "subject", "label"] {
      let title = text(fields[name])
      // Such as IMG_2034.HEIC, which says nothing about the picture.
      let isFile = kind == .photo && title.firstMatch(of: /(?i)\.[a-z0-9]{2,5}$/) != nil
      if !title.isEmpty, !isFile { return title }
    }
  }
  return String(text(payload["content"]).prefix { !$0.isNewline }.prefix(80))
}

/// The few facts that tell one thing from another of its kind.
private func factsOf(_ kind: ThingKind, _ payload: Payload, title: String) -> [Fact] {
  switch kind {
  case .trip:
    let (from, to, places) = tripDays(payload)
    let names = places.filter { !title.contains($0) }.joined(separator: ", ")
    return (from.isEmpty ? [] : [.days(from, to)]) + (names.isEmpty ? [] : [.words(names)])
  case .photo, .video:
    let taken = text(payload["takenAt"])
    let day = Day((taken.isEmpty ? text(payload["occurredAt"]) : taken).prefix(10))
    return day.count == 10 ? [.days(day, nil)] : []
  case .plan:
    let plan = payload["itineraryV1"]
    let start = Date(instant: text(payload["start"]))
    return (start.map { [.time($0, TimeZone(identifier: text(plan?["timeZone"])))] } ?? [])
      + words(plan?["place"] ?? payload["place"])
  case .task, .reminder:
    let due = text(payload["due"])
    if due.isEmpty { return [] }
    return due.count > 10 ? Date(instant: due).map { [.time($0, nil)] } ?? [] : [.days(due, nil)]
  case .book: return words(payload["author"])
  case .bookmark:
    let host = URL(string: text(payload["url"]))?.host() ?? ""
    return host.isEmpty ? [] : [.words(host.replacing(/^www\./, with: ""))]
  case .email: return words(payload["from"])
  case .expense:
    let currency = text(payload["currency"])
    guard let amount = payload["amount"]?.double, currency.wholeMatch(of: /[A-Z]{3}/) != nil else {
      return []
    }
    return [.money(amount, currency)]
  case .workout: return payload["duration"]?.double.map { [.minutes(Int(($0 / 60).rounded()))] } ?? []
  case .place: return words(payload["address"] ?? payload["note"])
  case .person, .organization: return words(payload["email"] ?? payload["note"])
  case .other:
    // An app that this one has never heard of.
    return payload.sorted { $0.key < $1.key }.map { text($0.value) }
      .filter {
        !$0.isEmpty && $0 != title && $0.count <= 60
          && $0.prefixMatch(of: /[0-9a-f]{8}-[0-9a-f]{4}-/) == nil
      }
      .prefix(2).map(Fact.words)
  default: return []
  }
}

private func tripDays(_ payload: Payload) -> (from: Day, to: Day, places: [String]) {
  let trip = payload["tripV1"]
  let (from, end) = (text(trip?["startDay"]), text(trip?["endDay"]))
  let places = trip?["destinations"]?.array?.map { text($0["name"]) }.filter { !$0.isEmpty } ?? []
  let single = text(trip?["destination"])
  return (from, end.isEmpty ? from : end, places.isEmpty && !single.isEmpty ? [single] : places)
}

public struct Trip: Identifiable, Hashable, Sendable {
  public let id: String
  public let zoneId: String
  public let title: String
  public let from: Day
  public let to: Day
  public let places: [String]
  /// Of the place. The days of a trip change when they change there.
  public let zone: TimeZone?
  public let scene: String
  /// The picture from a photo service, as it stands in the record.
  public let photo: JSON?
  /// An own picture.
  public let file: String?

  public init?(_ record: Record) {
    guard record.type == tripType else { return nil }
    let payload = record.payload
    (id, zoneId, title) = (record.id, record.zoneId, text(payload["title"]))
    (from, to, places) = tripDays(payload)
    zone = TimeZone(identifier: text(payload["tripV1"]?["timeZone"]))
    scene = text(payload["scene"])
    photo = text(payload["photo"]?["url"]).isEmpty ? nil : payload["photo"]
    file = payload["cover"]?.object == nil ? nil : payload["assetId"]?.string
  }
  /// The day it is now where the trip is.
  public func today(_ now: Date = .now) -> Day { now.day(in: zone ?? .current) }
}

/// What can be put into a note, the last one added first. `wordsOf` are its kind and facts, as the
/// language of this person writes them, so that a nameless photo can be found too.
public func findThings(_ things: [Thing], _ q: String, wordsOf: (Thing) -> [String]) -> [Thing] {
  let parts = parts(of: q)
  return things.filter { thing in
    if parts.isEmpty { return true }
    let all = folded(([thing.title] + wordsOf(thing)).joined(separator: "\n"))
    return parts.allSatisfy(all.contains)
  }
  .sorted { $0.createdAt > $1.createdAt }
}

/// Everything on this device, read once for all screens.
public struct Library: Sendable {
  public private(set) var notes: [Note] = []
  public private(set) var trips: [Trip] = []
  public private(set) var things: [String: Thing] = [:]
  private var records: [String: Record] = [:]

  /// `before` spares reading again what has not changed, since a pause in the writing changes one note.
  public init(_ records: [Record] = [], before: Library? = nil) {
    let known = Dictionary(uniqueKeysWithValues: (before?.notes ?? []).map { ($0.id, $0) })
    for record in records {
      let old = before?.records[record.id] == record ? before?.things[record.id] : nil
      let thing = old ?? Thing(record)
      things[record.id] = thing
      self.records[record.id] = record
      if let trip = thing.trip { trips.append(trip) }
      if let note = old == nil ? Note(record) : known[record.id] { notes.append(note) }
    }
    notes = Note.sorted(notes)
  }
}
