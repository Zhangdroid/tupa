import Foundation
import TupaRecords
import TupaWorld

private func trimmed(_ text: String?) -> String {
  (text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
}
/// A record leaves out what is not known.
private func filled(_ text: String?) -> JSON? {
  let text = trimmed(text)
  return text.isEmpty ? nil : .string(text)
}

public struct TripInput: Sendable {
  public var title: String
  public var details: TripDetails
  public var scene: SceneChoice
  /// Nil takes the photo away.
  public var photo: WorldPhoto?
  /// A new picture of the person's own. It takes the place of `photo`.
  public var own: (file: Data, cover: TripCover)?
  /// The own picture that the trip already has stays.
  public var keepsOwn = false
  /// The person wants the drawing. Without it, a trip that has no photo gets one later.
  public var drawn: Bool
  /// Marks an example, so that it can be taken out again.
  public var sample = false
  public init(
    title: String, details: TripDetails, scene: SceneChoice, photo: WorldPhoto? = nil,
    drawn: Bool = false
  ) {
    self.drawn = drawn
    self.title = title
    self.details = details
    self.scene = scene
    self.photo = photo
  }
  func payload(over known: Payload = [:]) -> Payload {
    let details = known.merging(details.payload.compactMapValues(\.self)) { $1 }
      .filter { key, _ in self.details.payload[key].map { $0 != nil } ?? true }
    var payload: Payload = [
      "title": .string(trimmed(title)), "scene": .string(scene.rawValue),
      "tripV1": .object(details),
    ]
    if let own {
      payload["cover"] = try? JSON(encoding: own.cover)
    } else if !keepsOwn {
      payload["photo"] = photo.flatMap { try? JSON(encoding: $0) }
      if drawn { payload["drawn"] = true }
    }
    if sample { payload["sample"] = true }
    return payload
  }
}

public struct StopInput: Sendable {
  public var title: String
  public var kind: StopKind
  /// No day keeps it as an idea.
  public var day: Day?
  /// No time means some time that day.
  public var time: String?
  public var endTime: String?
  /// For a stay or an overnight journey.
  public var endDay: Day?
  public var place: String?
  public var notes: String?
  /// Nil keeps what was saved before.
  public var details: StopDetails?
  /// Nil is the zone from before, or that of the trip.
  public var timeZone: TimeZone?
  /// Where it ends, when that is another zone.
  public var endTimeZone: TimeZone?
  public init(
    title: String, kind: StopKind, day: Day? = nil, time: String? = nil, endTime: String? = nil,
    endDay: Day? = nil, place: String? = nil, notes: String? = nil,
    details: StopDetails? = nil
  ) {
    self.title = title
    self.kind = kind
    self.day = day
    self.time = time
    self.endTime = endTime
    self.endDay = endDay
    self.place = place
    self.notes = notes
    self.details = details
  }
}

extension StopInput {
  /// What a sentence said, on this day. A stay has the usual hours and one night unless it said more.
  public init(_ draft: StopDraft, day: Day?) {
    let stays = draft.kind == .stay && day != nil
    var details = StopDetails()
    (details.number, details.price) = (draft.number, draft.price)
    (details.people, details.status) = (draft.people, draft.status)
    self.init(
      title: draft.title, kind: draft.kind, day: day,
      time: draft.time ?? (stays ? "15:00" : nil),
      endTime: draft.endTime ?? (stays ? "11:00" : nil),
      endDay: stays ? day?.adding(draft.nights ?? 1) : nil, place: draft.place, details: details)
  }
}

public struct ExpenseInput: Sendable {
  public var title: String
  public var minor: Int
  public var currency: String
  public var day: Day
  public var payer: String
  public var sharedBy: [String]
  public init(
    title: String, minor: Int, currency: String, day: Day, payer: String, sharedBy: [String]
  ) {
    self.title = title
    self.minor = minor
    self.currency = currency
    self.day = day
    self.payer = payer
    self.sharedBy = sharedBy
  }
}

/// What a trip should know about the person who uses the app.
public struct OwnLook: Sendable {
  public var member: String
  public var name: String
  public var face: String
  /// It comes before the face.
  public var photo: Data?
  public init(member: String, name: String, face: String, photo: Data? = nil) {
    (self.member, self.name, self.face, self.photo) = (member, name, face, photo)
  }
}

public enum TripError: Error { case invalidTime }

/// The changes that screens make. Each one is saved completely or not at all.
extension RecordStore {
  /// Every trip of the person, their own and those they were invited to.
  public var trips: [Trip] { Trip.all(in: records, viewer: viewer) }
  public func plan(_ id: String) -> TripPlan? { TripPlan(id, in: records, viewer: viewer) }
  private var viewer: Viewer { Viewer(me: account, joined: joined) }

  @discardableResult
  public func createTrip(_ input: TripInput, people: [String]) throws -> (
    zoneId: String, id: String
  ) {
    try createZone(
      "Trip", header: NewRecord(type: "tupa.trip", payload: input.payload(), file: input.own?.file),
      more: people.map {
        NewRecord(type: "tupa.participant", payload: ["name": .string(trimmed($0))])
      })
  }

  /// Moving the start moves every plan with it, because people shift a whole trip far more often
  /// than they shorten its beginning.
  public func updateTrip(_ plan: TripPlan, _ input: TripInput) throws {
    let payload = input.payload(over: plan.record.payload["tripV1"]?.object ?? [:])
    // Only one of them stands behind a trip.
    let looks = input.keepsOwn ? ["photo", "drawn"] : ["photo", "drawn", "cover", "assetId"]
    var writes: [Write] = [
      .update(
        id: plan.id, payload,
        unset: looks.filter { plan.record.payload[$0] != nil && payload[$0] == nil },
        file: input.own?.file)
    ]
    if let from = plan.details.startDay, let to = input.details.startDay, from != to {
      let shift = from.days(until: to)
      writes += try plan.days.flatMap(\.stops).map { stop in
        // Keep the wall clock, not the elapsed hours, when a plan crosses a clock change.
        func move(_ date: Date, _ zone: TimeZone) throws -> JSON {
          guard
            let moved = Date(
              day: date.day(in: zone).adding(shift), clock: date.clock(in: zone), in: zone)
          else { throw TripError.invalidTime }
          return .string(moved.instant)
        }
        var patch: Payload = ["start": try move(stop.start, stop.timeZone)]
        patch["end"] = try stop.end.map { try move($0, stop.endTimeZone) }
        return .update(id: stop.id, patch)
      }
    }
    try write(plan.zoneId, writes)
  }

  /// Gives a photo to a trip that came without one.
  public func dress(_ trip: Trip, in photo: WorldPhoto) throws {
    try write(trip.zoneId, [.update(id: trip.id, ["photo": try JSON(encoding: photo)])])
  }

  /// Chooses the currency to settle in, or none for each on its own. The rates that someone typed
  /// belong to one currency.
  public func settle(_ trip: Trip, in currency: String?, rates: [String: Double] = [:]) throws {
    var details = trip.record.payload["tripV1"]?.object ?? [:]
    details["settleCurrency"] = currency.map(JSON.string)
    details["rates"] = currency == nil || rates.isEmpty ? nil : try JSON(encoding: rates)
    try write(trip.zoneId, [.update(id: trip.id, ["tripV1": .object(details)])])
  }

  public func addPeople(_ names: [String], to trip: Trip) throws {
    let names = names.map(trimmed).filter { !$0.isEmpty }
    if names.isEmpty { return }
    try write(
      trip.zoneId, names.map { .create(type: "tupa.participant", ["name": .string($0)]) })
  }

  /// Removes the trip. Returns how to bring it all back. Money keeps its history: the server
  /// refuses to delete a payment, the expense it settled, or a person in that expense. Those stay
  /// behind unseen, because nothing shows them without the trip.
  public func removeTrip(_ plan: TripPlan) throws -> @MainActor () throws -> Void {
    let needed = Set(
      plan.expenses.filter(\.locked)
        .flatMap { $0.purchase.contributions + $0.purchase.shares }.map(\.participant))
    // Expenses go before the people in them. The trip itself goes last, so an interruption leaves
    // something to delete again.
    let ids =
      plan.expenses.filter { !$0.locked }.map(\.id) + plan.days.flatMap(\.stops).map(\.id)
      + plan.ideas.map(\.id) + plan.tasks.map(\.id)
      + plan.people.map(\.id).filter { !needed.contains($0) } + [plan.id]
    let zone = plan.zoneId
    try write(zone, ids.map { .remove(id: $0) })
    return { try self.write(zone, ids.reversed().map { .restore(id: $0) }) }
  }

  /// Saves a plan or an idea. Giving an idea a day turns it into a plan, and the other way round.
  /// Returns the id of a new plan.
  @discardableResult public func saveStop(
    _ input: StopInput, in trip: Trip, stop: Stop? = nil, idea: Idea? = nil
  ) throws -> String? {
    guard let day = input.day else {
      var payload: Payload = [
        "name": .string(trimmed(input.title)), "kind": .string(input.kind.rawValue),
      ]
      payload["notes"] = filled(
        [input.place, input.notes].map(trimmed).filter { !$0.isEmpty }.joined(separator: "\n"))
      let details = input.details ?? stop?.details
      if let latitude = details?.latitude, let longitude = details?.longitude {
        payload["location"] = ["lat": .double(latitude), "lng": .double(longitude)]
      }
      payload["address"] = filled(details?.address)
      if let idea {
        let unset = payload["notes"] == nil && idea.notes != nil ? ["notes"] : []
        try write(trip.zoneId, [.update(id: idea.id, payload, unset: unset)])
      } else {
        try write(
          trip.zoneId,
          [.create(type: "tupa.place", payload)] + (stop.map { [.remove(id: $0.id)] } ?? []))
      }
      return nil
    }
    var payload = try Self.payload(input, day: day, trip.timeZone, before: stop)
    // An idea may know where it is. That still holds while it has its name and no other place.
    if let idea, let latitude = idea.latitude, let longitude = idea.longitude,
      filled(input.place) == nil, trimmed(input.title) == trimmed(idea.name),
      var details = payload["itineraryV1"]?.object, details["latitude"] == nil
    {
      details["latitude"] = .double(latitude)
      details["longitude"] = .double(longitude)
      details["address"] = details["address"] ?? filled(idea.address)
      payload["itineraryV1"] = .object(details)
    }
    if let stop {
      let unset = ["end", "anytime"].filter {
        stop.record.payload[$0] != nil && payload[$0] == nil
      }
      try write(trip.zoneId, [.update(id: stop.id, payload, unset: unset)])
      return nil
    }
    return try write(
      trip.zoneId,
      [Self.creation(input.kind, payload)] + (idea.map { [.remove(id: $0.id)] } ?? [])
    ).first
  }

  private static func creation(_ kind: StopKind, _ payload: Payload) -> Write {
    let booked = [StopKind.stay, .flight, .train].contains(kind)
    return .create(type: booked ? "tupa.booking" : "tupa.event", payload)
  }
  /// The write that adds a plan or an idea, for adding many at once.
  func creation(_ input: StopInput, _ zone: TimeZone) throws -> Write {
    guard let day = input.day else {
      var payload: Payload = [
        "name": .string(trimmed(input.title)), "kind": .string(input.kind.rawValue),
      ]
      payload["notes"] = filled(
        [input.place, input.notes].map(trimmed).filter { !$0.isEmpty }.joined(separator: "\n"))
      return .create(type: "tupa.place", payload)
    }
    var plain = input
    (plain.endDay, plain.endTime) = (nil, nil)
    if let payload = try? Self.payload(input, day: day, zone, before: nil) {
      if let start = payload["start"]?.string, let end = payload["end"]?.string, end < start {
        return Self.creation(input.kind, try Self.payload(plain, day: day, zone, before: nil))
      }
      return Self.creation(input.kind, payload)
    }
    // The clocks skip this hour on that day. The plan still belongs there.
    plain.time = nil
    return Self.creation(input.kind, try Self.payload(plain, day: day, zone, before: nil))
  }

  private static func payload(
    _ input: StopInput, day: Day, _ tripZone: TimeZone, before: Stop?
  ) throws -> Payload {
    let zone = input.timeZone ?? before?.timeZone ?? tripZone
    let endZone = input.endTimeZone ?? before?.endTimeZone ?? zone
    var details = before?.record.payload["itineraryV1"]?.object ?? [:]
    details["kind"] = .string(input.kind.rawValue)
    details["timeZone"] = .string(zone.identifier)
    if let end = input.endTimeZone { details["endTimeZone"] = .string(end.identifier) }
    details["place"] = filled(input.place)
    details["notes"] = filled(input.notes)
    for (key, value) in input.details?.payload ?? [:] { details[key] = value }
    guard let start = Date(day: day, clock: input.time ?? "12:00", in: zone) else {
      throw TripError.invalidTime
    }
    var payload: Payload = [
      "title": .string(trimmed(input.title)), "start": .string(start.instant),
      "itineraryV1": .object(details),
    ]
    if input.time == nil {
      payload["anytime"] = true
    } else if let endTime = input.endTime {
      var end = Date(day: input.endDay ?? day, clock: endTime, in: endZone)
      // Dinner from 22:00 to 00:30 ends the next day.
      if let early = end, early < start, input.endDay == nil {
        end = Date(day: day.adding(1), clock: endTime, in: endZone)
      }
      guard let end else { throw TripError.invalidTime }
      payload["end"] = .string(end.instant)
    }
    return payload
  }

  /// Puts an idea on a day. Returns how to make it an idea again.
  public func schedule(_ idea: Idea, on day: Day, in trip: Trip) throws
    -> @MainActor () throws -> Void
  {
    let input = StopInput(title: idea.name, kind: idea.kind, day: day, time: nil, notes: idea.notes)
    let added = try saveStop(input, in: trip, idea: idea)
    let zone = trip.zoneId
    return {
      try self.write(zone, [.restore(id: idea.id)] + (added.map { [.remove(id: $0)] } ?? []))
    }
  }

  /// Moves a plan to another day at the same time on the clock. Returns how to move it back.
  public func move(_ stop: Stop, to day: Day, in trip: Trip) throws -> @MainActor () throws -> Void
  {
    let shift = stop.day.days(until: day)
    func moved(_ date: Date, _ zone: TimeZone) throws -> JSON {
      guard
        let next = Date(
          day: date.day(in: zone).adding(shift), clock: date.clock(in: zone), in: zone)
      else { throw TripError.invalidTime }
      return .string(next.instant)
    }
    var (patch, before): (Payload, Payload) = (
      ["start": try moved(stop.start, stop.timeZone)], ["start": .string(stop.start.instant)]
    )
    if let end = stop.end {
      patch["end"] = try moved(end, stop.endTimeZone)
      before["end"] = .string(end.instant)
    }
    let (zone, old) = (trip.zoneId, before)
    try write(zone, [.update(id: stop.id, patch)])
    return { try self.write(zone, [.update(id: stop.id, old)]) }
  }

  /// How someone looks: a face, or a picture of their own.
  public func dress(_ person: Person, emoji: String? = nil, file: Data? = nil, in trip: Trip) throws
  {
    var patch: Payload = [:]
    patch["emoji"] = emoji.map(JSON.string)
    try write(
      trip.zoneId,
      [
        .update(
          id: person.id, patch,
          unset: file == nil
            ? (person.assetId == nil ? [] : ["assetId"]) : (person.emoji == nil ? [] : ["emoji"]),
          file: file)
      ])
  }

  /// Says that `person` is the one who uses the app, or adds them when nobody in the list is.
  /// The name that the others know them by stays, except where it only says "Me".
  public func claim(_ person: Person?, as own: OwnLook, naming: Bool = false, in trip: Trip) throws
  {
    let dressed = person?.emoji != nil || person?.assetId != nil
    var payload: Payload = ["member": .string(own.member)]
    if person == nil || naming, let name = filled(own.name) { payload["name"] = name }
    let file = dressed ? nil : own.photo
    if !dressed && file == nil { payload["emoji"] = .string(own.face) }
    try write(
      trip.zoneId,
      [
        person.map { .update(id: $0.id, payload, file: file) }
          ?? .create(type: "tupa.participant", payload, file: file)
      ])
  }

  public func rename(_ person: Person, to name: String, in trip: Trip) throws {
    let name = trimmed(name)
    if name.isEmpty || name == person.name { return }
    try write(trip.zoneId, [.update(id: person.id, ["name": .string(name)])])
  }

  public func saveExpense(_ input: ExpenseInput, in trip: Trip, before: Expense? = nil) throws {
    // The form offers equal shares only. Another app may have split it differently, so keep its
    // split unless something that affects it changed.
    let known = before?.purchase
    var purchase = Purchase(
      day: input.day, title: trimmed(input.title), currency: input.currency,
      totalMinor: input.minor, payer: input.payer, payers: nil, shares: [])
    if let known, known.totalMinor == input.minor,
      known.payers != nil || known.payer == input.payer,
      Set(known.shares.map(\.participant)) == Set(input.sharedBy)
    {
      purchase.payer = known.payer
      purchase.payers = known.payers
      purchase.shares = known.shares
    } else {
      purchase.shares = equalShares(input.minor, among: input.sharedBy)
    }
    let payload: Payload = ["purchase": try JSON(encoding: purchase)]
    try write(
      trip.zoneId,
      [before.map { .update(id: $0.id, payload) } ?? .create(type: "tupa.purchase", payload)])
  }

  /// Records a transfer that has already happened. Returns its payments, to take them back.
  @discardableResult public func settle(_ transfer: Transfer, in trip: Trip, on day: Day) throws
    -> [Payment]
  {
    let rows = transfer.repayments.map {
      var repayment = $0
      repayment.day = day
      return repayment
    }
    let ids = try write(
      trip.zoneId,
      rows.map { .create(type: "tupa.repayment", ["repayment": try JSON(encoding: $0)]) })
    return zip(ids, rows).map { Payment(id: $0, repayment: $1) }
  }
  /// Money that did not move after all. A payment is never deleted, so each gets its reversal.
  public func takeBack(_ payments: [Payment], in trip: Trip, on day: Day) throws {
    try write(
      trip.zoneId,
      payments.map { payment in
        var row = payment.repayment
        // It cannot be earlier than what it takes back.
        row.day = max(day, row.day)
        var reversal = try JSON(encoding: row).object ?? [:]
        reversal["repaymentId"] = .string(payment.id)
        return .create(type: "tupa.repaymentReversal", ["reversal": .object(reversal)])
      })
  }

  public func addTask(_ title: String, to trip: Trip) throws {
    try write(trip.zoneId, [.create(type: "tupa.task", ["title": .string(trimmed(title))])])
  }
  public func setTask(_ task: TripTask, done: Bool, in trip: Trip) throws {
    try write(trip.zoneId, [.update(id: task.id, ["done": .bool(done)])])
  }
  public func rename(_ task: TripTask, to title: String, in trip: Trip) throws {
    let title = trimmed(title)
    if title.isEmpty || title == task.title { return }
    try write(trip.zoneId, [.update(id: task.id, ["title": .string(title)])])
  }
  /// Removes one record. Returns how to bring it back.
  public func remove(_ id: String, from trip: Trip) throws -> @MainActor () throws -> Void {
    let zone = trip.zoneId
    try write(zone, [.remove(id: id)])
    return { try self.write(zone, [.restore(id: id)]) }
  }
}
