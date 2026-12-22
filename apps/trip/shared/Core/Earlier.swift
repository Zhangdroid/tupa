import Foundation
import TupaRecords
import TupaWorld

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
  /// The currency to settle in, for trips that do not say.
  private(set) var settleCurrency: String?

  private static let profile = "00000000-0000-7000-8000-000000000001"

  init(_ documents: [String: Data]) {
    struct Profile: Decodable {
      var name: String?
      var settleCurrency: String?
    }
    for (id, data) in documents.sorted(by: { $0.key < $1.key }) {
      if id == Self.profile {
        let profile = try? JSONDecoder().decode(Profile.self, from: data)
        name = profile?.name ?? ""
        settleCurrency = profile?.settleCurrency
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

/// A trip as the first Trip stored it.
public struct EarlierTrip: Decodable, Sendable, Identifiable {
  struct Traveler: Decodable, Sendable {
    let id: UUID
    let name: String
    let emoji: String?
    let photo: Data?
  }
  /// A cover from Unsplash.
  struct CoverPhoto: Decodable, Sendable {
    let id: String
    let url: String
    let author: String
    let profile: String
    let page: String
  }
  /// What one unit of a currency was worth on a day. Keys look like `JPY-USD-2027-03-27`.
  struct Rate: Decodable, Sendable {
    let rate: Decimal
    let source: String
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
  let settleCurrency: String?
  let rates: [String: Rate]?
  let destinations: [Destination]?
  let cover: Data?
  let unsplash: CoverPhoto?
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
  /// An idea has no fields for a booking, so its details go at the end of the notes.
  fileprivate var ideaNotes: String? {
    let cost = price.map { "\(priceCurrency ?? "") \($0)" }
    let rest = [carrier, provider, room, cost].compactMap { text($0) }.joined(separator: " · ")
    return text(
      [notes, rest].compactMap { text($0, max: 8192) }.joined(separator: "\n"), max: 8192)
  }
}

extension EarlierTrip.CoverPhoto {
  /// The first Trip did not keep the size and the color, so these are the usual shape of a photo
  /// and a plain gray. They only matter until it has loaded.
  fileprivate var photo: WorldPhoto? {
    func web(_ address: String) -> JSON? {
      address.hasPrefix("https://") && URL(string: address)?.host() != nil ? .string(address) : nil
    }
    guard URL(string: url)?.host() == "images.unsplash.com", let url = web(url),
      let profile = web(profile), let page = web(page), let id = text(id, max: 200),
      let author = text(author, max: 200)
    else { return nil }
    let photo: JSON = [
      "id": .string(id), "url": url, "width": 3000, "height": 2000, "color": "#808080",
      "author": .string(author), "authorUrl": profile, "source": "Unsplash", "sourceUrl": page,
    ]
    return photo.decoded()
  }
}

/// The pictures of a trip, ready to keep.
private struct Pictures: Sendable {
  var cover: EarlierPicture?
  var faces: [UUID: Data] = [:]
}

extension EarlierTrip {
  /// Large photos take a while, so this leaves the screen alone. A picture that cannot be read does
  /// not keep the trip from coming over.
  @concurrent fileprivate func pictures(
    _ redraw: @Sendable (Data, Int) -> EarlierPicture?
  ) async -> Pictures {
    // The same sizes as for pictures that are chosen now.
    var result = Pictures(cover: cover.flatMap { redraw($0, 2400) })
    for traveler in travelers ?? [] {
      result.faces[traveler.id] = traveler.photo.flatMap { redraw($0, 384)?.file }
    }
    return result
  }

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
  fileprivate func records(
    me name: String, settleIn fallback: String?, pictures: Pictures
  ) -> [NewRecord] {
    var input = TripInput(
      title: text(title) ?? text(city) ?? "Trip", details: details,
      scene: scene.flatMap(SceneChoice.init) ?? .arch, photo: unsplash?.photo)
    input.own = pictures.cover.map { ($0.file, $0.cover) }
    var header = input.payload()
    // An empty currency means that this trip settles in the original ones.
    if let target = code(settleCurrency ?? fallback, length: 3) {
      var details = header["tripV1"]?.object ?? [:]
      details["settleCurrency"] = .string(target)
      let typed = typedRates(to: target)
      details["rates"] = typed.isEmpty ? nil : .object(typed)
      header["tripV1"] = .object(details)
    }
    header["earlierId"] = .string(id.uuidString.lowercased())
    var records = [NewRecord(type: "tupa.trip", payload: header, file: pictures.cover?.file)]

    // The first traveler counts as the person who made the trip.
    let own = travelers?.first {
      $0.name.localizedCaseInsensitiveCompare(name.trimmingCharacters(in: .whitespaces))
        == .orderedSame
    }
    var people: [UUID: String] = [:]
    func add(_ id: UUID, _ name: String?, _ emoji: String? = nil) {
      guard people[id] == nil else { return }
      let record = uuid7()
      people[id] = record
      var payload: Payload = ["name": .string(text(name) ?? "?")]
      let face = pictures.faces[id]
      // The first Trip showed the photo, and kept the emoji behind it.
      payload["emoji"] = emoji.flatMap { face == nil && $0.count == 1 ? .string($0) : nil }
      records.append(
        NewRecord(type: "tupa.participant", payload: payload, id: record, file: face))
    }
    if let own { add(own.id, own.name, own.emoji) }
    for traveler in travelers ?? [] { add(traveler.id, traveler.name, traveler.emoji) }
    let costs = (expenses ?? []).filter {
      code($0.currency, length: 3) != nil && minor($0.amount, $0.currency) > 0
    }.sorted { $0.date < $1.date }
    for cost in costs { for person in [cost.payer] + cost.participants { add(person, nil) } }

    records += (items ?? []).map { stop($0, people) }
    records += (ideas ?? []).map(idea)
    return records + money(costs, people)
  }

  /// Rates that were looked up can be looked up again. The first Trip kept one for each day, and the
  /// latest one stays.
  private func typedRates(to target: String) -> Payload {
    var result: Payload = [:]
    for (key, rate) in (rates ?? [:]).sorted(by: { $0.key < $1.key })
    where rate.source == "Manual" && rate.rate > 0 {
      let parts = key.split(separator: "-", maxSplits: 2).map(String.init)
      guard parts.count == 3, parts[1] == target, let from = code(parts[0], length: 3) else {
        continue
      }
      result[from] = .double(NSDecimalNumber(decimal: rate.rate).doubleValue)
    }
    return result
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
    itinerary["notes"] = text(stop.notes, max: 8192).map(JSON.string)
    itinerary["carrier"] = text(stop.carrier).map(JSON.string)
    itinerary["provider"] = text(stop.provider).map(JSON.string)
    itinerary["room"] = text(stop.room).map(JSON.string)
    if let price = stop.price, let currency = code(stop.priceCurrency ?? currency, length: 3),
      case let minor = minor(price, currency), minor > 0
    {
      itinerary["price"] = ["minor": .int(minor), "currency": .string(currency)]
    }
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
      [text(stop.location), stop.ideaNotes].compactMap(\.self).joined(separator: "\n"), max: 8192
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
  public func bring(_ library: EarlierLibrary) async throws -> Int {
    try await bring(library) { redraw($0, longest: $1) }
  }

  func bring(
    _ library: EarlierLibrary, redraw: @Sendable (Data, Int) -> EarlierPicture?
  ) async throws -> Int {
    var count = 0
    for trip in missing(from: library) {
      let pictures = await trip.pictures(redraw)
      // It may have come over while the pictures were made.
      guard missing(from: library).contains(where: { $0.id == trip.id }) else { continue }
      let records = trip.records(
        me: library.name, settleIn: library.settleCurrency, pictures: pictures)
      try createZone("Trip", header: records[0], more: Array(records.dropFirst()))
      count += 1
    }
    return count
  }
}
