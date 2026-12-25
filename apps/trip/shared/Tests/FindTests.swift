import Foundation
import Testing
import TupaRecords

@testable import TripCore

/// The same cases as `src/core/core.test.ts`.
@MainActor struct FindTests {
  let store = RecordStore()
  let id: String
  init() throws {
    var details = TripDetails()
    (details.startDay, details.endDay) = ("2027-04-05", "2027-04-07")
    details.timeZone = "Asia/Tokyo"
    id = try store.createTrip(
      TripInput(title: "Kyoto", details: details, scene: .tower), people: ["Lin"]
    ).id
  }
  var plan: TripPlan {
    TripPlan(id, in: store.records, now: Date(instant: "2027-04-01T00:00:00Z")!)!
  }
  func found(_ text: String) -> [String] {
    plan.find(text).map { hit in
      let kind =
        switch hit.thing {
        case .plan: "plan"
        case .idea: "idea"
        case .expense: "expense"
        case .task: "task"
        }
      return kind + (hit.why.map { ": " + $0 } ?? "")
    }
  }

  @Test func looksThroughPlansIdeasAndTheListAlsoInNotesAndNumbers() throws {
    var details = StopDetails()
    details.confirmation = "KX-2201"
    try store.saveStop(
      StopInput(
        title: "Café Bibliotic", kind: .meal, day: "2027-04-06", time: "12:30",
        notes: "Ask for the garden\nNo shoes", details: details),
      in: plan.trip)
    try store.saveStop(StopInput(title: "Garden walk", kind: .activity), in: plan.trip)
    _ = try store.addTask("Buy garden shears", to: plan.trip)
    #expect(found("cafe") == ["plan"])
    #expect(found("kx-22") == ["plan: KX-2201"])
    #expect(found("Garden") == ["plan: Ask for the garden", "idea", "task"])
    // The word for a kind finds all of that kind, and 确认号 whatever has a number.
    #expect(found("餐厅") == ["plan"] && found("Restaurants") == ["plan"])
    #expect(found("确认号") == ["plan: KX-2201"] && found("hotel").isEmpty)
    // Every word counts, in any order.
    #expect(found("shoes cafe") == ["plan: No shoes"])
    #expect(found("cafe tokyo").isEmpty)
    #expect(found(" ").isEmpty)
  }

  @Test func knowsWhatAMisspelledWordWasMeantToBe() throws {
    try store.saveStop(
      StopInput(title: "Dinner in Pontocho", kind: .meal, day: "2027-04-06", time: "19:00"),
      in: plan.trip)
    #expect(found("pontohco").isEmpty)
    #expect(plan.meantWords("pontohco") == "pontocho")
    #expect(plan.meantWords("Dinenr ponto") == "dinner ponto")
    #expect(plan.meantWords("pontocho") == nil && plan.meantWords("pontohco elephant") == nil)
    #expect(plan.meantWords("先斗厅先斗厅") == nil)
  }

  @Test func keepsItsTicketsWhenAPlanBecomesAnIdeaAndUndoReturnsThem() throws {
    try store.saveStop(
      StopInput(title: "Lunch", kind: .meal, day: "2027-04-06", time: "12:30"), in: plan.trip)
    let lunch = try #require(plan.days.flatMap(\.stops).first)
    let file = PickedPaper(
      name: "Table for two.pdf", mime: "application/pdf", file: Data("%PDF-".utf8))
    _ = try store.addPapers([file], to: lunch.id, in: plan.trip)
    #expect(plan.papers(of: lunch.id).map(\.title) == ["Table for two"])
    #expect(found("two") == ["plan: Table for two"])
    let undo = try store.shelve(
      lunch, as: StopInput(title: "Lunch", kind: .meal), in: plan.trip)
    let idea = try #require(plan.ideas.first)
    #expect(plan.papers(of: idea.id).map(\.title) == ["Table for two"])
    try undo()
    #expect(plan.papers(of: lunch.id).map(\.title) == ["Table for two"])
    let back = try store.removeTrip(plan)
    try back()
    #expect(plan.papers(of: lunch.id).map(\.title) == ["Table for two"])
  }
}
