import Foundation
import Testing
import TupaRecords

@testable import TripCore

private let now = Date(instant: "2027-04-06T00:00:00Z")!
private let tokyo = TimeZone(identifier: "Asia/Tokyo")!
private let newYork = TimeZone(identifier: "America/New_York")!

/// The same cases as `web/core/core.test.ts`, so both apps treat a trip the same way.
@MainActor struct TripCoreTests {
  let store = RecordStore()
  let id: String
  init() throws {
    id = try store.createTrip(
      TripInput(title: "Kyoto", details: Self.details("2027-04-05", "2027-04-07"), scene: .tower),
      people: ["Lin", "Mia"]
    ).id
  }
  static func details(_ start: Day, _ end: Day) -> TripDetails {
    var details = TripDetails()
    details.startDay = start
    details.endDay = end
    details.timeZone = "Asia/Tokyo"
    return details
  }
  var plan: TripPlan { TripPlan(id, in: store.records, now: now)! }
  func lunch(_ change: (inout StopInput) -> Void = { _ in }) -> StopInput {
    var input = StopInput(title: "Lunch", kind: .meal, day: "2027-04-06", time: "12:30")
    change(&input)
    return input
  }

  @Test func wallClocks() {
    let nine = Date(day: "2027-04-06", clock: "09:00", in: tokyo)
    #expect(nine?.instant == "2027-04-06T00:00:00.000Z")
    // Skipped by daylight saving, then repeated by it.
    #expect(Date(day: "2027-03-14", clock: "02:30", in: newYork)?.clock(in: newYork) == "03:00")
    let repeated = Date(day: "2027-11-07", clock: "01:30", in: newYork)
    #expect(repeated?.instant == "2027-11-07T05:30:00.000Z")
    #expect(Date(day: "2027-04-06", clock: "25:00", in: tokyo) == nil)
  }

  @Test func listsEveryDay() throws {
    try store.saveStop(lunch(), in: plan.trip)
    #expect(plan.days.map(\.day) == ["2027-04-05", "2027-04-06", "2027-04-07"])
    #expect(plan.days.map(\.stops.count) == [0, 1, 0])
    #expect(plan.openingDay(now) == "2027-04-06")
    #expect(plan.phase == .now(day: 2, of: 3))
    #expect(plan.next?.title == "Lunch")
  }

  @Test func takesChangesBack() throws {
    let added = try store.addStop(lunch(), to: plan.trip)
    let stop = try #require(plan.next)
    #expect(added.plan == stop.id)
    let undo = try store.change(
      stop, nil,
      to: lunch { ($0.title, $0.time, $0.endTime) = ("Supper", "18:00", "19:00") }, in: plan.trip)
    #expect(plan.next?.title == "Supper")
    try undo()
    #expect(plan.next?.record.payload == stop.record.payload)
    try added.undo()
    #expect(plan.next == nil)

    let kept = try store.addStop(lunch { $0.day = nil }, to: plan.trip)
    #expect(kept.plan == nil)
    let idea = plan.ideas[0]
    let back = try store.change(
      nil, idea,
      to: lunch {
        $0.day = nil
        $0.notes = "Cash"
      }, in: plan.trip)
    #expect(plan.ideas[0].notes == "Cash")
    try back()
    #expect(plan.ideas[0].record.payload == idea.record.payload)
    try kept.undo()
    #expect(plan.ideas.isEmpty)

    let off = try store.addTask("Adapter", to: plan.trip)
    #expect(plan.tasks.count == 1)
    try off()
    #expect(plan.tasks.isEmpty)
  }

  @Test func knowsFreeTime() throws {
    func add(_ kind: StopKind, _ time: String, _ end: String? = nil) throws {
      try store.addStop(
        StopInput(title: time, kind: kind, day: "2027-04-06", time: time, endTime: end),
        to: plan.trip)
    }
    try add(.activity, "09:00", "15:00")
    try add(.meal, "12:00", "13:00")
    try add(.meal, "16:00", "17:00")
    let timed = plan.days[1].stops
    let between = pauses(timed)
    #expect(between.map { $0?.free } == [nil, -180, 60])
    #expect(between[1]?.clash?.title == "09:00")
    let zone = plan.timeZone
    #expect(freeEvening(timed, day: "2027-04-06", in: zone, now: .distantPast) == "18:00")
    #expect(plan.cameFrom(timed[1])?.id == timed[0].id)
    #expect(plan.cameFrom(timed[0]) == nil)
    #expect([0.05, 0.5, 2, 5].map(onFoot) == [0, 10, 35, nil])
    #expect(Schedule.gap(-1, flight: false, stay: false).clash)
    #expect(Schedule.gap(59, flight: false, stay: false).free == 0)
    let nepali = try #require(TimeZone(identifier: "Asia/Kathmandu"))
    let before = try #require(Date(day: "2027-04-06", clock: "18:05", in: nepali))
    #expect(Schedule.evening(end: before, now: nil, in: nepali) == "18:30")
    #expect(Schedule.evening(end: before - 3600, now: before, in: nepali) == "18:30")
    #expect(onFoot(1) == 20 && onFoot(5) == nil)
    #expect(freeEvening([], day: "2027-04-06", in: zone, now: .distantPast) == nil)
  }

  @Test func preservesMinorUnitsInDrafts() {
    #expect(equalShares(42, among: []).isEmpty)
    #expect(splitShares(42, among: []).left == 42)
    #expect(!isUneven([]))
    let result = splitShares(1000, among: ["c", "b", "a"], own: ["b": 201])
    #expect(result.shares.map(\.minor) == [201, 400, 399])
    let large = equalShares(9_007_199_254_740_991, among: ["b", "c", "a"])
    #expect(large.map(\.minor) == [3_002_399_751_580_331, 3_002_399_751_580_330, 3_002_399_751_580_330])
  }

  @Test func splitsByOwnAmounts() throws {
    func split(_ people: [String], _ own: [String: Int]) -> ([String: Int], Int) {
      let (shares, left) = splitShares(1000, among: people, own: own)
      return (Dictionary(uniqueKeysWithValues: shares.map { ($0.participant, $0.minor) }), left)
    }
    #expect(split(["a", "b", "c"], ["b": 500]).0 == ["a": 250, "b": 500, "c": 250])
    #expect(split(["a", "b", "c"], ["b": 500]).1 == 0)
    #expect(split(["a", "b"], ["a": 300, "b": 500]).1 == 200)
    #expect(split(["a", "b"], ["a": 1200]).1 == -200)
    #expect(["", "0", "0.00", "12.5"].map { parseShare($0, "USD") } == [nil, 0, 0, 1250])

    let people = plan.people.map(\.id)
    var input = ExpenseInput(
      title: "Dinner", minor: 9000, currency: "JPY", day: "2027-04-06", payer: people[0],
      sharedBy: people, own: [people[1]: 2000])
    try store.saveExpense(input, in: plan.trip)
    let saved = plan.expenses[0]
    #expect(saved.purchase.shares.first { $0.participant == people[0] }?.minor == 7000)
    input.own = nil
    try store.saveExpense(input, in: plan.trip, before: saved)
    #expect(!isUneven(plan.expenses[0].purchase.shares))
  }

  @Test func keepsHowLongAPlanLasts() {
    var values = StopValues(currency: "JPY")
    func end(_ start: String, _ end: String?, _ next: String) -> String? {
      (values.time, values.endTime) = (StopValues.clock(start), end.flatMap(StopValues.clock))
      return values.movedEnd(to: StopValues.clock(next))?.clock(in: .gmt)
    }
    #expect(end("19:30", "21:00", "20:15") == "21:45")
    #expect(end("22:00", "00:30", "19:00") == "21:30")
    #expect(end("19:30", "21:00", "23:00") == "00:30")
    #expect(end("19:30", nil, "20:00") == nil)
    // A hotel has a time to arrive and one to leave.
    values.kind = .stay
    #expect(end("15:00", "11:00", "16:00") == "11:00")
  }

  /// A hotel does not stay "on now" for days, but a flight is until it lands.
  @Test func doesNotWaitForAHotelToEnd() throws {
    let hotel = StopInput(
      title: "Hotel", kind: .stay, day: "2027-04-05", time: "15:00", endTime: "11:00",
      endDay: "2027-04-07")
    try store.saveStop(hotel, in: plan.trip)
    #expect(plan.next == nil)
    try store.saveStop(
      lunch {
        ($0.title, $0.kind) = ("Flight", .flight)
        ($0.time, $0.endTime) = ("08:00", "10:00")
      }, in: plan.trip)
    #expect(plan.next?.title == "Flight")
  }

  @Test func ideaBecomesPlanAndBack() throws {
    try store.saveStop(
      lunch {
        $0.day = nil
        $0.notes = "Cash only"
      }, in: plan.trip)
    let idea = plan.ideas[0]
    try store.saveStop(lunch { $0.notes = idea.notes }, in: plan.trip, idea: idea)
    #expect(plan.ideas.isEmpty)
    let stop = plan.days[1].stops[0]
    #expect(stop.notes == "Cash only")
    try store.saveStop(lunch { $0.day = nil }, in: plan.trip, stop: stop)
    #expect(plan.days[1].stops.isEmpty)
    #expect(plan.ideas.count == 1)
  }

  @Test func anytimeComesLastAndDropsItsEnd() throws {
    try store.saveStop(lunch { $0.endTime = "13:30" }, in: plan.trip)
    try store.saveStop(
      lunch {
        $0.title = "Dinner"
        $0.time = "19:00"
      }, in: plan.trip)
    try store.saveStop(lunch { $0.time = nil }, in: plan.trip, stop: plan.days[1].stops[0])
    let stops = plan.days[1].stops
    #expect(stops.map(\.title) == ["Dinner", "Lunch"])
    #expect(stops[1].anytime && stops[1].end == nil)
  }

  @Test func endsAfterMidnight() throws {
    try store.saveStop(
      lunch {
        $0.time = "22:00"
        $0.endTime = "00:30"
      }, in: plan.trip)
    #expect(plan.days[1].stops[0].endDay == "2027-04-07")
  }

  @Test func movesPlansWithTheTrip() throws {
    try store.saveStop(lunch(), in: plan.trip)
    try store.updateTrip(
      plan,
      TripInput(title: "Kyoto", details: Self.details("2027-05-05", "2027-05-07"), scene: .tower))
    #expect(plan.days[1].day == "2027-05-06")
    #expect(plan.days[1].stops[0].start.clock(in: tokyo) == "12:30")
  }

  /// A trip that gets longer leaves its bookings alone, and undo brings the dates back.
  @Test func keepsPlansWhenOneEndMoves() throws {
    try store.saveStop(lunch(), in: plan.trip)
    func save(_ from: String, _ to: String) throws -> (@MainActor () throws -> Void)? {
      try store.updateTrip(
        plan, TripInput(title: "Kyoto", details: Self.details(from, to), scene: .tower))
    }
    _ = try save("2027-04-04", "2027-04-07")
    #expect(plan.next?.day == "2027-04-06")
    _ = try save("2027-04-03", "2027-04-08")
    #expect(plan.next?.day == "2027-04-06")
    let undo = try #require(try save("2027-04-10", "2027-04-16"))
    #expect(plan.next?.day == "2027-04-13")
    try undo()
    #expect(plan.next?.day == "2027-04-06")
    #expect(plan.details.startDay == "2027-04-03")
    #expect(plan.details.endDay == "2027-04-08")
    #expect(try save("2027-04-03", "2027-04-08") == nil)
  }

  @Test func saysWhatNewDatesDoToThePlans() throws {
    func note(_ from: String, _ to: String) -> DatesNote? { plan.datesNote(Self.details(from, to)) }
    #expect(note("2027-04-06", "2027-04-08") == nil)
    try store.saveStop(lunch(), in: plan.trip)
    for (index, title) in ["A", "B", "C", "D"].enumerated() {
      var train = StopInput(title: title, kind: .train, day: "2027-04-07", time: "08:0\(index)")
      train.details = StopDetails()
      train.details?.status = .booked
      try store.saveStop(train, in: plan.trip)
    }
    #expect(note("2027-04-05", "2027-04-07") == nil)
    let moved = try #require(note("2027-04-07", "2027-04-09"))
    #expect(moved.moves && moved.rebook == "A, B, C +1" && moved.leftOut == nil)
    let shorter = try #require(note("2027-04-05", "2027-04-06"))
    #expect(!shorter.moves && shorter.rebook == nil && shorter.leftOut == "A, B, C +1")
  }

  @Test func knowsHowLongSomeoneStays() throws {
    #expect(plan.usualNights(from: "2027-04-05") == 2)
    #expect(plan.usualNights(from: "2027-04-07") == 1)
    let inn = StopInput(
      title: "Inn", kind: .stay, day: "2027-04-06", time: "15:00", endTime: "11:00",
      endDay: "2027-04-07")
    try store.saveStop(inn, in: plan.trip)
    #expect(plan.usualNights(from: "2027-04-05") == 1)
    #expect(plan.usualNights(from: "2027-04-06") == 1)
  }

  @Test func countsTheNightsWithoutAPlaceToStay() throws {
    #expect(plan.openNights == [])
    let inn = StopInput(
      title: "Inn", kind: .stay, day: "2027-04-06", time: "15:00", endTime: "11:00",
      endDay: "2027-04-07")
    try store.saveStop(inn, in: plan.trip)
    #expect(plan.openNights == ["2027-04-05"])
    // Another hotel for the same night is worth a word, one for the night before is not.
    let other = plan.otherStay(from: "2027-04-05", nights: 2, own: nil)
    #expect(other?.title == "Inn" && plan.otherStay(from: "2027-04-05", nights: 1, own: nil) == nil)
    #expect(plan.otherStay(from: "2027-04-06", nights: 1, own: other?.id) == nil)
    let bus = StopInput(
      title: "Night bus", kind: .transport, day: "2027-04-05", time: "22:00", endTime: "07:00",
      endDay: "2027-04-06")
    try store.saveStop(bus, in: plan.trip)
    #expect(plan.openNights == [])
  }

  /// Without a day, a booking waits with everything it knows.
  @Test func keepsABookingWhileItsDayIsOpen() throws {
    try store.saveStop(
      lunch {
        $0.endTime = "13:30"
        ($0.place, $0.notes) = ("Giro Giro", "Window")
        var details = StopDetails()
        details.confirmation = "KX-88"
        details.price = Price(minor: 4200, currency: "JPY")
        $0.details = details
      }, in: plan.trip)
    let stop = try #require(plan.next)
    let undo = try store.shelve(
      stop, as: StopInput(title: "Lunch", kind: .meal, place: stop.place, notes: stop.notes),
      in: plan.trip)
    let idea = try #require(plan.ideas.first)
    #expect(idea.notes == "Giro Giro\nWindow")
    #expect(idea.planned?.details.confirmation == "KX-88")
    let back = try store.schedule(idea, on: "2027-04-07", in: plan.trip)
    let after = try #require(plan.next)
    #expect(after.day == "2027-04-07")
    #expect(after.start.clock(in: tokyo) == "12:30")
    #expect(after.end?.clock(in: tokyo) == "13:30")
    #expect((after.place, after.notes) == ("Giro Giro", "Window"))
    #expect(after.details == stop.details)
    try back()
    try undo()
    #expect(plan.ideas.isEmpty)
    #expect(plan.next?.day == "2027-04-06")
  }

  /// A plan keeps its hours on another day, and undo brings it back.
  @Test func movesOnePlan() throws {
    try store.saveStop(lunch { $0.endTime = "13:30" }, in: plan.trip)
    let before = try #require(plan.next)
    let undo = try store.move(before, to: "2027-04-07", in: plan.trip)
    let after = try #require(plan.next)
    #expect(after.day == "2027-04-07")
    #expect(after.start.clock(in: tokyo) == "12:30")
    #expect(after.end?.clock(in: tokyo) == "13:30")
    try undo()
    #expect(plan.next?.start == before.start && plan.next?.end == before.end)
  }

  @Test func renamesAPerson() throws {
    let (lin, mia) = (plan.people[0], plan.people[1])
    try store.rename(lin, to: " Linh ", in: plan.trip)
    try store.rename(mia, to: "  ", in: plan.trip)
    #expect(plan.people.map(\.name) == ["Linh", "Mia"])
    try store.saveExpense(
      ExpenseInput(
        title: "Tea", minor: 800, currency: "JPY", day: "2027-04-06", payer: lin.id,
        sharedBy: [lin.id]), in: plan.trip)
    let tea = try #require(plan.expenses.first?.purchase)
    #expect(tea.involves(lin.id) && !tea.involves(mia.id))
  }

  @Test func importedWeightsBreakExactTiesByParticipant() {
    let shares = weightedShares(2, [("c", 10), ("b", 3), ("a", 1)])
    #expect(Dictionary(uniqueKeysWithValues: shares.map { ($0.participant, $0.minor) }) == ["b": 1, "c": 1])
  }

  @Test func amounts() {
    #expect(parseAmount("1,280.5", "EUR") == 128_050)
    #expect(parseAmount("12,50", "EUR") == 1_250)
    #expect(parseAmount("1.280", "EUR") == 128_000)
    #expect(parseAmount("12,800", "JPY") == 12_800)
    for bad in ["", "0", "-5", "1.2.3", "12.345,6x", "ten", "٣"] {
      #expect(parseAmount(bad, "EUR") == nil)
    }
    #expect(parseAmount("9.5", "JPY") == nil)
    #expect(parseAmount("1,234,567.89", "USD") == 123456789)
    #expect(parseAmount("1’280,5", "EUR") == 128050)
    #expect(parseAmount("0.009", "KWD") == 9)
    #expect(parseAmount("90071992547409.91", "USD") == 9007199254740991)
    #expect(parseAmount("90071992547409.92", "USD") == nil)
    #expect(parseAmount("1234,567", "EUR") == nil)
    #expect(parseAmount("1.2.3", "EUR") == nil)
    #expect(amountText(5, "EUR") == "0.05")
    let examples = [nil, 1.1, 0.9, 0.0064, 0.0007].map { exampleAmount(rate: $0) }
    #expect(examples == ["1", "1", "1", "100", "1000"])
  }

  @Test func cancelsDebtsSettlesAndKeepsHistory() throws {
    let (lin, mia) = (plan.people[0].id, plan.people[1].id)
    for (payer, minor) in [(lin, 6_001), (mia, 2_000)] {
      try store.saveExpense(
        ExpenseInput(
          title: "Food", minor: minor, currency: "JPY", day: "2027-04-06", payer: payer,
          sharedBy: [lin, mia]), in: plan.trip)
    }
    let transfer = try #require(plan.owed.first)
    #expect(plan.owed.count == 1)
    #expect(transfer.from == mia && transfer.to == lin && transfer.repayments.count == 2)
    #expect((2_000...2_001).contains(transfer.minor))
    #expect(plan.spent.map(\.minor) == [8_001])
    try store.settle(transfer, in: plan.trip, on: "2027-04-07")
    #expect(plan.owed.isEmpty)
    #expect(plan.expenses.map(\.locked) == [true, true])

    let undo = try store.removeTrip(plan)
    #expect(Trip.all(in: store.records, now: now).isEmpty)
    #expect(store.records.filter { $0.type == "tupa.participant" }.count == 2)
    try undo()
    #expect(plan.expenses.count == 2)
  }

  @Test(arguments: ["en", "zh-Hans", "zh-Hant", "ja", "ko", "fr", "de", "es"]) func samples(language: String) throws {
    let store = RecordStore()
    try store.addSamples(language: language, now: now)
    let trips = Trip.all(in: store.records, now: now)
    #expect(
      trips.map(\.phase) == [
        .now(day: 2, of: 7), .upcoming(days: 38), .upcoming(days: 150), .undated, .past,
      ])
    let plan = try #require(TripPlan(trips[0].id, in: store.records, now: now))
    #expect(plan.days.count == 7 && !plan.ideas.isEmpty && !plan.tasks.isEmpty)
    #expect(!plan.owed.isEmpty)
    #expect(plan.destinations.count > 1)
    let all = plan.days.flatMap(\.stops)
    let flight = try #require(all.first { $0.kind == .flight })
    #expect(flight.timeZone.identifier == "Asia/Taipei")
    #expect(flight.endTimeZone.identifier == "Asia/Tokyo")
    #expect(flight.start.clock(in: flight.timeZone) == "08:20" && flight.ends.to != nil)
    #expect(plan.nights(on: plan.days[1].day).count == 1)
    let shared = try #require(all.compactMap(\.details.people).first)
    #expect(shared.allSatisfy { id in plan.people.contains { $0.id == id } })
    #expect(sampleWeather(country: "JP", now: now)?.days.count == 7)
  }

  @Test(arguments: [
    ("Kyoto to Nara", nil, "Kyoto", "Nara"), ("Flight", "PVG → HND", "PVG", "HND"),
    ("去奈良", "京都", "京都", "奈良"), ("上海到东京", nil, "上海", "东京"),
    ("Night train", nil, "Night train", nil),
  ] as [(String, String?, String, String?)])
  func namesBothEnds(title: String, place: String?, from: String, to: String?) throws {
    let store = RecordStore()
    let (_, id) = try store.createTrip(
      TripInput(title: "T", details: Self.details("2027-04-05", "2027-04-06"), scene: .arch),
      people: [])
    try store.saveStop(
      StopInput(title: title, kind: .train, day: "2027-04-05", place: place),
      in: TripPlan(id, in: store.records)!.trip)
    let stop = TripPlan(id, in: store.records)!.days[0].stops[0]
    #expect(stop.ends.from == from && stop.ends.to == to)
  }

  @Test func leadsToAPlace() throws {
    let store = RecordStore()
    let (_, id) = try store.createTrip(
      TripInput(title: "T", details: Self.details("2027-04-05", "2027-04-06"), scene: .arch),
      people: [])
    var details = StopDetails()
    let trip = TripPlan(id, in: store.records)!.trip
    try store.saveStop(StopInput(title: "Tea", kind: .meal, day: "2027-04-05"), in: trip)
    (details.latitude, details.longitude) = (35.5, 135.25)
    try store.saveStop(
      StopInput(title: "Tea & cake", kind: .meal, day: "2027-04-06", details: details), in: trip)
    let days = TripPlan(id, in: store.records)!.days
    let words = MapLinks(days[0].stops[0], near: "Kyoto")
    #expect(words.google.absoluteString.hasSuffix("destination=Tea,%20Kyoto") && words.uber == nil)
    let exact = MapLinks(days[1].stops[0], near: "Kyoto")
    #expect(exact.google.absoluteString.hasSuffix("destination=35.5,135.25"))
    #expect(exact.uber!.absoluteString.contains("nickname%5D=Tea%20%26%20cake"))
    #expect(exact.lyft!.absoluteString.hasPrefix("lyft://ridetype?id=lyft&destination"))
  }

  @Test func rememberThatSomeoneChoseTheDrawing() throws {
    let store = RecordStore()
    var input = TripInput(
      title: "T", details: Self.details("2027-04-05", "2027-04-06"), scene: .arch, drawn: true)
    let (_, id) = try store.createTrip(input, people: [])
    let plan = TripPlan(id, in: store.records)!
    #expect(plan.drawn)
    input.drawn = false
    try store.updateTrip(plan, input)
    #expect(!TripPlan(id, in: store.records)!.drawn)
  }

  @Test(arguments: [
    ("京都", "Asia/Tokyo", "JPY", SceneChoice.tower),
    ("去冰岛看极光", "Atlantic/Reykjavik", "ISK", .mountain),
    ("New York", "America/New_York", "USD", .city),
    ("Lisbon, Portugal", "Europe/Lisbon", "EUR", .bridge),
    ("A week in Kyoto", "Asia/Tokyo", "JPY", .tower),
    ("South Africa", "Africa/Johannesburg", "ZAR", .coast),
  ]) func guessesPlaces(text: String, zone: String, currency: String, scene: SceneChoice) {
    let guess = PlaceGuess(text)
    #expect(guess?.timeZone == zone && guess?.currency == currency && guess?.scene == scene)
    #expect(PlaceGuess("Nowhere") == nil && PlaceGuess("") == nil)
  }

  @Test func formats() throws {
    let (en, zh) = (try Formats(language: "en"), try Formats(language: "zh-Hans"))
    #expect(en.range("2027-04-05", "2027-04-07", now: now).hasPrefix("Apr 5"))
    #expect(zh.range("2027-04-05", "2027-05-07", now: now) == "4月5日–5月7日")
    #expect(zh.range("2027-04-05", "2027-04-07", now: now) == "4月5日–7日")
    let ja = try Formats(language: "ja")
    #expect(ja.range("2027-04-05", "2027-04-07", now: now) == "4月5日～7日")
    #expect(ja.range("2027-12-30", "2028-01-02", now: now) == "2027年12月30日～2028年1月2日")
    #expect(en.longDay("2027-04-06") == "Tuesday, April 6")
    #expect(en.money(128_050, "EUR") == "€1,280.50" && en.money(9_840, "JPY") == "¥9,840")
    #expect(en.phase(.upcoming(days: 1)) == "Tomorrow")
    #expect(en.duration(minutes: 90) == "1 h 30 min")
    // Yen and yuan share a sign, so the one from abroad says where it is from.
    #expect(en.money(6_000, "CNY") == "CN¥60" && en.money(6_000, "USD") == "$60")
    #expect(en.sum(9_840, "JPY") == "¥9,840")
    #expect(en.sum(30_800_000, "JPY") == "¥30.8M" && en.sum(123_456, "USD") == "$1,234.56")
    #expect(en.sum(12_345_678, "USD") == "$123,457")
    #expect(zh.month("2027-12-06") == "12月")
    #expect(en.month("2027-04-06") == "April" && zh.weekdayLong("2027-04-06") == "星期二")
    var parts = Locale.Components(identifier: "en_US")
    parts.hourCycle = .zeroToTwentyThree
    let chosen = en.following(Locale(components: parts))
    #expect(chosen.clock("15:05") == "15:05" && !chosen.halfDays)
    #expect(en.following(Locale(identifier: "en_US")).halfDays)
  }

  @Test(arguments: [
    ("en", nil, "AM"), ("ko", "오전", nil), ("zh-Hans", "上午", nil), ("zh-Hant", "上午", nil),
    ("de", nil, nil),
  ] as [(String, String?, String?)])
  func takesTheHalfOfTheDayApart(language: String, before: String?, after: String?) throws {
    var parts = Locale.Components(identifier: language)
    parts.hourCycle = before == nil && after == nil ? .zeroToTwentyThree : .oneToTwelve
    let formats = try Formats(language: language).following(Locale(components: parts))
    let found = formats.clockParts("10:00")
    #expect(found.time == "10:00" && found.before == before && found.after == after)
  }

  @Test func knowsWhoReads() throws {
    let store = RecordStore()
    let input = TripInput(title: "T", details: Self.details("2027-04-05", "2027-04-06"), scene: .arch)
    let (zone, id) = try store.createTrip(input, people: ["Me", "Ken"])
    let own = TripPlan(id, in: store.records)!
    #expect(own.me?.name == "Me" && own.owner == nil && !own.readOnly)
    let viewer = Viewer(me: "ken", joined: [zone: .init(role: .view, owner: .init("Zoe"))])
    let new = TripPlan(id, in: store.records, viewer: viewer)!
    #expect(new.me == nil && new.owner == "Zoe" && new.readOnly)
    let look = OwnLook(member: "ken", name: "Ken Mori", face: "🐨")
    try store.claim(new.people[1], as: look, in: new.trip)
    let known = TripPlan(id, in: store.records, viewer: viewer)!
    #expect(known.me?.name == "Ken" && known.me?.emoji == "🐨" && known.people.count == 2)
    try store.dress(known.people[1], file: Data("face".utf8), in: known.trip)
    let dressed = TripPlan(id, in: store.records)!.people[1]
    #expect(dressed.emoji == nil && dressed.assetId?.count == 64)
    try store.write(zone, [.update(id: known.people[0].id, ["member": "someone-else"])])
    #expect(TripPlan(id, in: store.records, viewer: Viewer(me: "other"))!.me == nil)
    #expect(TripPlan(id, in: store.records, viewer: viewer)!.me?.id == known.people[1].id)
  }

  @Test func takesOverOnlyALookThatSomeoneChose() throws {
    let store = RecordStore()
    let (_, id) = try store.createTrip(
      TripInput(title: "T", details: TripDetails(), scene: .arch), people: ["Lin", "Mia"])
    var trip: Trip { TripPlan(id, in: store.records)!.trip }
    var mia: Person { trip.people[1] }
    let first = OwnLook(member: "mia", name: "Mia", face: "🌸")
    let fox = OwnLook(member: "mia", name: "Mia", face: "🦊", isChosen: true)
    try store.dress(mia, emoji: "🐸", in: trip)
    try store.claim(mia, as: first, in: trip)
    #expect(mia.emoji == "🐸" && mia.member == "mia")
    let file = Data("a photo".utf8)
    let photo = OwnLook(member: "mia", name: "Mia", face: "🌸", photo: file, isChosen: true)
    try store.claim(mia, as: photo, in: trip)
    #expect(mia.emoji == nil && mia.assetId?.count == 64)
    try store.claim(mia, as: fox, in: trip)
    #expect(mia.emoji == "🦊" && mia.assetId == nil)
  }

  @Test func keepsOneLook() throws {
    let store = RecordStore()
    var input = TripInput(title: "T", details: TripDetails(), scene: .arch, drawn: true)
    let (_, id) = try store.createTrip(input, people: [])
    let cover = TripCover(width: 4, height: 3, color: "#204060")
    input.own = (Data("sea".utf8), cover)
    try store.updateTrip(TripPlan(id, in: store.records)!, input)
    let own = TripPlan(id, in: store.records)!
    #expect(own.cover == cover && own.assetId != nil && !own.drawn)
    (input.own, input.keepsOwn) = (nil, true)
    try store.updateTrip(own, input)
    #expect(TripPlan(id, in: store.records)!.assetId == own.assetId)
    input.keepsOwn = false
    try store.updateTrip(own, input)
    let drawn = TripPlan(id, in: store.records)!
    #expect(drawn.assetId == nil && drawn.cover == nil && drawn.drawn)
  }

  @Test func settlesATripInTheChosenCurrency() throws {
    let store = RecordStore()
    var details = TripDetails()
    details.currency = "JPY"
    let (_, id) = try store.createTrip(
      TripInput(title: "T", details: details, scene: .arch), people: ["A", "B"])
    func plan() -> TripPlan { TripPlan(id, in: store.records)! }
    let people = plan().people.map(\.id)
    for (currency, minor, payer) in [("JPY", 10_000, 0), ("USD", 4000, 1)] {
      try store.saveExpense(
        ExpenseInput(
          title: currency, minor: minor, currency: currency, day: "2026-06-01",
          payer: people[payer], sharedBy: people), in: plan().trip, before: nil)
    }
    #expect(plan().settlement { _, _ in nil }.spent.map(\.currency) == ["JPY", "USD"])
    try store.settle(plan().trip, in: "USD")
    #expect(plan().rateNeeds(for: "USD").map(\.from) == ["JPY"])
    #expect(plan().settlement { _, _ in nil }.unknown == ["JPY"])
    let bank = plan().settlement { _, _ in 0.006 }
    #expect(bank.spent[0] == ("USD", 10_000) && bank.converted)
    // B owes 30 dollars for the first and gets 20 back for the second.
    #expect(bank.owed.map(\.minor) == [1000] && bank.owed[0].from == people[1])
    // A typed rate wins, and everything else about the trip stays.
    try store.settle(plan().trip, in: "USD", rates: ["JPY": 0.01])
    #expect(plan().settlement { _, _ in 0.006 }.spent[0].minor == 14_000)
    #expect(plan().details.currency == "JPY")
    try store.settle(plan().trip, in: nil)
    #expect(plan().details.settleCurrency == nil && plan().details.rates == nil)
  }

  @Test func settlesInOneCurrency() {
    func bill(_ currency: String, _ minor: Int, _ payer: String, _ day: Day) -> Purchase {
      Purchase(
        day: day, title: nil, currency: currency, totalMinor: minor, payer: payer, payers: nil,
        shares: equalShares(minor, among: ["a", "b"]))
    }
    let bills = [
      (id: "1", purchase: bill("EUR", 6000, "a", "2027-04-05")),
      (id: "2", purchase: bill("JPY", 6400, "b", "2027-04-06")),
    ]
    let rate: RateOf = { currency, day in
      currency == "JPY" && day == "2027-04-06" ? 0.00625 : nil
    }
    #expect(total(bills.map(\.purchase), in: "EUR", rate) == 10_000)
    let owed = transfers(bills, [])
    let lines = transfers(owed, of: bills, in: "EUR", rate)!
    #expect(lines.count == 1 && lines[0].from == "b" && lines[0].minor == 1000)
    #expect(transfers(bills, lines[0].repayments).isEmpty)
    #expect(transfers(owed, of: bills, in: "USD", rate) == nil)
  }

  @Test func takesAPaymentBack() throws {
    let store = RecordStore()
    var details = TripDetails()
    details.currency = "JPY"
    let (_, id) = try store.createTrip(
      TripInput(title: "T", details: details, scene: .arch), people: ["A", "B"])
    func plan() -> TripPlan { TripPlan(id, in: store.records)! }
    let (a, b) = (plan().people[0].id, plan().people[1].id)
    for (minor, payer) in [(10_000, a), (4000, b)] {
      try store.saveExpense(
        ExpenseInput(
          title: "x", minor: minor, currency: "JPY", day: "2027-04-06", payer: payer,
          sharedBy: [a, b]), in: plan().trip, before: nil)
    }
    let before = plan().owed
    #expect(before.count == 1 && plan().share(of: a, in: "JPY") { _, _ in nil } == 7000)
    #expect(standing(before, of: a).map(\.minor) == [3000])
    #expect(standing(before, of: b).map(\.minor) == [-3000])
    let done = try store.settle(before[0], in: plan().trip, on: "2027-04-07")
    #expect(plan().owed.isEmpty && done.count == 2)
    // Two payments cancel out, so the page shows the one that people remember.
    let lines = repaid(plan().payments)
    #expect(lines.count == 1 && lines[0].from == b && lines[0].to == a && lines[0].minor == 3000)
    // Taken back on a phone whose clock is a day behind.
    try store.takeBack(lines[0].payments, in: plan().trip, on: "2027-04-06")
    #expect(plan().owed == before && plan().payments.isEmpty)
    let reversals = store.records.filter { $0.type == "tupa.repaymentReversal" }
    #expect(reversals.allSatisfy { $0.payload["reversal"]?["day"]?.string == "2027-04-07" })
  }

  @Test func tellsTwoPeopleWithTheSameFaceApart() throws {
    let store = RecordStore()
    let (_, id) = try store.createTrip(
      TripInput(title: "T", details: TripDetails(), scene: .arch), people: ["A", "B"])
    func plan() -> TripPlan { TripPlan(id, in: store.records)! }
    for person in plan().people { try store.dress(person, emoji: "☀️", in: plan().trip) }
    #expect(plan().people.map { $0.face ?? $0.emoji } == ["☀️", "🐰"])
    #expect(plan().people[1].emoji == "☀️")
  }

  @Test func putsAnIdeaOnADayAndBack() throws {
    let store = RecordStore()
    let (_, id) = try store.createTrip(
      TripInput(title: "T", details: Self.details("2027-04-05", "2027-04-06"), scene: .arch),
      people: [])
    func plan() -> TripPlan { TripPlan(id, in: store.records)! }
    try store.saveStop(StopInput(title: "Tower", kind: .activity), in: plan().trip)
    let undo = try store.schedule(plan().ideas[0], on: "2027-04-06", in: plan().trip)
    #expect(plan().ideas.isEmpty && plan().days[1].stops.map(\.title) == ["Tower"])
    try undo()
    #expect(plan().ideas.map(\.name) == ["Tower"] && plan().days[1].stops.isEmpty)

    // The same from its form, where the name changed too.
    var input = StopInput(title: "The tower", kind: .activity)
    input.day = "2027-04-05"
    let back = try store.schedule(plan().ideas[0], as: input, in: plan().trip)
    #expect(plan().ideas.isEmpty && plan().days[0].stops.map(\.title) == ["The tower"])
    try back()
    #expect(plan().ideas.map(\.name) == ["Tower"] && plan().days[0].stops.isEmpty)
  }
}

/// `guesses.json` holds a name in any language, its time zone and its money.
@Test func guessesPlacesInEveryLanguage() throws {
  let file = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "guesses.json")
  for line in try JSONDecoder().decode([[String]].self, from: Data(contentsOf: file)) {
    let guess = PlaceGuess(line[0])
    #expect([guess?.timeZone, guess?.currency] == [line[1], line[2]], "\(line[0])")
  }
}

/// `places.json` holds a line, its language and the places in it.
@Test func takesSeveralPlacesApart() throws {
  let file = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "places.json")
  for line in try JSONDecoder().decode([[String]].self, from: Data(contentsOf: file)) {
    #expect(placesIn(line[0], locale: Locale(identifier: line[1])) == Array(line.dropFirst(2)))
  }
}
