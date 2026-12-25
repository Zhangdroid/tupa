import Foundation
import Testing
import TupaRecords

@testable import TripCore

/// The same case as `src/core/core.test.ts`.
@MainActor struct CalendarTests {
  @Test func hasEveryPlanWithItsTimeAndNamesEachSoThatItCanChange() throws {
    let store = RecordStore()
    var details = TripDetails()
    (details.startDay, details.endDay) = ("2027-04-05", "2027-04-07")
    details.timeZone = "Asia/Tokyo"
    let id = try store.createTrip(
      TripInput(title: "Kyoto", details: details, scene: .tower), people: ["Lin"]
    ).id
    let plan = { TripPlan(id, in: store.records, now: Date(instant: "2027-04-01T00:00:00Z")!)! }
    var booking = StopDetails()
    booking.confirmation = "KX-2201"
    booking.status = .maybe
    let lunch = try store.saveStop(
      StopInput(
        title: "Lunch", kind: .meal, day: "2027-04-06", time: "12:30", endTime: "13:30",
        place: "Nishiki, stall 4",
        notes:
          "No shoes; cash only\nAsk for the garden, which is behind the second door on the left side",
        details: booking),
      in: plan().trip)
    try store.saveStop(
      StopInput(title: "Gifts", kind: .activity, day: "2027-04-07"), in: plan().trip)
    let text = plan().calendar(
      CalendarWords(number: "Number", confirmation: "Booking", seat: "Seat", room: "Room"))
    let lines = text.replacing("\r\n ", with: "").components(separatedBy: "\r\n")
    let name = try #require(lunch)
    #expect(lines.contains("UID:\(name)@tupa"))
    #expect(lines.contains("DTSTART:20270406T033000Z"))
    #expect(lines.contains("DTEND:20270406T043000Z"))
    #expect(lines.contains(#"LOCATION:Nishiki\, stall 4"#))
    #expect(lines.contains("STATUS:TENTATIVE"))
    #expect(
      lines.contains(
        #"DESCRIPTION:No shoes\; cash only\nAsk for the garden\, which is behind the second door on the left side\nBooking: KX-2201"#
      ))
    #expect(lines.contains("DTSTART;VALUE=DATE:20270407"))
    #expect(lines.contains("DTEND;VALUE=DATE:20270408"))
    #expect(text.components(separatedBy: "\r\n").allSatisfy { $0.utf8.count <= 75 })
  }
}
