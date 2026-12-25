import Foundation
import Testing
import TupaRecords

@testable import TripCore

/// `sentences.json` holds what the web app understands too.
private struct Given: Decodable {
  let today, startDay, endDay, currency: String
  let people: [String]
  let cases: [[JSON]]
  let several: [[String]]
  static let all: Given = {
    let file = URL(filePath: #filePath).deletingLastPathComponent().appending(
      path: "sentences.json")
    return try! JSONDecoder().decode(Given.self, from: Data(contentsOf: file))
  }()
}

struct SentenceTests {
  @Test(arguments: Given.all.cases) func reads(_ item: [JSON]) throws {
    let given = Given.all
    let context = SentenceContext(
      today: given.today, startDay: given.startDay, endDay: given.endDay, currency: given.currency,
      people: given.people.map { .init(id: $0, name: $0) }, monthFirst: true)
    let text = try #require(item[0].string)
    let wanted: [String: JSON] = try #require(item[1].decoded())
    #expect(readSentence(text, context).map(fields) == wanted, "\(text)")
  }

  @Test(arguments: Given.all.several) func takesApart(_ item: [String]) {
    let given = Given.all
    let context = SentenceContext(
      today: given.today, startDay: given.startDay, endDay: given.endDay, currency: given.currency,
      people: given.people.map { .init(id: $0, name: $0) }, monthFirst: true)
    let (first, rest) = firstOf(item[0], context)
    #expect([first, rest] == [item[1], item[2]])
  }

  @Test func needsNoCurrencyOnceThisIsAnExpense() {
    func minor(_ text: String, spends: Bool = true) -> Int? {
      let context = SentenceContext(
        today: "2027-04-06", currency: "USD", people: [], monthFirst: true, spends: spends)
      switch readSentence(text, context) {
      case .expense(let draft): return draft.price.minor
      case .stop(let draft), .idea(let draft): return draft.price?.minor
      default: return nil
      }
    }
    #expect(minor("coffee 4.50") == 450)
    #expect(minor("4.50 coffee") == 450)
    #expect(minor("打车 32") == 3200)
    #expect(minor("coffee 4.50 yesterday") == 450)
    #expect(minor("dinner for 3") == nil)
    #expect(minor("museum 3/5") == nil)
    #expect(minor("coffee 4.50", spends: false) == nil)
  }

  @Test func nothingInAnEmptyLine() {
    let context = SentenceContext(
      today: "2027-04-06", currency: "JPY", people: [], monthFirst: false)
    #expect(readSentence("  ", context) == nil)
    guard case .stop(let draft) = readSentence("4/5 Museum", context) else {
      Issue.record("no plan")
      return
    }
    #expect(draft.day == "2027-05-04")
  }

  @Test func aStayKeepsItsNights() {
    let stay = StopInput(StopDraft(title: "Inn", kind: .stay, nights: 3), day: "2027-04-06")
    #expect(stay.time == "15:00" && stay.endTime == "11:00" && stay.endDay == "2027-04-09")
    let idea = StopInput(StopDraft(title: "Inn", kind: .stay, nights: 3), day: nil)
    #expect(idea.time == nil && idea.endDay == nil)
    let dinner = StopInput(StopDraft(title: "Dinner", kind: .meal), day: "2027-04-06")
    #expect(dinner.time == nil && dinner.endDay == nil)
  }
}

/// The draft with the names of the web app.
func fields(_ draft: Draft) -> [String: JSON] {
  func text(_ value: String?) -> JSON? { value.map { .string($0) } }
  func price(_ price: Price?) -> JSON? {
    price.map { .object(["minor": .int($0.minor), "currency": .string($0.currency)]) }
  }
  func list(_ people: [String]?) -> JSON? { people.map { .array($0.map { .string($0) }) } }
  var found: [String: JSON?]
  switch draft {
  case .task(let title): found = ["form": .string("task"), "title": .string(title)]
  case .expense(let expense):
    found = [
      "form": .string("expense"), "title": .string(expense.title), "price": price(expense.price),
      "day": text(expense.day), "payer": text(expense.payer), "sharedBy": list(expense.sharedBy),
    ]
  case .stop(let stop), .idea(let stop):
    found = [
      "form": .string("stop"), "title": .string(stop.title), "kind": .string(stop.kind.rawValue),
      "day": text(stop.day), "time": text(stop.time), "endTime": text(stop.endTime),
      "nights": stop.nights.map { .int($0) }, "place": text(stop.place),
      "number": text(stop.number), "code": text(stop.code), "price": price(stop.price), "people": list(stop.people),
      "status": text(stop.status?.rawValue),
    ]
    if case .idea = draft { found["form"] = .string("idea") }
  }
  return found.compactMapValues(\.self)
}
