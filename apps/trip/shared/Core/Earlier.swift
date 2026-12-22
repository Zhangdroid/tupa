import Foundation
import TupaRecords

#if canImport(SQLite3)
  import SQLite3
#endif

/// The trips of the first Trip in the App Store, which kept them on the iPhone. An update finds its
/// file in place. This only reads that file, so nothing is lost if an import goes wrong.
public struct EarlierLibrary: Sendable {
  public private(set) var trips: [EarlierTrip] = []
  /// Trips that could not be read. The file still has them.
  public private(set) var unreadable = 0
  /// What the person called themselves, to find them among the travelers.
  public private(set) var name = ""

  private static let profile = "00000000-0000-7000-8000-000000000001"

  init(_ documents: [String: Data]) {
    struct Profile: Decodable { var name: String? }
    for (id, data) in documents.sorted(by: { $0.key < $1.key }) {
      if id == Self.profile {
        name = (try? JSONDecoder().decode(Profile.self, from: data))?.name ?? ""
      } else if let trip = try? JSONDecoder().decode(EarlierTrip.self, from: data) {
        trips.append(trip)
      } else {
        unreadable += 1
      }
    }
  }

  #if canImport(SQLite3)
    public enum Failure: Error { case unreadable }

    /// `folder` is Application Support. Returns nil if the first Trip was never used here.
    public static func read(in folder: URL) throws -> EarlierLibrary? {
      let file = folder.appending(path: "Trip.sqlite")
      guard FileManager.default.fileExists(atPath: file.path) else { return nil }
      var database: OpaquePointer?
      defer { sqlite3_close(database) }
      var query: OpaquePointer?
      defer { sqlite3_finalize(query) }
      guard sqlite3_open_v2(file.path, &database, SQLITE_OPEN_READONLY, nil) == SQLITE_OK,
        sqlite3_prepare_v2(
          database, "SELECT id, payload FROM records WHERE deleted = 0", -1, &query, nil)
          == SQLITE_OK
      else { throw Failure.unreadable }
      var documents: [String: Data] = [:]
      while true {
        switch sqlite3_step(query) {
        case SQLITE_ROW:
          guard let id = sqlite3_column_text(query, 0) else { throw Failure.unreadable }
          documents[String(cString: id)] =
            sqlite3_column_blob(query, 1).map {
              Data(bytes: $0, count: Int(sqlite3_column_bytes(query, 1)))
            } ?? Data()
        case SQLITE_DONE: return EarlierLibrary(documents)
        default: throw Failure.unreadable
        }
      }
    }
  #endif
}

/// A trip as the first Trip stored it. Pictures are left out.
public struct EarlierTrip: Decodable, Sendable, Identifiable {
  struct Traveler: Decodable, Sendable {
    let id: UUID
    let name: String
  }
  struct Destination: Decodable, Sendable {
    let name: String
    let detail: String?
    let country: String?
    let zone: String?
    let latitude: Double?
    let longitude: Double?
    let currency: String?
  }
  struct Stop: Decodable, Sendable {
    let title: String
    let date: Date
    let kind: String?
    let location: String?
    let notes: String?
    let confirmation: String?
    let status: String?
    let end: Date?
    let latitude: Double?
    let longitude: Double?
    let carrier: String?
    let number: String?
    let seat: String?
    let price: Decimal?
    let priceCurrency: String?
    let provider: String?
    let room: String?
    let link: String?
    let who: [UUID]?
  }
  struct Expense: Decodable, Sendable {
    let title: String
    let amount: Decimal
    let payer: UUID
    let participants: [UUID]
    let date: Date
    let currency: String
    let settlement: Bool?
    let shares: [String: Decimal]?
    /// Money that one traveler gave another. Old files say so only in the title.
    var isPayment: Bool { settlement ?? (title == "Settlement") && participants.count == 1 }
  }

  public let id: UUID
  public let title: String
  let city: String?
  let start: Date
  let end: Date
  let timeZone: String?
  let latitude: Double?
  let longitude: Double?
  let travelers: [Traveler]?
  let items: [Stop]?
  let ideas: [Stop]?
  let expenses: [Expense]?
  let currency: String?
  let scene: String?
  let undated: Bool?
  let destinations: [Destination]?
}

// MARK: - Conversion

/// The server refuses a whole trip for one field that breaks its rules, so every field is checked.
private func text(_ value: String?, max: Int = 1024) -> String? {
  let value = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
  return value.isEmpty ? nil : String(decoding: value.utf16.prefix(max), as: UTF16.self)
}
private func code(_ value: String?, length: Int) -> String? {
  value.flatMap { $0.count == length && $0.allSatisfy { ("A"..."Z").contains($0) } ? $0 : nil }
}
private func position(_ latitude: Double?, _ longitude: Double?) -> (Double, Double)? {
  guard let latitude, let longitude, abs(latitude) <= 90, abs(longitude) <= 180 else { return nil }
  return (latitude, longitude)
}
private func zone(_ name: String?) -> TimeZone? { name.flatMap(TimeZone.init(identifier:)) }

/// Whole minor units, such as cents.
private func minor(_ amount: Decimal, _ currency: String) -> Int {
  var scaled = amount * pow(10, fractionDigits(currency))
  var rounded = Decimal()
  NSDecimalRound(&rounded, &scaled, 0, .plain)
  return rounded > 0 && rounded < Decimal(1 << 53) ? NSDecimalNumber(decimal: rounded).intValue : 0
}

extension EarlierTrip.Stop {
  fileprivate var newKind: StopKind {
    switch kind?.lowercased() {
    case "flight": .flight
    case "restaurant", "food": .meal
    case "lodging": .stay
    case "transport": .transport
    default: .activity
    }
  }
  /// What has no field of its own any more goes at the end of the notes.
  fileprivate var allNotes: String? {
    let cost = price.map { "\(priceCurrency ?? "") \($0)" }
    let rest = [carrier, provider, room, cost].compactMap { text($0) }.joined(separator: " · ")
    return text([notes, rest].compactMap { text($0, max: 8192) }.joined(separator: "\n"), max: 8192)
  }
}

extension EarlierTrip {
  private var zone: TimeZone { TripCore.zone(timeZone) ?? .current }

  private var details: TripDetails {
    var details = TripDetails()
    var places = (destinations ?? []).compactMap { place -> TripDestination? in
      guard let name = text(place.name) else { return nil }
      let position = position(place.latitude, place.longitude)
      return TripDestination(
        name: name, detail: text(place.detail), country: code(place.country, length: 2),
        timeZone: TripCore.zone(place.zone)?.identifier, currency: code(place.currency, length: 3),
        latitude: position?.0, longitude: position?.1)
    }
    if places.isEmpty, let city = text(city) {
      let position = position(latitude, longitude)
      places = [
        TripDestination(
          name: city, timeZone: zone.identifier, latitude: position?.0, longitude: position?.1)
      ]
    }
    details.destinations = places.isEmpty ? nil : Array(places.prefix(40))
    details.destination = places.first?.name
    details.timeZone = zone.identifier
    details.currency = code(currency, length: 3)
    if undated != true {
      details.startDay = start.day(in: zone)
      details.endDay = max(start, end).day(in: zone)
    }
    return details
  }

  /// Everything in the trip. The header comes first.
  fileprivate func records(me name: String) -> [NewRecord] {
    var header = TripInput(
      title: text(title) ?? text(city) ?? "Trip", details: details,
      scene: scene.flatMap(SceneChoice.init) ?? .arch
    ).payload()
    header["earlierId"] = .string(id.uuidString.lowercased())
    var records = [NewRecord(type: "tupa.trip", payload: header)]

    // The first traveler counts as the person who made the trip.
    let own = travelers?.first {
      $0.name.localizedCaseInsensitiveCompare(name.trimmingCharacters(in: .whitespaces))
        == .orderedSame
    }
    var people: [UUID: String] = [:]
    func add(_ id: UUID, _ name: String?) {
      guard people[id] == nil else { return }
      let record = uuid7()
      people[id] = record
      records.append(
        NewRecord(
          type: "tupa.participant", payload: ["name": .string(text(name) ?? "?")], id: record))
    }
    if let own { add(own.id, own.name) }
    for traveler in travelers ?? [] { add(traveler.id, traveler.name) }
    let costs = (expenses ?? []).filter {
      code($0.currency, length: 3) != nil && minor($0.amount, $0.currency) > 0
    }.sorted { $0.date < $1.date }
    for cost in costs { for person in [cost.payer] + cost.participants { add(person, nil) } }

    records += (items ?? []).map { stop($0, people) }
    records += (ideas ?? []).map(idea)
    return records + money(costs, people)
  }

  private func stop(_ stop: Stop, _ people: [UUID: String]) -> NewRecord {
    let kind = stop.newKind
    var details = StopDetails()
    if let position = position(stop.latitude, stop.longitude) {
      (details.latitude, details.longitude) = position
    }
    details.status = stop.status.flatMap { StopStatus(rawValue: $0.lowercased()) }
    details.confirmation = text(stop.confirmation)
    details.number = text(stop.number)
    details.seat = text(stop.seat)
    details.link = text(stop.link).flatMap { link in
      URL(string: link).flatMap {
        ["http", "https"].contains($0.scheme?.lowercased()) && $0.host() != nil ? link : nil
      }
    }
    let who = Set(stop.who ?? []).compactMap { people[$0] }.sorted()
    details.people = who.isEmpty ? nil : who
    var itinerary = details.payload.compactMapValues(\.self)
    itinerary["kind"] = .string(kind.rawValue)
    itinerary["timeZone"] = .string(zone.identifier)
    itinerary["place"] = text(stop.location).map(JSON.string)
    itinerary["notes"] = stop.allNotes.map(JSON.string)
    var payload: Payload = [
      "title": .string(text(stop.title) ?? text(stop.location) ?? "?"),
      "start": .string(stop.date.instant), "itineraryV1": .object(itinerary),
    ]
    if let end = stop.end, end >= stop.date { payload["end"] = .string(end.instant) }
    return NewRecord(
      type: [.stay, .flight].contains(kind) ? "tupa.booking" : "tupa.event", payload: payload)
  }

  private func idea(_ stop: Stop) -> NewRecord {
    var payload: Payload = [
      "name": .string(text(stop.title) ?? text(stop.location) ?? "?"),
      "kind": .string(stop.newKind.rawValue),
    ]
    payload["notes"] = text(
      [text(stop.location), stop.allNotes].compactMap(\.self).joined(separator: "\n"), max: 8192
    ).map(JSON.string)
    if let position = position(stop.latitude, stop.longitude) {
      payload["location"] = ["lat": .double(position.0), "lng": .double(position.1)]
    }
    return NewRecord(type: "tupa.place", payload: payload)
  }

  /// The first Trip kept one balance for each person. Now a payment settles a certain expense, so
  /// each old payment goes to the expenses its payer owed for, the oldest first.
  private func money(_ costs: [Expense], _ people: [UUID: String]) -> [NewRecord] {
    var purchases: [(id: String, purchase: Purchase)] = []
    func purchase(_ cost: Expense, minor total: Int) {
      let sharers = Set(cost.participants.isEmpty ? [cost.payer] : cost.participants)
        .sorted { $0.uuidString < $1.uuidString }
      // Rounds like the first Trip did, so nobody's balance changes.
      var running = Decimal()
      var given = 0
      var shares: [Share] = []
      for person in sharers {
        running +=
          cost.shares?[person.uuidString] ?? cost.amount / Decimal(sharers.count)
        let next =
          person == sharers.last
          ? total : max(given, min(total, minor(running, cost.currency)))
        shares.append(Share(participant: people[person]!, minor: next - given))
        given = next
      }
      purchases.append(
        (
          uuid7(),
          Purchase(
            day: cost.date.day(in: zone), title: text(cost.title), currency: cost.currency,
            totalMinor: total, payer: people[cost.payer]!, payers: nil, shares: shares)
        ))
    }
    for cost in costs where !cost.isPayment {
      purchase(cost, minor: minor(cost.amount, cost.currency))
    }
    var repayments: [Repayment] = []
    for cost in costs where cost.isPayment {
      let (from, to) = (people[cost.payer]!, people[cost.participants[0]]!)
      var left = minor(cost.amount, cost.currency)
      for (id, known) in purchases where known.currency == cost.currency && left > 0 {
        for debt in transfers([(id, known)], repayments) where debt.from == from && debt.to == to {
          let part = min(left, debt.minor)
          // A payment cannot be older than what it pays for.
          repayments.append(
            Repayment(
              day: max(cost.date.day(in: zone), known.day), currency: cost.currency, purchaseId: id,
              from: from, to: to, minor: part))
          left -= part
        }
      }
      // Paid through a third person, or in another currency than the expense. Kept as money spent
      // for the other person, which leaves every balance as it was.
      if left > 0, from != to { purchase(cost, minor: left) }
    }
    return purchases.compactMap { id, value in
      (try? JSON(encoding: value)).map {
        NewRecord(type: "tupa.purchase", payload: ["purchase": $0], id: id)
      }
    }
      + repayments.compactMap { value in
        (try? JSON(encoding: value)).map {
          NewRecord(type: "tupa.repayment", payload: ["repayment": $0])
        }
      }
  }
}

extension RecordStore {
  /// Trips of the first Trip that are not here yet, also when another iPhone brought them.
  public func missing(from library: EarlierLibrary) -> [EarlierTrip] {
    let known = Set(records.compactMap { $0.payload["earlierId"]?.string })
    return library.trips.filter { !known.contains($0.id.uuidString.lowercased()) }
  }

  /// Brings over what is missing. Each trip is saved completely or not at all. Sync first, so trips
  /// that another iPhone brought are known. Returns how many trips came over.
  @discardableResult
  public func bring(_ library: EarlierLibrary) throws -> Int {
    let trips = missing(from: library)
    for trip in trips {
      let records = trip.records(me: library.name)
      try createZone("Trip", header: records[0], more: Array(records.dropFirst()))
    }
    return trips.count
  }
}
