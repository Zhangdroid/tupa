import Testing
import TupaRecords

@testable import TripCore

struct SpotsTests {
  private func stop(_ title: String, _ details: [String: JSON]) throws -> Stop {
    var itinerary = details
    itinerary["timeZone"] = "America/Los_Angeles"
    let record: JSON = [
      "id": .string(title), "zoneId": "z", "type": "tupa.event", "schemaVersion": 1,
      "createdAt": "2026-12-01T00:00:00Z", "updatedAt": "2026-12-01T00:00:00Z",
      "updatedBy": "a", "clocks": [:], "deleted": false,
      "payload": [
        "title": .string(title), "start": "2026-12-24T18:00:00Z", "itineraryV1": .object(itinerary),
      ],
    ]
    let decoded: Record = try #require(record.decoded())
    return try #require(Stop(decoded))
  }

  @Test func looksForPlansWithoutAPosition() throws {
    let zoo = try #require(
      Unplaced(stop("See pandas", ["kind": "activity", "place": "Ueno Zoo"])))
    #expect(zoo.name == "Ueno Zoo" && !zoo.loose)
    #expect(try Unplaced(stop("Slow morning", ["kind": "activity"]))?.loose == true)
    #expect(try Unplaced(stop("SFO to SAN", ["kind": "flight"])) == nil)
    #expect(
      try Unplaced(
        stop("Zoo", ["kind": "activity", "latitude": .double(35.7), "longitude": .double(139.8)]))
        == nil)
  }

  @Test func comparesATitleWithWhatIsFound() {
    func fits(_ title: String, _ found: String) -> Bool {
      Unplaced(id: "a", name: title, loose: true).fits(found)
    }
    #expect(fits("Ueno Park", "Ueno Park, Tokyo"))
    #expect(fits("故宫博物院", "故宫博物院"))
    #expect(fits("东京国立博物馆", "东京国立博物馆本馆"))
    #expect(!fits("Lunch", "Lunch Box Deli"))
    #expect(!fits("Sleep in", "Sleep Inn Tokyo"))
    // Someone named the place, so the map may write it in its own way.
    #expect(Unplaced(id: "a", name: "The zoo", loose: false).fits("Ueno Zoo"))
  }
}
