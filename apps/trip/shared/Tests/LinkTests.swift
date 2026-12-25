import Foundation
import Testing
import TupaRecords

@testable import TripCore

/// The same trip as in `apps/trip/src/core/link.test.ts`.
private let kyoto = """
  {"type":"trip","trip":{"title":"Kyoto in spring","destination":"Kyoto, Japan","start":"2027-04-02",
  "end":"2027-04-05","tz":"Asia/Tokyo","currency":"jpy","travelers":[{"name":"Zoe"},{"name":"Ken"}],
  "days":[{"date":"2027-04-02","items":[
  {"kind":"flight","title":"UA 837","start":"2027-04-01T11:00","startTz":"America/Los_Angeles",
  "end":"2027-04-02T15:10","endTz":"Asia/Tokyo","from":{"code":"SFO"},"to":{"code":"NRT"},
  "confirmation":"K7","price":{"amount":820.5,"currency":"usd"}},
  {"kind":"lodging","title":"Ryokan","start":"2027-04-02","end":"2027-04-05","room":"12"}]},
  {"date":"2027-04-03","items":[
  {"kind":"restaurant","title":"Dinner","timeOfDay":"evening","durationMinutes":90},
  {"kind":"transport","title":"Shinkansen to Osaka","start":"23:30","end":"00:40"},
  {"kind":"activity","title":"Bad facts","start":"25:99","url":"javascript:alert(1)"}]}],
  "ideas":[{"kind":"activity","title":"Zoo","notes":"With Ken"}]}}
  """

@MainActor @Suite struct LinkTests {
  private func open(_ store: RecordStore) throws -> TripPlan {
    guard case .trip(let link) = try LinkContent(json: Data(kyoto.utf8)) else {
      throw LinkProblem.damaged
    }
    let made = try store.bring(link, me: "Me", known: "zoe")
    return try #require(store.plan(made.id))
  }

  @Test func bringsATripWithEverythingInIt() throws {
    let plan = try open(RecordStore())
    #expect(plan.title == "Kyoto in spring")
    #expect(plan.details.startDay == "2027-04-02" && plan.details.currency == "JPY")
    #expect(plan.people.map(\.name) == ["Me", "Ken"])
    #expect(plan.ideas.map(\.name) == ["Zoo"])
    let stops = Dictionary(uniqueKeysWithValues: plan.days.flatMap(\.stops).map { ($0.title, $0) })
    let flight = try #require(stops["UA 837"])
    #expect(flight.start.instant == "2027-04-01T18:00:00.000Z")
    #expect(flight.end?.instant == "2027-04-02T06:10:00.000Z")
    #expect(flight.place == "SFO → NRT" && flight.details.status == .booked)
    #expect(flight.details.price == Price(minor: 82050, currency: "USD"))
    #expect(stops["Ryokan"]?.start.instant == "2027-04-02T06:00:00.000Z")
    #expect(stops["Ryokan"]?.end?.instant == "2027-04-05T02:00:00.000Z")
    #expect(stops["Dinner"]?.end?.instant == "2027-04-03T11:30:00.000Z")
    #expect(stops["Shinkansen to Osaka"]?.end?.instant == "2027-04-03T15:40:00.000Z")
    #expect(stops["Shinkansen to Osaka"]?.kind == .train)
    #expect(stops["Bad facts"]?.anytime == true && stops["Bad facts"]?.details.link == nil)
  }

  @Test func plansATripOnceMore() throws {
    let store = RecordStore()
    let plan = try open(store)
    _ = try store.addTask("Buy a rail pass", to: plan.trip)
    let old = store.plan(plan.id)!
    let dates = try #require(old.details.nextTime(after: "2028-05-01"))
    #expect(dates == ("2029-03-30", "2029-04-02"))
    var details = old.details
    (details.startDay, details.endDay) = (dates.start, "2029-04-01")
    let made = try store.createTrip(
      TripInput(title: "Again", details: details, scene: .arch, photo: nil), people: ["Me"])
    try store.fill(made.zoneId, from: old, on: details)
    let new = store.plan(made.id)!
    let stops = Dictionary(uniqueKeysWithValues: new.days.flatMap(\.stops).map { ($0.title, $0) })
    // It still leaves the evening before, without its number and its code.
    #expect(stops["UA 837"]?.day == "2029-03-29")
    #expect(stops["UA 837"]?.details.number == nil && stops["UA 837"]?.details.confirmation == nil)
    // One day less, and nobody stays longer than the trip.
    #expect(stops["Ryokan"]?.end?.instant == "2029-04-01T02:00:00.000Z")
    #expect(new.tasks.map(\.title) == ["Buy a rail pass"] && new.expenses.isEmpty)
    #expect(new.ideas.contains { $0.name == "Zoo" })
  }

  @Test func givesSomeoneElseACopy() throws {
    let store = RecordStore()
    let plan = store.plan(try open(store).id)!
    let json = try JSONEncoder().encode(plan.copy)
    guard case .trip(let copy) = try LinkContent(json: json) else { throw LinkProblem.damaged }
    #expect(copy.title == plan.title && copy.start == "2027-04-02" && copy.people.isEmpty)
    let other = RecordStore()
    let made = other.plan(try other.bring(copy, me: "Me", known: nil).id)!
    func facts(_ plan: TripPlan) -> [String] {
      plan.days.flatMap(\.stops).map { stop in
        [stop.title, stop.kind.rawValue, stop.start.instant, stop.end?.instant, stop.place]
          .map { $0 ?? "" }.joined(separator: "|")
      }
    }
    #expect(facts(made) == facts(plan) && made.ideas.map(\.name) == ["Zoo"])
    let flight = made.days.flatMap(\.stops).first { $0.title == "UA 837" }?.details
    #expect(flight != nil && flight?.confirmation == nil && flight?.price == nil)
    #if canImport(Compression)
      guard case .trip(let read) = try LinkContent(try #require(plan.copyLink).absoluteString)
      else { throw LinkProblem.damaged }
      #expect(read.stops.count == copy.stops.count)
    #endif
  }

  @Test func addsPlansAndExpensesOnce() throws {
    let store = RecordStore()
    let id = try open(store).id
    func plan() -> TripPlan { store.plan(id)! }
    let more = """
      {"type":"bookings","bookings":[{"kind":"activity","title":"Temple","start":"2027-04-04T10:00"}]}
      """
    guard case .stops(let stops, _) = try LinkContent(json: Data(more.utf8)) else {
      throw LinkProblem.damaged
    }
    #expect(try store.add(stops, to: plan()) == 1)
    #expect(try store.add(stops, to: plan()) == 0)

    let spent = """
      {"type":"expenses","trip":{"title":"kyoto in SPRING"},"expenses":[
      {"title":"Lunch","amount":3001,"currency":"JPY","date":"2027-04-03"},
      {"title":"Taxi","amount":10.01,"currency":"USD","date":"2027-04-03","paidBy":"Zoe",
      "split":[{"name":"Ken","share":2},{"name":"Ada"}]}]}
      """
    guard case .costs(let costs, let hint) = try LinkContent(json: Data(spent.utf8)) else {
      throw LinkProblem.damaged
    }
    #expect(hint.pick(store.trips)?.id == id)
    #expect(try store.add(costs, to: plan(), known: "Zoe") == 2)
    #expect(try store.add(costs, to: plan(), known: "Zoe") == 0)
    #expect(plan().people.map(\.name) == ["Me", "Ken", "Ada"])
    let (me, ken) = (plan().people[0].id, plan().people[1].id)
    let purchases = plan().expenses.map(\.purchase)
    let lunch = try #require(purchases.first { $0.title == "Lunch" })
    #expect(lunch.payer == me && lunch.shares.map(\.minor).sorted() == [1000, 1000, 1001])
    let taxi = try #require(purchases.first { $0.title == "Taxi" })
    #expect(taxi.payer == me && taxi.shares.first { $0.participant == ken }?.minor == 667)
  }

  @Test func saysWhatIsWrong() {
    #expect(LinkContent.isLink("https://tupa.one/i#3.abcdefghij"))
    #expect(!LinkContent.isLink("Dinner at 7.30"))
    #expect(throws: LinkProblem.newer) { try LinkContent("https://tupa.one/i#9.abcdefghij") }
    #expect(throws: LinkProblem.damaged) { try LinkContent("#3.abcdefghij") }
    #expect(throws: LinkProblem.damaged) { try LinkContent(json: Data(#"{"type":"trip"}"#.utf8)) }
  }
}
