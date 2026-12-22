import Foundation
import TupaRecords

private struct Sample: Decodable {
  struct Plan: Decodable {
    let day: Int
    let time: String?
    let endTime: String?
    let kind: StopKind
    let title: String
    let place: String?
    let notes: String?
  }
  struct Idea: Codable {
    let kind: StopKind
    let name: String
    let notes: String?
  }
  struct Item: Codable {
    let title: String
    let done: Bool
  }
  struct Bill: Decodable {
    let day: Int
    let title: String
    let minor: Int
    let payer: Int
    let sharedBy: [Int]
  }
  let title: String
  let destination: String
  let scene: SceneChoice
  let timeZone: String
  let currency: String
  let budgetMinor: Int?
  /// Days from today. Missing leaves the trip without dates.
  let starts: Int?
  let length: Int?
  let people: [String]
  let plans: [Plan]?
  let ideas: [Idea]?
  let tasks: [Item]?
  let purchases: [Bill]?
}

extension RecordStore {
  /// Fills an empty store with example trips around today's date.
  public func addSamples(language: String, now: Date = .now) throws {
    let samples: [Sample] = decodeResource("samples." + (language == "zh-Hans" ? language : "en"))
    for sample in samples {
      let zone = TimeZone(identifier: sample.timeZone)!
      let first = sample.starts.map { now.day(in: zone).adding($0) }
      var details = TripDetails()
      details.destination = sample.destination
      details.timeZone = sample.timeZone
      details.currency = sample.currency
      details.budgetMinor = sample.budgetMinor
      details.startDay = first
      details.endDay = first?.adding((sample.length ?? 1) - 1)
      let (_, id) = try createTrip(
        TripInput(title: sample.title, details: details, scene: sample.scene),
        people: sample.people)
      let trip = TripPlan(id, in: records, now: now)!.trip
      if let first {
        for plan in sample.plans ?? [] {
          try saveStop(
            StopInput(
              title: plan.title, kind: plan.kind, day: first.adding(plan.day), time: plan.time,
              endTime: plan.endTime, place: plan.place, notes: plan.notes), in: trip)
        }
      }
      try write(
        trip.zoneId,
        (sample.ideas ?? []).map {
          .create(type: "tupa.place", try JSON(encoding: $0).object!)
        }
          + (sample.tasks ?? []).map {
            .create(type: "tupa.task", try JSON(encoding: $0).object!)
          })
      for bill in sample.purchases ?? [] {
        try saveExpense(
          ExpenseInput(
            title: bill.title, minor: bill.minor, currency: sample.currency,
            day: first!.adding(bill.day), payer: trip.people[bill.payer].id,
            sharedBy: bill.sharedBy.map { trip.people[$0].id }), in: trip)
      }
    }
  }
}
