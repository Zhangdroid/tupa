import Foundation
import Testing
import TupaRecords
import TupaUnderstanding

@testable import TripCore

/// `understand.json` holds what the web app asks a model, and what it makes of the answers.
private struct Given: Decodable {
  let today, startDay, endDay, currency: String
  let people: [String]
  let question: JSON
  let cases: [[JSON]]
  static let all: Given = {
    let file = URL(filePath: #filePath).deletingLastPathComponent().appending(
      path: "understand.json")
    return try! JSONDecoder().decode(Given.self, from: Data(contentsOf: file))
  }()
  var context: SentenceContext {
    SentenceContext(
      today: today, startDay: startDay, endDay: endDay, currency: currency,
      people: people.map { .init(id: $0, name: $0) }, monthFirst: true)
  }
}

struct UnderstandTests {
  @Test func asksWhatTheWebAppAsks() throws {
    #expect(try JSON(encoding: question("Museum", Given.all.context)) == Given.all.question)
  }

  /// The answers name a day by its date, so that they stay readable.
  @Test(arguments: Given.all.cases) func reads(_ item: [JSON]) throws {
    let given = Given.all
    let line = try #require(item[0].string)
    var answer = try #require(item[1].object)
    let days = given.question["schema"]?["properties"]?["day"]?["enum"]?.array ?? []
    if let day = answer["day"]?.string {
      answer["day"] = days.first { $0.string!.hasSuffix(day) } ?? .string(day)
    }
    let draft = combine(
      line, given.context, answer: answer, read: readSentence(line, given.context))
    #expect(draft.map(fields) == item[2].object, "\(line)")
  }

  @Test func aTripWithoutDaysAndOneThatIsLong() throws {
    let open = SentenceContext(today: "2027-04-04", currency: "USD", people: [], monthFirst: true)
    #expect(question("x", open).instructions.contains("2027-04-06"))
    let long = SentenceContext(
      today: "2027-04-04", startDay: "2027-04-06", endDay: "2028-04-10", currency: "USD",
      people: [], monthFirst: true)
    #expect(question("x", long).instructions.utf16.count < 12_000)
  }

  @MainActor @Test func asksTheModelAndCombines() async {
    let context = Given.all.context
    let model = Understanding(
      { _, _, _ in throw URLError(.notConnectedToInternet) },
      device: { asked in
        #expect(asked.text == "Dinner somewhere nice")
        return ["kind": "meal", "title": "Dinner"]
      })
    let line = "Dinner somewhere nice"
    let draft = await model.draft(line, context, read: readSentence(line, context))
    #expect(draft == .idea(StopDraft(title: "Dinner", kind: .meal)))
    #expect(await model.draft(" ", context, read: nil) == nil)
  }
}
