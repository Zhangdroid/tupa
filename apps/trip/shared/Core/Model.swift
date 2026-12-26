import Foundation
import TupaRecords
import TupaWorld

public enum StopKind: String, CaseIterable, Codable, Sendable {
  case activity, meal, stay, flight, train, transport
  /// Another app may have written a kind that Trip does not know.
  init(known: String?) { self = known.flatMap(Self.init) ?? .activity }
}

public enum SceneChoice: String, CaseIterable, Codable, Sendable {
  case arch, tower, bridge, mountain, coast, city
}

public enum Phase: Hashable, Sendable {
  case now(day: Int, of: Int)
  case upcoming(days: Int)
  case undated
  case past
  var rank: Int {
    switch self {
    case .now: 0
    case .upcoming: 1
    case .undated: 2
    case .past: 3
    }
  }
}

public struct Person: Hashable, Sendable, Identifiable {
  public let id: String
  public let name: String
  /// The face that they or someone else chose for them, and their own picture, which comes first.
  public let emoji: String?
  public let assetId: String?
  /// Their account, once they joined through an invitation.
  public let member: String?
  /// What to show instead of `emoji`, because someone before them has the same face.
  public internal(set) var face: String?
}

extension Person {
  /// Whether they look in the trip as their account does.
  public func wears(_ look: OwnLook) -> Bool {
    look.id == look.face
      ? emoji == look.face && assetId == nil : assetId?.hasPrefix(look.id) ?? false
  }
  /// Whether their account looks different since the trip last took it over, which is `seen`. The
  /// later change counts, so a face given to them in the trip stays until they change that of their
  /// account. When nobody knows what the trip took, only a look that they chose replaces this one.
  public func isBehind(_ look: OwnLook, seen: String?) -> Bool {
    seen != look.id && (look.isChosen || seen != nil) && !wears(look)
  }
}

/// Everyone brings the face of their own account, so two people can come with the same one. The first
/// keeps it and the other gets an animal that nobody has, the same one on every device. The animals
/// are those of `Face` backwards, because those without a face show one of the first.
func apart(_ people: [Person]) -> [Person] {
  let spares = ["🐰", "🐢", "🦉", "🐼", "🐥", "🐨", "🐳", "🦊"]
  var taken: Set<String> = []
  return people.map { person in
    guard let emoji = person.emoji, person.assetId == nil else { return person }
    var person = person
    if taken.contains(emoji) { person.face = spares.first { !taken.contains($0) } }
    taken.insert(person.face ?? emoji)
    return person
  }
}

/// Who reads, and which zones belong to someone else.
public struct Viewer: Hashable, Sendable {
  public var me: String?
  public var joined: [String: JoinedZone]
  public init(me: String? = nil, joined: [String: JoinedZone] = [:]) {
    (self.me, self.joined) = (me, joined)
  }
}

/// What an own picture is like. `color` stands in while it loads.
public struct TripCover: Hashable, Codable, Sendable {
  public var width: Int
  public var height: Int
  public var color: String
  public init(width: Int, height: Int, color: String) {
    (self.width, self.height, self.color) = (width, height, color)
  }
  public init(_ picture: OwnPicture) {
    self.init(width: picture.width, height: picture.height, color: picture.color)
  }
}

/// Somewhere a trip goes. Only the name is certain, because a person may have written it.
public struct TripDestination: Hashable, Codable, Sendable {
  public var name: String
  public var detail: String?
  public var country: String?
  public var timeZone: String?
  public var currency: String?
  public var latitude: Double?
  public var longitude: Double?
  public init(
    name: String, detail: String? = nil, country: String? = nil, timeZone: String? = nil,
    currency: String? = nil, latitude: Double? = nil, longitude: Double? = nil
  ) {
    self.name = name
    self.detail = detail
    self.country = country
    self.timeZone = timeZone
    self.currency = currency
    self.latitude = latitude
    self.longitude = longitude
  }
}

public struct TripDetails: Hashable, Sendable {
  /// The first destination in words, for readers that know only one.
  public var destination: String?
  public var destinations: [TripDestination]?
  public var startDay: Day?
  public var endDay: Day?
  public var timeZone: String?
  public var currency: String?
  public var budgetMinor: Int?
  /// Settle everything in this currency. Without it, each currency is settled on its own.
  public var settleCurrency: String?
  /// Rates that a person typed: how much one unit of a currency is in `settleCurrency`.
  public var rates: [String: Double]?

  public init() {}
  init(_ payload: Payload) {
    destination = payload["destination"]?.string
    destinations = payload["destinations"]?.decoded()
    startDay = payload["startDay"]?.string
    endDay = payload["endDay"]?.string
    timeZone = payload["timeZone"]?.string
    currency = payload["currency"]?.string
    budgetMinor = payload["budgetMinor"]?.int
    settleCurrency = payload["settleCurrency"]?.string
    rates = payload["rates"]?.decoded()
  }
  var payload: [String: JSON?] {
    [
      "destination": destination.map(JSON.string),
      "destinations": destinations.flatMap { try? JSON(encoding: $0) },
      "startDay": startDay.map(JSON.string),
      "endDay": endDay.map(JSON.string), "timeZone": timeZone.map(JSON.string),
      "currency": currency.map(JSON.string), "budgetMinor": budgetMinor.map(JSON.int),
      "settleCurrency": settleCurrency.map(JSON.string),
      "rates": rates.flatMap { try? JSON(encoding: $0) },
    ]
  }
}

/// A trip without what is planned in it.
public struct Trip: Hashable, Sendable, Identifiable {
  public let record: Record
  public var id: String { record.id }
  /// Whether this day is one of the trip.
  public func covers(_ day: Day) -> Bool {
    guard let first = details.startDay else { return false }
    return first <= day && day <= details.endDay ?? first
  }
  public var zoneId: String { record.zoneId }
  public let title: String
  public let details: TripDetails
  public let destinations: [TripDestination]
  /// The particle picture. It stands in when there is no photo, or no connection to load it.
  public let scene: SceneChoice
  public let photo: WorldPhoto?
  /// An own picture instead: `assetId` names the file, `cover` says what it is like.
  public let assetId: String?
  public let cover: TripCover?
  /// The person chose the drawing, so nothing else puts a photo there.
  public let drawn: Bool
  public let timeZone: TimeZone
  public let phase: Phase
  /// The first one made the trip.
  public let people: [Person]
  /// The person who uses the app. Nil right after they joined the trip of someone else.
  public let me: Person?
  /// Who owns the trip, when it is someone else.
  public let owner: String?
  public let readOnly: Bool

  public func name(of person: String) -> String {
    people.first { $0.id == person }?.name ?? "?"
  }
}

public enum StopStatus: String, CaseIterable, Codable, Sendable { case planned, booked, maybe }

/// What a booking costs. It is not an expense until someone adds it as one.
public struct Price: Hashable, Codable, Sendable {
  public var minor: Int
  public var currency: String
  public init(minor: Int, currency: String) { (self.minor, self.currency) = (minor, currency) }
}

/// The booking and everything else about a plan that is not needed at first.
public struct StopDetails: Hashable, Sendable {
  public var address: String?
  public var latitude: Double?
  public var longitude: Double?
  /// Nothing said means planned.
  public var status: StopStatus?
  public var confirmation: String?
  public var link: String?
  /// The number of a flight or train, and the seat on it.
  public var number: String?
  public var seat: String?
  /// The airline or railway, whom it was booked with, and the room of a stay.
  public var carrier: String?
  public var provider: String?
  public var room: String?
  public var price: Price?
  /// Who takes part. Nothing said means everyone.
  public var people: [String]?

  public init() {}
  init(_ payload: Payload) {
    address = payload["address"]?.string
    latitude = payload["latitude"]?.double
    longitude = payload["longitude"]?.double
    status = payload["status"]?.string.flatMap(StopStatus.init)
    confirmation = payload["confirmation"]?.string
    link = payload["link"]?.string
    number = payload["number"]?.string
    seat = payload["seat"]?.string
    carrier = payload["carrier"]?.string
    provider = payload["provider"]?.string
    room = payload["room"]?.string
    price = payload["price"]?.decoded()
    people = payload["people"]?.array?.compactMap(\.string)
  }
  var payload: [String: JSON?] {
    func text(_ value: String?) -> JSON? {
      let value = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      return value.isEmpty ? nil : .string(value)
    }
    return [
      "address": text(address), "latitude": latitude.map(JSON.double),
      "longitude": longitude.map(JSON.double), "status": text(status?.rawValue),
      "confirmation": text(confirmation), "link": text(link), "number": text(number),
      "seat": text(seat), "carrier": text(carrier), "provider": text(provider),
      "room": text(room), "price": price.flatMap { try? JSON(encoding: $0) },
      "people": people.map { .array($0.map(JSON.string)) },
    ]
  }
}

public struct Stop: Hashable, Sendable, Identifiable {
  public let record: Record
  public var id: String { record.id }
  public let title: String
  public let kind: StopKind
  public let start: Date
  public let end: Date?
  public let timeZone: TimeZone
  public let endTimeZone: TimeZone
  /// Someone who typed a flight by hand did not say where its last clock stands.
  public let knowsLength: Bool
  public let place: String?
  public let notes: String?
  public let details: StopDetails
  /// The day is decided and the time is not. `start` then holds noon.
  public let anytime: Bool
  public let day: Day
  public let endDay: Day?

  init?(_ record: Record) {
    guard let start = record.payload["start"]?.string.flatMap(Date.init(instant:)),
      let details = record.payload["itineraryV1"]?.object,
      let zone = details["timeZone"]?.string.flatMap(TimeZone.init(identifier:))
    else { return nil }
    self.record = record
    self.start = start
    title = record.payload["title"]?.string ?? ""
    kind = StopKind(known: details["kind"]?.string)
    end = record.payload["end"]?.string.flatMap(Date.init(instant:))
    timeZone = zone
    endTimeZone = details["endTimeZone"]?.string.flatMap(TimeZone.init(identifier:)) ?? zone
    knowsLength = kind != .flight || details["endTimeZone"] != nil
    place = details["place"]?.string
    notes = details["notes"]?.string
    self.details = StopDetails(details)
    anytime = record.payload["anytime"]?.bool ?? false
    day = start.day(in: zone)
    endDay = end?.day(in: endTimeZone)
  }

  /// An idea as a plan without its time, for what only asks where it is, such as directions.
  public init(_ idea: Idea, at latitude: Double, _ longitude: Double) {
    (record, title, kind, notes) = (idea.record, idea.name, idea.kind, idea.notes)
    (start, end, anytime, endDay) = (Date(timeIntervalSince1970: 0), nil, true, nil)
    (timeZone, endTimeZone, knowsLength) = (.gmt, .gmt, false)
    place = idea.planned?.place
    var details = StopDetails()
    (details.address, details.latitude, details.longitude) = (idea.address, latitude, longitude)
    self.details = details
    day = "1970-01-01"
  }
}

extension Stop {
  /// Both ends of a journey, which the title or the place names: "Kyoto to Nara" or "PVG → HND".
  public var ends: (from: String, to: String?) {
    let between = /\s*[→➔]\s*|\s+to\s+|\s*(?:到|至|开往|飞往)\s*/
    for text in [place, title].compactMap(\.self) {
      let ends = text.split(separator: between, omittingEmptySubsequences: false)
      if ends.count == 2, !ends[0].isEmpty, !ends[1].isEmpty {
        return (String(ends[0]), String(ends[1]))
      }
    }
    // "To Nara" from a station says as much.
    if let place, let to = title.prefixMatch(of: /(?i:to\s+)|去|到|往/)?.range.upperBound,
      to < title.endIndex
    {
      return (place, String(title[to...]))
    }
    return (title, nil)
  }
}

/// Somewhere to go or something to do without a day yet.
public struct Idea: Hashable, Sendable, Identifiable {
  public let record: Record
  public var id: String { record.id }
  public let name: String
  public let kind: StopKind
  public let notes: String?
  /// Where it is, when an assistant knew.
  public var latitude: Double? = nil
  public var longitude: Double? = nil
  public var address: String? = nil
  /// What a plan has and the fields above don't, such as a booking. It waits for a day.
  public var planned: Planned? = nil
}

/// Everything that an idea knows for the day it becomes a plan.
public struct Planned: Hashable, Sendable {
  public var place: String?
  public var notes: String?
  public var time: String?
  public var endTime: String?
  public var details = StopDetails()
  var timeZone: String?
  var endTimeZone: String?

  init() {}
  /// `notes` is what the idea says now. An app that doesn't know these fields may have changed it, and
  /// then its words count.
  init?(_ payload: Payload?, notes said: String?) {
    guard let payload else { return nil }
    (place, notes) = (payload["place"]?.string, payload["notes"]?.string)
    if Self.words(place, notes) != said { (place, notes) = (nil, said) }
    (time, endTime) = (payload["time"]?.string, payload["endTime"]?.string)
    (timeZone, endTimeZone) = (payload["timeZone"]?.string, payload["endTimeZone"]?.string)
    details = StopDetails(payload)
  }
  init(_ stop: Stop) {
    (place, notes, details) = (stop.place, stop.notes, stop.details)
    time = stop.anytime ? nil : stop.start.clock(in: stop.timeZone)
    endTime = stop.end?.clock(in: stop.endTimeZone)
    (timeZone, endTimeZone) = (stop.timeZone.identifier, stop.endTimeZone.identifier)
  }

  /// The place and the notes in the one field that every app shows for an idea.
  static func words(_ place: String?, _ notes: String?) -> String? {
    let words = [place, notes].map {
      ($0 ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }.filter { !$0.isEmpty }.joined(separator: "\n")
    return words.isEmpty ? nil : words
  }

  /// Nothing where the fields of the idea itself say everything.
  var payload: JSON? {
    var kept = details.payload.compactMapValues(\.self)
    let plain = Set(["address", "latitude", "longitude"])
    (kept["time"], kept["endTime"]) = (time.map(JSON.string), endTime.map(JSON.string))
    if kept.keys.allSatisfy(plain.contains) { return nil }
    let place = Self.words(place, nil)
    let notes = Self.words(nil, notes)
    (kept["place"], kept["notes"]) = (place.map(JSON.string), notes.map(JSON.string))
    kept["timeZone"] = timeZone.map(JSON.string)
    kept["endTimeZone"] = endTimeZone.map(JSON.string)
    return .object(kept)
  }
}

public struct TripTask: Hashable, Sendable, Identifiable {
  public let id: String
  public let title: String
  public let done: Bool
}

public struct Expense: Hashable, Sendable, Identifiable {
  public let id: String
  public let purchase: Purchase
  /// A payment for it was recorded. The server then refuses any change to it.
  public let locked: Bool
}

extension TripPlan {
  /// The expense for the price of a plan, so that nobody adds it twice.
  public func expense(of stop: Stop) -> Expense? {
    func name(_ title: String?) -> String {
      (title ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }
    guard let price = stop.details.price else { return nil }
    return expenses.first {
      $0.purchase.totalMinor == price.minor && $0.purchase.currency == price.currency
        && name($0.purchase.title) == name(stop.title)
    }
  }
}

/// Everything in one trip.
@dynamicMemberLookup public struct TripPlan: Hashable, Sendable {
  public struct Date: Hashable, Sendable, Identifiable {
    public let day: Day
    public let stops: [Stop]
    public var id: Day { day }
  }
  public let trip: Trip
  /// Every day of the trip, plus any day outside its dates that has something on it.
  public let days: [Date]
  public let ideas: [Idea]
  public let papers: [Paper]
  public let tasks: [TripTask]
  /// The latest day first.
  public let expenses: [Expense]
  /// Payments that were not taken back.
  public let payments: [Payment]
  public var repayments: [Repayment] { payments.map(\.repayment) }
  public let next: Stop?

  public subscript<Value>(dynamicMember key: KeyPath<Trip, Value>) -> Value { trip[keyPath: key] }

  /// How long people usually stay in a hotel that they add on this day: until the next one, or until
  /// they go home. Whoever travels through several places stays one night until they say more.
  public func usualNights(from day: Day) -> Int {
    guard let last = trip.details.endDay, trip.destinations.count < 2, nights(on: day).isEmpty
    else { return 1 }
    let stays = days.flatMap(\.stops).filter { $0.kind == .stay }.map(\.day)
    if stays.contains(day) { return 1 }
    return max(1, day.days(until: (stays.filter { $0 > day } + [last]).min()!))
  }

  /// Nights of the trip without a hotel and not on the way. Only a gap beside other hotels is one:
  /// whoever wrote down none may sleep at home or with friends.
  public var openNights: [Day] {
    let stops = days.flatMap(\.stops)
    guard let start = trip.details.startDay, let end = trip.details.endDay,
      stops.contains(where: { $0.kind == .stay })
    else { return [] }
    let nights = stops.filter { [.stay, .flight, .train, .transport].contains($0.kind) }
    return (0..<max(0, start.days(until: end))).map { start.adding($0) }.filter { night in
      !nights.contains { $0.day <= night && ($0.endDay ?? $0.day) > night }
    }
  }

  /// Another place to stay for some of the same nights. Someone who only compares hotels has none.
  public func otherStay(from day: Day, nights: Int, own: String?) -> Stop? {
    let until = day.adding(nights)
    return days.flatMap(\.stops).first {
      $0.id != own && $0.kind == .stay && $0.details.status != .maybe && $0.day < until
        && ($0.endDay ?? $0.day) > day
    }
  }

  /// Where the night of this day is spent, unless its own plans say so.
  public func nights(on day: Day) -> [Stop] {
    days.flatMap(\.stops).filter { $0.kind == .stay && $0.day < day && ($0.endDay ?? "") > day }
  }

  /// The day to show when a trip opens: today during the trip, otherwise its first day.
  public func openingDay(_ now: Foundation.Date = .now) -> Day? {
    let today = now.day(in: trip.timeZone)
    return days.contains { $0.day == today } ? today : days.first?.day
  }
  public var owed: [Transfer] {
    transfers(expenses.map { ($0.id, $0.purchase) }, repayments)
  }
  /// What one person's part of the expenses comes to, in one currency. Nil while a rate is missing,
  /// or while the trip does not settle in it and something was paid in another one.
  public func share(of person: String, in currency: String, _ found: RateOf) -> Int? {
    let converts = trip.details.settleCurrency == currency
    var total = 0
    for purchase in expenses.map(\.purchase) {
      let minor = purchase.shares.first { $0.participant == person }?.minor ?? 0
      if minor == 0 { continue }
      let known =
        converts
        ? trip.details.rates?[purchase.currency] ?? found(purchase.currency, purchase.day) : nil
      guard let rate = purchase.currency == currency ? 1 : known else { return nil }
      total += convert(minor, purchase.currency, to: currency, rate: rate)
    }
    return total
  }
  /// The currencies that need a rate for `currency`, and the days they were paid on.
  public func rateNeeds(for currency: String) -> [WorldRateNeed] {
    Dictionary(grouping: expenses.map(\.purchase), by: \.currency)
      .filter { $0.key != currency }
      .map { from, bills in
        let days = bills.map(\.day).sorted()
        return WorldRateNeed(from: from, to: currency, start: days.first!, end: days.last!)
      }
      .sorted { $0.from < $1.from }
  }

  /// What was spent and who owes whom: in one currency when the trip settles in one and every rate
  /// is known, otherwise in each currency. A rate that a person typed counts for every day.
  public func settlement(_ found: RateOf) -> Settlement {
    let target = trip.details.settleCurrency
    func rateOf(_ currency: String, _ day: Day) -> Double? {
      trip.details.rates?[currency] ?? found(currency, day)
    }
    let bills = expenses.map { (id: $0.id, purchase: $0.purchase) }
    if let target, !bills.isEmpty, let spent = total(bills.map(\.purchase), in: target, rateOf),
      let owed = transfers(owed, of: bills, in: target, rateOf)
    {
      return Settlement(
        spent: [(target, spent)], owed: owed, unknown: [],
        converted: bills.contains { $0.purchase.currency != target })
    }
    return Settlement(
      spent: spent, owed: owed,
      unknown: target.map {
        rateNeeds(for: $0).filter { rateOf($0.from, $0.end) == nil }.map(\.from)
      } ?? [], converted: false)
  }

  /// What was spent in each currency, the currency of the trip first.
  public var spent: [(currency: String, minor: Int)] {
    let totals = Dictionary(grouping: expenses, by: \.purchase.currency)
      .mapValues { $0.reduce(0) { $0 + $1.purchase.totalMinor } }
    let own = trip.details.currency
    return totals.sorted { ($0.key == own ? 0 : 1, $0.key) < ($1.key == own ? 0 : 1, $1.key) }
      .map { ($0.key, $0.value) }
  }
}

/// The money of a trip as people settle it.
public struct Settlement {
  /// The most important one first. One entry when everything was converted.
  public let spent: [(currency: String, minor: Int)]
  public let owed: [Transfer]
  /// Currencies without a rate. While there are any, amounts stay in their own currency.
  public let unknown: [String]
  public let converted: Bool
}

private func byCreation(_ a: Record, _ b: Record) -> Bool {
  (a.createdAt, a.id) < (b.createdAt, b.id)
}

extension Trip {
  init(_ record: Record, zone: [Record], now: Date, viewer: Viewer) {
    self.record = record
    title = record.payload["title"]?.string ?? ""
    details = TripDetails(record.payload["tripV1"]?.object ?? [:])
    destinations = Self.destinations(details)
    photo = record.payload["photo"]?.decoded()
    assetId = record.payload["assetId"]?.string
    cover = record.payload["cover"]?.decoded()
    drawn = record.payload["drawn"]?.bool ?? false
    scene = record.payload["scene"]?.string.flatMap(SceneChoice.init) ?? .arch
    timeZone = details.timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
    phase = Self.phase(details, today: now.day(in: timeZone))
    people = apart(
      zone.filter { $0.type == "tupa.participant" }.sorted(by: byCreation)
        .map {
          Person(
            id: $0.id, name: $0.payload["name"]?.string ?? "",
            emoji: $0.payload["emoji"]?.string, assetId: $0.payload["assetId"]?.string,
            member: $0.payload["member"]?.string)
        })
    let access = viewer.joined[record.zoneId]
    let known = people
    me =
      viewer.me.flatMap { id in known.first { $0.member == id } }
      ?? (access == nil ? known.first : nil)
    owner = access?.owner.name
    readOnly = access?.role == .view
  }

  /// Older trips have one destination in words.
  private static func destinations(_ details: TripDetails) -> [TripDestination] {
    if let known = details.destinations, !known.isEmpty { return known }
    guard let words = details.destination, !words.isEmpty else { return [] }
    let parts = words.split { ",，".contains($0) }.map { $0.trimmingCharacters(in: .whitespaces) }
    return [
      TripDestination(
        name: parts.first ?? words,
        detail: parts.count > 1 ? parts.dropFirst().joined(separator: ", ") : nil,
        timeZone: details.timeZone ?? PlaceGuess(words)?.timeZone)
    ]
  }

  private static func phase(_ details: TripDetails, today: Day) -> Phase {
    guard let start = details.startDay else { return .undated }
    let last = details.endDay ?? start
    if today < start { return .upcoming(days: today.days(until: start)) }
    if today > last { return .past }
    return .now(day: start.days(until: today) + 1, of: start.days(until: last) + 1)
  }

  /// Current trip first, then the nearest one ahead, then those without dates, then the most recent.
  public static func all(in records: [Record], now: Date = .now, viewer: Viewer = .init()) -> [Trip]
  {
    let zones = Dictionary(grouping: records, by: \.zoneId)
    return records.filter { $0.type == "tupa.trip" }
      .map { Trip($0, zone: zones[$0.zoneId]!, now: now, viewer: viewer) }
      .sorted { a, b in
        if a.phase.rank != b.phase.rank { return a.phase.rank < b.phase.rank }
        let (x, y) = (a.details.startDay ?? "", b.details.startDay ?? "")
        if x != y { return a.phase == .past ? x > y : x < y }
        return byCreation(a.record, b.record)
      }
  }
}

extension TripPlan {
  public init?(
    _ id: String, in records: [Record], now: Foundation.Date = .now, viewer: Viewer = .init()
  ) {
    guard let header = records.first(where: { $0.id == id && $0.type == "tupa.trip" }) else {
      return nil
    }
    let zone = records.filter { $0.zoneId == header.zoneId }
    let types = Dictionary(grouping: zone, by: \.type).mapValues { $0.sorted(by: byCreation) }
    func of(_ type: String) -> [Record] { types[type] ?? [] }
    trip = Trip(header, zone: zone, now: now, viewer: viewer)

    let stops = (of("tupa.event") + of("tupa.booking")).compactMap(Stop.init).enumerated()
      .sorted { ($0.element.start, $0.offset) < ($1.element.start, $1.offset) }.map(\.element)
    var dates = Set(stops.map(\.day))
    if let first = trip.details.startDay {
      dates.formUnion(first.through(trip.details.endDay ?? first))
    }
    days = dates.sorted().map { day in
      let own = stops.filter { $0.day == day }
      return Date(day: day, stops: own.filter { !$0.anytime } + own.filter(\.anytime))
    }
    // Someone is on a flight until it lands, but does not wait for a hotel to end.
    next = stops.first {
      !$0.anytime && ($0.kind == .stay ? $0.start : $0.end ?? $0.start) >= now
    }

    ideas = of("tupa.place").map {
      Idea(
        record: $0, name: $0.payload["name"]?.string ?? "",
        kind: StopKind(known: $0.payload["kind"]?.string), notes: $0.payload["notes"]?.string,
        latitude: $0.payload["location"]?["lat"]?.double,
        longitude: $0.payload["location"]?["lng"]?.double,
        address: $0.payload["address"]?.string,
        planned: Planned($0.payload["planV1"]?.object, notes: $0.payload["notes"]?.string))
    }
    papers = of("tupa.file").compactMap(Paper.init)
    tasks = of("tupa.task").map {
      TripTask(
        id: $0.id, title: $0.payload["title"]?.string ?? "",
        done: $0.payload["done"]?.bool ?? false)
    }

    let reversed = Set(
      of("tupa.repaymentReversal").compactMap { $0.payload["reversal"]?["repaymentId"]?.string })
    let payments = of("tupa.repayment").compactMap { record in
      record.payload["repayment"]?.decoded(as: Repayment.self).map {
        Payment(id: record.id, repayment: $0)
      }
    }
    self.payments = payments.filter { !reversed.contains($0.id) }
    let settled = Set(payments.map(\.repayment.purchaseId))
    expenses = of("tupa.purchase").compactMap { record in
      record.payload["purchase"]?.decoded(as: Purchase.self).map {
        Expense(id: record.id, purchase: $0, locked: settled.contains(record.id))
      }
    }.enumerated().sorted {
      $0.element.purchase.day == $1.element.purchase.day
        ? $0.offset < $1.offset : $0.element.purchase.day > $1.element.purchase.day
    }.map(\.element)
  }
}

/// "Mia, Theo and Ana" are three people.
public func namesIn(_ text: String) -> [String] {
  Pattern("[,，、;；&＆]|\\s(?:and|und|et|y|和|と)\\s").replace(in: text) { _ in "\n" }
    .split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
}
/// "Passport, charger, umbrella" are three things for the list. A single comma can be a sentence.
public func itemsIn(_ text: String) -> [String] {
  func split(_ by: String) -> [String] {
    Pattern(by).replace(in: text) { _ in "\n" }
      .split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
  }
  let parts = split("[、；;\\n]|[,，](?!\\d)")
  return parts.count > 2 ? parts : split("[、；;\\n]")
}
