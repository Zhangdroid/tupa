import Foundation
import Testing

@testable import TripCore

struct FillTests {
  private let context = SentenceContext(
    today: "2027-04-06", startDay: "2027-04-05", endDay: "2027-04-11", currency: "JPY",
    people: [.init(id: "me", name: "Lin"), .init(id: "mia", name: "Mia")], monthFirst: true)
  private func read(_ text: String, _ before: AddKind? = nil) -> Filled {
    Filled(readSentence(text, context), before: before)
  }

  @Test func fillsBothForms() {
    var plan = Layers(StopValues(currency: "JPY"))
    let filled = read("Mia paid 2400 yen for the taxi")
    #expect(filled.kind == .expense)
    plan.read = filled.stop
    #expect(plan[\.price] == "2400")
    #expect(plan.isRead(\.price) && !plan.isRead(\.day))
  }

  @Test func keepsTheKindOnceItIsKnown() {
    #expect(read("Kinkaku-ji", .stop(.stay)).kind == nil)
    #expect(read("Dinner", .expense).kind == nil)
    #expect(read("Dinner", .stop(.activity)).kind == .stop(.meal))
    #expect(read("Taxi 2400 yen", .stop(.activity)).kind == .expense)
  }

  @Test func handsWinUntilSomeoneSpeaks() {
    var plan = Layers(StopValues(currency: "JPY"))
    plan.read = read("Dinner tomorrow at 7").stop
    plan[\.time] = StopValues.clock("20:00")
    #expect(plan[\.time] == StopValues.clock("20:00") && plan[\.day] == "2027-04-07")
    plan.settle()
    plan.read = read("Dinner").stop
    #expect(plan[\.day] == "2027-04-07")
    plan.read = read("Dinner at 9 PM").stop
    #expect(!plan.isRead(\.time))
    plan.giveWay()
    #expect(plan[\.time] == StopValues.clock("21:00"))
  }

  @Test func forgetsTheSentenceBefore() {
    var plan = Layers(StopValues(currency: "JPY"))
    plan.read = read("Dinner tomorrow at 7").stop
    plan.settle()
    plan.read = read("Dinner").stop
    plan[\.nights] = 2
    plan.forget()
    #expect(plan.values.day == nil && plan.values.time == nil && plan.values.nights == 2)
  }

  @Test func leavesTheDayOfAMaybeOpen() {
    var values = StopValues(currency: "JPY")
    values.day = "2027-04-08"
    var plan = Layers(values)
    plan.read = read("Maybe visit Nara").stop
    #expect(plan.values.day == nil)
  }

  @Test func writingBackTheSameIsNoChoice() {
    var plan = Layers(StopValues(currency: "JPY"))
    plan.read = read("Dinner tomorrow").stop
    plan[\.day] = "2027-04-07"
    #expect(plan.isRead(\.day))
  }
}
