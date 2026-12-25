import Foundation
import TupaRecords
import TupaTime

#if canImport(Compression)
  import Compression
#endif

/// What stands in a link that an assistant made, such as `https://tupa.one/i#3.<data>`. The data is
/// JSON, compressed with raw DEFLATE and written as base64url. It stands behind the `#`, so no server
/// ever sees it. `apps/trip/src/core/link.ts` reads the same links on the web.
///
/// A link is from outside, so every field is read on its own. A fact that makes no sense is left out,
/// and the rest still arrives.
public enum LinkContent: Sendable {
  public struct TripLink: Sendable {
    public var title: String
    public var destination: String?
    public var start: Day?
    public var end: Day?
    public var timeZone: TimeZone
    public var currency: String?
    public var people: [String]
    public var stops: [StopInput]
  }
  /// Which trip it is for, as far as the assistant knew.
  public struct Hint: Sendable {
    public var title: String?
    public var start: Day?
    public var end: Day?
  }
  public struct Cost: Sendable {
    public var title: String
    public var minor: Int
    public var currency: String
    public var day: Day?
    public var payer: String?
    /// Nobody named means everyone. `weight` is a part of the whole.
    public var shares: [(name: String, weight: Int)]
  }
  case trip(TripLink)
  case stops([StopInput], Hint)
  case costs([Cost], Hint)
}

public enum LinkProblem: String, Error { case damaged, large, newer }

extension LinkContent {
  private static let version = 3
  private static let longest = 200_000
  private static let most = 1_000_000

  /// Whether an address is one of these links. The website, a person's own server and the app's own
  /// scheme all end in the same data.
  public static func isLink(_ text: String) -> Bool {
    text.trimmingCharacters(in: .whitespacesAndNewlines)
      .firstMatch(of: /(?:^|#)\d{1,6}\.[\w\-]{8,}=*$/) != nil
  }

  public init(_ link: String) throws(LinkProblem) {
    let text = link.trimmingCharacters(in: .whitespacesAndNewlines)
    let fragment = text.split(separator: "#", maxSplits: 1).last.map(String.init) ?? ""
    guard fragment.count <= Self.longest else { throw .large }
    guard let match = fragment.wholeMatch(of: /(\d{1,6})\.([\w\-]+)=*/), let version = Int(match.1),
      version > 0
    else { throw .damaged }
    guard version <= Self.version else { throw .newer }
    var data = String(match.2).replacing("-", with: "+").replacing("_", with: "/")
    data += String(repeating: "=", count: (4 - data.count % 4) % 4)
    guard let packed = Data(base64Encoded: data) else { throw .damaged }
    try self.init(json: Self.inflate(packed))
  }

  init(json: Data) throws(LinkProblem) {
    guard let all = try? JSONDecoder().decode(JSON.self, from: json) else { throw .damaged }
    let trip = all["trip"]
    let (start, end) = (day(trip?["start"]), day(trip?["end"]))
    let hint = Hint(title: text(trip?["title"]), start: start, end: end)
    switch all["type"]?.string {
    case "trip":
      guard let title = text(trip?["title"]) else { throw .damaged }
      let destination = text(trip?["destination"])
      let place = PlaceGuess(destination ?? title)
      let zone =
        zone(trip?["tz"]) ?? place.flatMap { TimeZone(identifier: $0.timeZone) } ?? .current
      let planned = list(trip?["days"]).flatMap { on in
        list(on["items"]).compactMap { stop($0, on: day(on["date"]), zone) }
      }
      let ideas = list(trip?["ideas"]).compactMap { stop($0, on: nil, zone, idea: true) }
      self = .trip(
        TripLink(
          title: title, destination: destination, start: start,
          end: start.map { max($0, end ?? $0) }, timeZone: zone,
          currency: currency(trip?["currency"]) ?? place?.currency,
          people: list(trip?["travelers"]).compactMap { text($0["name"], 80) },
          stops: planned + ideas))
    case "expenses":
      let costs = list(all["expenses"]).compactMap(cost)
      if costs.isEmpty { throw .damaged }
      self = .costs(costs, hint)
    // The first version called them bookings.
    case "add", "bookings":
      let stops = list(all["items"] ?? all["bookings"]).compactMap { stop($0, on: nil, nil) }
      if stops.isEmpty { throw .damaged }
      self = .stops(stops, hint)
    default: throw .damaged
    }
  }

  /// Stops as soon as a small link grows into something huge.
  private static func inflate(_ data: Data) throws(LinkProblem) -> Data {
    #if canImport(Compression)
      if data.isEmpty { throw .damaged }
      // One spare byte tells data that fills the room from data that overflows it.
      let room = most + 1
      var output = Data(count: room)
      let size = output.withUnsafeMutableBytes { out in
        data.withUnsafeBytes { input in
          compression_decode_buffer(
            out.bindMemory(to: UInt8.self).baseAddress!, room,
            input.bindMemory(to: UInt8.self).baseAddress!, data.count, nil, COMPRESSION_ZLIB)
        }
      }
      if size == 0 { throw .damaged }
      if size > most { throw .large }
      return output.prefix(size)
    #else
      throw .damaged
    #endif
  }
}

// MARK: Writing

extension TripPlan {
  /// A link that gives someone else their own copy of this trip: its plans, ideas and notes. Costs,
  /// the people, seats and booking codes stay out. The whole copy stands in the link. Nil when there
  /// is too much for one.
  public var copyLink: URL? {
    #if canImport(Compression)
      guard let json = try? JSONEncoder().encode(copy) else { return nil }
      // Data that does not get smaller needs a little more room.
      var packed = Data(count: json.count + 1024)
      let room = packed.count
      let size = packed.withUnsafeMutableBytes { out in
        json.withUnsafeBytes { input in
          compression_encode_buffer(
            out.bindMemory(to: UInt8.self).baseAddress!, room,
            input.bindMemory(to: UInt8.self).baseAddress!, json.count, nil, COMPRESSION_ZLIB)
        }
      }
      let data = packed.prefix(size).base64EncodedString().replacing("+", with: "-")
        .replacing("/", with: "_").replacing("=", with: "")
      guard size > 0, data.count < 199_990 else { return nil }
      return URL(string: "https://tupa.one/i#3." + data)
    #else
      return nil
    #endif
  }

  var copy: JSON {
    var trip: Payload = [
      "title": .string(cut(self.title, 200) ?? "Trip"), "tz": .string(self.timeZone.identifier),
      "days": .array(
        days.filter { !$0.stops.isEmpty }.map { item in
          ["date": .string(item.day), "items": .array(item.stops.map(copied))]
        }),
      "ideas": .array(
        ideas.map { idea in
          var item = words(idea.kind)
          item["title"] = .string(cut(idea.name, 200) ?? "–")
          item["notes"] = cut(idea.notes, 2000).map(JSON.string)
          return .object(item)
        }),
    ]
    trip["destination"] = cut(self.details.destination, 200).map(JSON.string)
    trip["currency"] = self.details.currency.map(JSON.string)
    if let start = self.details.startDay {
      trip["start"] = .string(start)
      trip["end"] = .string(self.details.endDay ?? start)
    }
    return ["type": "trip", "trip": .object(trip)]
  }
}

private func words(_ kind: StopKind) -> Payload {
  switch kind {
  case .flight: ["kind": "flight"]
  case .stay: ["kind": "lodging"]
  case .meal: ["kind": "restaurant"]
  case .activity: ["kind": "activity"]
  case .train: ["kind": "transport", "mode": "train"]
  case .transport: ["kind": "transport", "mode": "other"]
  }
}
/// The first Trip refuses longer texts.
private func cut(_ value: String?, _ longest: Int) -> String? {
  text(value.map(JSON.string), longest)
}

private func copied(_ stop: Stop) -> JSON {
  func at(_ date: Date, _ zone: TimeZone) -> JSON {
    .string(date.day(in: zone) + "T" + date.clock(in: zone))
  }
  var item = words(stop.kind)
  item["title"] = .string(cut(stop.title, 200) ?? "–")
  item["start"] = stop.anytime ? .string(stop.day) : at(stop.start, stop.timeZone)
  item["end"] = stop.end.map { at($0, stop.endTimeZone) }
  item["startTz"] = .string(stop.timeZone.identifier)
  if stop.endTimeZone != stop.timeZone { item["endTz"] = .string(stop.endTimeZone.identifier) }
  if stop.details.status == .maybe { item["status"] = "maybe" }
  item["url"] = stop.details.link.map(JSON.string)
  item["notes"] = cut(stop.notes, 2000).map(JSON.string)
  var place: Payload = [:]
  place["name"] = cut(stop.place, 200).map(JSON.string)
  place["address"] = cut(stop.details.address, 300).map(JSON.string)
  guard [.flight, .train, .transport].contains(stop.kind) else {
    if place.isEmpty { return .object(item) }
    if let latitude = stop.details.latitude, let longitude = stop.details.longitude {
      (place["lat"], place["lng"]) = (.double(latitude), .double(longitude))
    }
    item["place"] = .object(place)
    return .object(item)
  }
  let way = (stop.place ?? "").split(separator: " → ").map(String.init)
  if way.count == 2 {
    item["from"] = cut(way[0], 200).map { ["name": .string($0)] }
    item["to"] = cut(way[1], 200).map { ["name": .string($0)] }
  } else if !place.isEmpty {
    item["from"] = .object(place)
  }
  item["number"] = cut(stop.details.number, 20).map(JSON.string)
  item["carrier"] = cut(stop.details.carrier, 100).map(JSON.string)
  return .object(item)
}

// MARK: Fields

private func list(_ value: JSON?) -> [JSON] { value?.array?.filter { $0.object != nil } ?? [] }
private func text(_ value: JSON?, _ longest: Int = 300) -> String? {
  let text = value?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
  return text.isEmpty ? nil : String(text.prefix(longest))
}
private func day(_ value: JSON?) -> Day? {
  guard let found = text(value).map({ String($0.prefix(10)) }),
    found.wholeMatch(of: /\d{4}-\d{2}-\d{2}/) != nil,
    // A day that does not exist, such as February 30, moves on when it is counted.
    found.adding(0) == found
  else { return nil }
  return found
}
private func clock(_ value: JSON?) -> String? {
  text(value)?.firstMatch(of: /(?:^|T)((?:[01]\d|2[0-3]):[0-5]\d)$/).map { String($0.1) }
}
private func zone(_ value: JSON?) -> TimeZone? {
  text(value).flatMap(TimeZone.init(identifier:))
}
private func currency(_ value: JSON?) -> String? {
  guard let code = text(value)?.uppercased(),
    Locale.commonISOCurrencyCodes.contains(code)
  else { return nil }
  return code
}
private func price(_ value: JSON?) -> Price? {
  guard let amount = value?["amount"]?.double, amount >= 0, amount < 1e12,
    let code = currency(value?["currency"])
  else { return nil }
  let minor = (amount * pow(10, Double(fractionDigits(code)))).rounded()
  return Price(minor: Int(minor), currency: code)
}

private func kind(_ item: JSON) -> StopKind {
  switch item["kind"]?.string {
  case "flight": return .flight
  case "lodging": return .stay
  case "restaurant": return .meal
  case "transport":
    let words = [text(item["title"]), text(item["carrier"])].compactMap(\.self)
      .joined(separator: " ").lowercased()
    if item["mode"]?.string == "train" { return .train }
    let rail = /\b(train|rail|shinkansen|tgv|eurostar)\b|新干线|高铁|火车|列车/
    return words.firstMatch(of: rail) == nil ? .transport : .train
  default: return .activity
  }
}

/// When a part of the day begins, for a plan that names no time.
private let parts = [
  "morning": "09:00", "afternoon": "14:00", "evening": "19:00", "night": "21:00",
]

private func stop(_ item: JSON, on: Day?, _ tripZone: TimeZone?, idea: Bool = false) -> StopInput? {
  guard let title = text(item["title"]) else { return nil }
  let kind = kind(item)
  let day = idea ? nil : day(item["start"]) ?? on
  var time = clock(item["start"]) ?? item["timeOfDay"]?.string.flatMap { parts[$0] }
  let (startZone, endZone) = (zone(item["startTz"]) ?? tripZone, zone(item["endTz"]))
  var (endTime, endDay) = (clock(item["end"]), TripCore.day(item["end"]))
  if let day, let time, endTime == nil, endDay == nil,
    let minutes = item["durationMinutes"]?.double, minutes > 0, minutes < 1e6
  {
    let here = startZone ?? .gmt
    if let end = Date(day: day, clock: time, in: here)?.addingTimeInterval(minutes * 60) {
      (endTime, endDay) = (end.clock(in: here), end.day(in: here))
    }
  }
  if let day, let last = endDay, last < day { endDay = nil }
  // A stay that names no hours is still a stay from day to day.
  if kind == .stay, let day, let endDay, endDay > day {
    time = time ?? "15:00"
    endTime = endTime ?? "11:00"
  }
  func label(_ place: JSON?) -> String? {
    text(place?["code"]) ?? text(place?["name"]) ?? text(place?["address"])
  }
  let way = [label(item["from"]), label(item["to"])].compactMap(\.self).joined(separator: " → ")
  let place = item["place"]
  var details = StopDetails()
  details.address = text(place?["address"])
  if let latitude = place?["lat"]?.double, let longitude = place?["lng"]?.double,
    abs(latitude) <= 90, abs(longitude) <= 180
  {
    (details.latitude, details.longitude) = (latitude, longitude)
  }
  details.confirmation = text(item["confirmation"])
  switch text(item["status"]) {
  case "booked": details.status = .booked
  case "maybe": details.status = .maybe
  case nil: details.status = details.confirmation == nil ? nil : .booked
  default: break
  }
  if let link = text(item["url"], 2048), let address = URL(string: link),
    ["http", "https"].contains(address.scheme), address.host() != nil
  {
    details.link = link
  }
  details.number = text(item["number"])
  details.seat = text(item["seat"])
  details.carrier = text(item["carrier"])
  details.provider = text(item["provider"])
  details.room = text(item["room"])
  details.price = price(item["price"])
  var input = StopInput(
    title: title, kind: kind, day: day, time: time, endTime: endTime, endDay: endDay,
    place: way.isEmpty ? text(place?["name"]) ?? text(place?["address"]) : way,
    notes: text(item["notes"], 8000), details: details)
  input.timeZone = startZone
  if let endZone, endZone != startZone { input.endTimeZone = endZone }
  return input
}

private func cost(_ item: JSON) -> LinkContent.Cost? {
  guard let price = price(item), price.minor > 0,
    let title = text(item["title"]) ?? text(item["merchant"])
  else { return nil }
  let split = list(item["split"]).filter { text($0["name"], 80) != nil }
  let exact = split.allSatisfy { $0["amount"]?.double != nil }
  return LinkContent.Cost(
    title: title, minor: price.minor, currency: price.currency, day: day(item["date"]),
    payer: text(item["paidBy"], 80),
    shares: split.map {
      let part = (exact ? $0["amount"] : $0["share"])?.double ?? 1
      // Whole numbers, as the shares are worked out without fractions.
      return (text($0["name"], 80)!, Int((min(max(part, 0), 1e9) * 1000).rounded()))
    })
}

/// Largest remainder first, so that the shares add up to the whole.
func weightedShares(_ total: Int, _ weights: [(participant: String, weight: Int)]) -> [Share] {
  let sum = weights.reduce(0) { $0 + $1.weight }
  guard sum > 0 else { return [] }
  let exact = weights.map { Double(total) * Double($0.weight) / Double(sum) }
  var minor = exact.map { Int($0) }
  let order = weights.indices.sorted {
    let (a, b) = (exact[$0] - Double(minor[$0]), exact[$1] - Double(minor[$1]))
    return a == b ? weights[$0].participant < weights[$1].participant : a > b
  }
  for index in order.prefix(max(0, total - minor.reduce(0, +))) { minor[index] += 1 }
  return weights.indices.filter { minor[$0] > 0 }
    .map { Share(participant: weights[$0].participant, minor: minor[$0]) }
}

// MARK: Saving

extension LinkContent.Hint {
  /// The trip that an addition most likely belongs to: the one that the link names, else one on the
  /// same dates, else the first, which is the one under way or the next.
  public func pick(_ trips: [Trip]) -> Trip? {
    if let title,
      let named = trips.first(where: {
        $0.title.localizedCaseInsensitiveCompare(title) == .orderedSame
      })
    {
      return named
    }
    if let start,
      let dated = trips.first(where: {
        guard let first = $0.details.startDay else { return false }
        return first <= end ?? start && $0.details.endDay ?? first >= start
      })
    {
      return dated
    }
    return trips.first
  }
}

extension RecordStore {
  /// Makes the trip of a link. `me` is what the list calls the person who uses the app, and `known`
  /// is the name that an assistant may know them by.
  public func bring(_ link: LinkContent.TripLink, me: String, known: String?) throws -> (
    zoneId: String, id: String
  ) {
    var details = TripDetails()
    details.destination = link.destination
    (details.startDay, details.endDay) = (link.start, link.end)
    (details.timeZone, details.currency) = (link.timeZone.identifier, link.currency)
    let scene = PlaceGuess(link.destination ?? link.title)?.scene ?? .arch
    let others = link.people.filter {
      $0 != me && $0.localizedCaseInsensitiveCompare(known ?? "") != .orderedSame
    }
    let made = try createTrip(
      TripInput(title: link.title, details: details, scene: scene, photo: nil),
      people: [me] + others)
    try write(made.zoneId, link.stops.map { try creation($0, link.timeZone) })
    return made
  }

  /// Fills a new trip with what another one had: its plans on the same days of the new trip, its
  /// ideas and its list. Without dates, or after the last day, a plan waits as an idea.
  public func fill(_ zoneId: String, from plan: TripPlan, on next: TripDetails) throws {
    guard case .trip(let copy) = try LinkContent(json: JSONEncoder().encode(plan.copy)) else {
      return
    }
    let before = plan.details.startDay
    let last = plan.details.endDay ?? before
    let end = next.endDay ?? next.startDay
    let shift = before.flatMap { from in next.startDay.map { from.days(until: $0) } }
    let plans = copy.stops.map { stop in
      var stop = stop
      let wasIn = stop.day.flatMap { day in last.map { day <= $0 } } ?? false
      let leaves = shift.flatMap { by in stop.endDay?.adding(by) }
      stop.day = shift.flatMap { by in stop.day?.adding(by) }
      if wasIn, let day = stop.day, let end, day > end { stop.day = nil }
      stop.endDay = leaves
      // Nobody stays longer than the trip.
      if wasIn, let leaves, let end { stop.endDay = min(leaves, end) }
      // The next flight has a number of its own.
      stop.details?.number = nil
      return stop
    }
    let tasks = plan.tasks.map {
      Write.create(type: "tupa.task", ["title": .string($0.title)])
    }
    let writes = try plans.map { try creation($0, plan.timeZone) } + tasks
    if !writes.isEmpty { try write(zoneId, writes) }
  }

  /// Adds plans and ideas that the trip does not have yet. Returns how many.
  public func add(_ stops: [StopInput], to plan: TripPlan) throws -> Int {
    func key(_ day: Day?, _ title: String) -> String { (day ?? "") + " " + title.lowercased() }
    let known = Set(
      plan.days.flatMap { item in item.stops.map { key(item.day, $0.title) } }
        + plan.ideas.map { key(nil, $0.name) })
    let fresh = stops.filter { !known.contains(key($0.day, $0.title)) }
    if fresh.isEmpty { return 0 }
    try write(plan.zoneId, fresh.map { try creation($0, plan.timeZone) })
    return fresh.count
  }

  /// Adds expenses that the trip does not have yet. A name that nobody has joins the trip.
  public func add(_ costs: [LinkContent.Cost], to plan: TripPlan, known own: String?) throws -> Int
  {
    func key(_ title: String?, _ minor: Int, _ currency: String, _ day: Day) -> String {
      [title ?? "", String(minor), currency, day].joined(separator: " ")
    }
    let today = Date.now.day(in: plan.timeZone)
    let known = Set(
      plan.expenses.map {
        key($0.purchase.title, $0.purchase.totalMinor, $0.purchase.currency, $0.purchase.day)
      })
    let fresh = costs.filter {
      !known.contains(key($0.title, $0.minor, $0.currency, $0.day ?? today))
    }
    if fresh.isEmpty { return 0 }
    let me = plan.me ?? plan.people.first
    var people = Dictionary(plan.people.map { ($0.name.lowercased(), $0.id) }) { first, _ in first }
    if let own, let me { people[own.lowercased()] = me.id }
    var writes: [Write] = []
    func id(_ name: String) -> String {
      if let id = people[name.lowercased()] { return id }
      let id = uuid7()
      writes.append(.create(type: "tupa.participant", ["name": .string(name)], id: id))
      people[name.lowercased()] = id
      return id
    }
    for cost in fresh {
      if let payer = cost.payer { _ = id(payer) }
      for share in cost.shares { _ = id(share.name) }
    }
    let everyone = Set(people.values).sorted()
    for cost in fresh {
      let weights = Dictionary(cost.shares.map { (id($0.name), $0.weight) }, uniquingKeysWith: +)
      let shares = weightedShares(cost.minor, weights.map { ($0.key, $0.value) })
      guard let payer = cost.payer.map(id) ?? me?.id ?? everyone.first else { continue }
      let purchase = Purchase(
        day: cost.day ?? today, title: cost.title, currency: cost.currency, totalMinor: cost.minor,
        payer: payer, payers: nil,
        shares: shares.isEmpty ? equalShares(cost.minor, among: everyone) : shares)
      writes.append(.create(type: "tupa.purchase", ["purchase": try JSON(encoding: purchase)]))
    }
    try write(plan.zoneId, writes)
    return fresh.count
  }
}
