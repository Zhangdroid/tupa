import Foundation
import Testing
import TupaMessages
import TupaRecords
import TupaWorld

@testable import TripCore

private let here = TimeZone(identifier: "America/Los_Angeles")!
private let weather = WorldWeather(
  now: .init(temperature: 9, condition: .partlyCloudy, daylight: true),
  days: [.init(day: "2027-04-05", high: 17, low: 8, condition: .rain)])
private let kyoto = TripDestination(
  name: "Kyoto", timeZone: "Asia/Tokyo", latitude: 35, longitude: 135.8)
private let tokyo = TripDestination(
  name: "Tokyo", timeZone: "Asia/Tokyo", latitude: 35.7, longitude: 139.7)

/// The same cases as `src/core/brief.test.ts`.
@MainActor struct BriefTests {
  let store = RecordStore()
  let id: String
  init() throws {
    var details = TripDetails()
    (details.startDay, details.endDay) = ("2027-04-05", "2027-04-07")
    (details.timeZone, details.destinations) = ("Asia/Tokyo", [kyoto, tokyo])
    id = try store.createTrip(
      TripInput(title: "Spring", details: details, scene: .tower), people: ["Lin"]
    ).id
  }
  func plan(_ at: String) -> TripPlan {
    TripPlan(id, in: store.records, now: Date(instant: at)!)!
  }
  func say(_ at: String, _ sky: WorldWeather? = nil) -> [BriefLine] {
    plan(at).brief(now: Date(instant: at)!, weather: sky, zone: here)
  }

  @Test func countsDaysAndTellsTheTime() {
    let lines = say("2027-03-24T00:00:00Z")
    #expect(lines.map(\.text) == ["days", "timeThere", "ahead"])
    #expect(lines[0].values == ["place": .text("Kyoto"), "days": .number(12)])
    #expect(lines[1].values["time"] == .clock("09:00"))
    #expect(lines[2].values["hours"] == .number(16))
  }

  @Test func addsWeatherOnlyWhenKnown() {
    let lines = say("2027-04-04T00:00:00Z", weather)
    #expect(lines.map(\.text) == ["tomorrow", "timeThereWeather", "arrival"])
    #expect(lines[1].celsius == 9 && lines[1].values["condition"] == .text("partly"))
    #expect(lines[2].celsius == 17 && lines[2].values["condition"] == .text("rain"))
  }

  @Test func greetsFromTheLastPlaceAndNamesTheNext() throws {
    for (title, time, spot) in [
      ("Temple", "08:00", (35.01, 135.7)), ("Skytree", "15:00", (35.71, 139.8)),
    ] {
      var details = StopDetails()
      (details.latitude, details.longitude) = spot
      try store.saveStop(
        StopInput(title: title, kind: .activity, day: "2027-04-06", time: time, details: details),
        in: plan("2027-04-06T00:00:00Z").trip)
    }
    let morning = say("2027-04-06T01:00:00Z")
    #expect(morning.map(\.text) == ["hello.morning", "timeNow"])
    #expect(morning[0].values["place"] == .text("Kyoto"))
    let before = say("2027-04-05T01:00:00Z")
    #expect(before.last?.text == "nextTomorrow")
    #expect(before.last?.stop?.title == "Temple")
    let evening = say("2027-04-06T09:00:00Z")
    #expect(evening.map(\.text) == ["hello.evening", "timeNow", "free"])
    #expect(evening[0].values["place"] == .text("Tokyo"))
  }

  @Test func writesWholeNumbersWithoutADot() throws {
    let formats = try Formats(language: "en")
    let words = say("2027-03-24T00:00:00Z").map { line in
      formats.pieces(line).map {
        switch $0 {
        case .text(let text), .tag(_, let text): text
        }
      }.joined()
    }
    #expect(words[0] == "Kyoto is 12 days away.")
    #expect(words[2] == "That’s 16 hours ahead of you.")
  }

  @Test func doesNotGuessBetweenTwoPlaces() {
    #expect(say("2027-04-06T00:00:00Z").map(\.text) == ["hello.plain", "timeNow"])
  }
  @Test func welcomesBack() {
    #expect(say("2027-04-20T00:00:00Z").map(\.text) == ["after"])
  }

  @Test(arguments: Messages.languages) func writesEverySentence(language: String) throws {
    let formats = try Formats(language: language)
    for at in ["2027-03-24", "2027-04-04", "2027-04-06", "2027-04-20"] {
      for line in say(at + "T00:00:00Z", weather) {
        let text = formats.pieces(line).map {
          switch $0 {
          case .text(let text): text
          case .tag(_, let text): text
          }
        }.joined()
        #expect(!text.contains { "{}<>".contains($0) } && !text.contains("brief."), "\(text)")
      }
    }
  }

  @Test func names() {
    let zone = TimeZone(identifier: "Asia/Tokyo")!
    #expect(defaultTitle([tokyo, kyoto], startDay: "2027-01-02", in: zone) == "Tokyo 2027")
    #expect(
      defaultTitle([tokyo], startDay: nil, in: here, now: Date(instant: "2026-12-22T00:00:00Z")!)
        == "Tokyo 2026")
    #expect(defaultTitle([], startDay: "2027-01-02", in: zone).isEmpty)
  }

  @Test func keepsAndClearsWhatTheFormSaves() throws {
    let at = "2027-04-06T00:00:00Z"
    var details = StopDetails()
    (details.status, details.confirmation, details.people) = (.booked, " K7 ", ["a"])
    var input = StopInput(title: "Inn", kind: .stay, day: "2027-04-05", details: details)
    try store.saveStop(input, in: plan(at).trip)
    var stop = plan(at).days[0].stops[0]
    #expect(stop.details.confirmation == "K7" && stop.details.status == .booked)
    // Nothing said about details keeps them.
    input.details = nil
    try store.saveStop(input, in: plan(at).trip, stop: stop)
    stop = plan(at).days[0].stops[0]
    #expect(stop.details.confirmation == "K7")
    input.details = StopDetails()
    try store.saveStop(input, in: plan(at).trip, stop: stop)
    #expect(plan(at).days[0].stops[0].details == StopDetails())
  }

  @Test func knowsInWhichCityEachDayIsSpent() throws {
    let at = "2027-04-01T00:00:00Z"
    func cities() -> [[String]] {
      plan(at).days.prefix(3).map { plan(at).cities(on: $0.day).map(\.name) }
    }
    func add(
      _ title: String, _ kind: StopKind, _ day: String, _ time: String, _ spot: (Double, Double),
      until end: String? = nil
    ) throws {
      var details = StopDetails()
      (details.latitude, details.longitude) = spot
      var input = StopInput(title: title, kind: kind, day: day, time: time, details: details)
      if let end { (input.endDay, input.endTime) = (end, "11:00") }
      try store.saveStop(input, in: plan(at).trip)
    }
    #expect(cities() == [[], [], []])
    try add("Temple", .activity, "2027-04-05", "08:00", (35.01, 135.7))
    #expect(cities() == [["Kyoto"], ["Kyoto"], ["Kyoto"]])
    // Nobody said where the train goes, so the day after it has no city.
    try add("Train", .train, "2027-04-06", "12:00", (34.98, 135.76))
    #expect(cities() == [["Kyoto"], ["Kyoto"], []])
    try add("Hotel", .stay, "2027-04-06", "16:00", (35.71, 139.8), until: "2027-04-08")
    #expect(cities() == [["Kyoto"], ["Tokyo"], ["Tokyo"]])
    // A day trip shows both, and ends where the night is.
    try add("Garden", .activity, "2027-04-07", "09:00", (35.02, 135.76))
    try add("Dinner", .meal, "2027-04-07", "20:00", (35.7, 139.7))
    #expect(cities()[2] == ["Kyoto", "Tokyo"])
  }

  @Test func keepsWhereSomethingIsWhileItIsAnIdea() throws {
    let at = "2027-04-06T00:00:00Z"
    var input = StopInput(title: "Lunch", kind: .meal)
    var details = StopDetails()
    (details.latitude, details.longitude, details.address) = (35.005, 135.7649, "Nishiki")
    input.details = details
    try store.saveStop(input, in: plan(at).trip)
    let idea = try #require(plan(at).ideas.first)
    #expect(idea.latitude == 35.005 && idea.address == "Nishiki")
    input.details = nil
    input.day = "2027-04-05"
    try store.saveStop(input, in: plan(at).trip, idea: idea)
    let stop = try #require(plan(at).days.flatMap(\.stops).first)
    #expect(stop.details.longitude == 135.7649 && stop.details.address == "Nishiki")
  }

  @Test func readsAnOlderDestinationAndRemovesAPhoto() throws {
    let samples = RecordStore()
    try samples.addSamples(language: "en")
    let trip = Trip.all(in: samples.records)[0]
    #expect(trip.photo?.author == "Sorasak" && trip.destinations[0].country == "JP")
    let plan = TripPlan(trip.id, in: samples.records)!
    var details = trip.details
    details.destinations = nil
    try samples.updateTrip(plan, TripInput(title: "K", details: details, scene: .tower))
    let after = Trip.all(in: samples.records)[0]
    #expect(after.photo == nil)
    #expect(after.destinations.map(\.name) == ["Kyoto"] && after.destinations[0].detail == "Japan")
  }
}
