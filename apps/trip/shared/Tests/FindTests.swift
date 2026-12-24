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
    // Every word counts, in any order.
    #expect(found("shoes cafe") == ["plan: No shoes"])
    #expect(found("cafe tokyo").isEmpty)
    #expect(found(" ").isEmpty)
  }
}
