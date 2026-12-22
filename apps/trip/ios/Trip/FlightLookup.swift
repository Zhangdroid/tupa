import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI
import TupaWorld

/// Fills in a flight from its number. One leg is taken at once, and of several someone picks one.
struct FlightLookup: View {
  let number: String
  let day: Day
  let pick: (WorldFlight) -> Void
  @Environment(Session.self) private var session
  @State private var able = false
  @State private var busy = false
  @State private var failed = false
  @State private var found: WorldFlights?

  private var shown: String { number.trimmingCharacters(in: .whitespaces).uppercased() }
  /// Without letters and digits in this order it is not the number of a flight.
  private var isNumber: Bool {
    shown.wholeMatch(of: /[A-Z0-9]{2,3}[\s\-]?\d{1,4}[A-Z]?/) != nil && shown.contains(/[A-Z]/)
  }

  var body: some View {
    Group {
      if able, isNumber {
        if let found {
          if found.items.isEmpty {
            note(Text(t("form.flightMissing", ["number": shown])))
          } else if found.items.count > 1 {
            ForEach(found.items, id: \.self) { flight in
              Button([flight.from, flight.to].map(name).joined(separator: " → ")) {
                pick(flight)
                self.found = WorldFlights(
                  items: [flight], source: found.source, sourceUrl: found.sourceUrl)
              }
            }
          } else {
            Link(destination: found.sourceUrl) {
              note(Text(t("form.flightFound", ["source": found.source])))
            }
          }
        } else {
          Button {
            Task { await look() }
          } label: {
            HStack {
              Text(busy ? t("form.lookingUp") : t("form.lookUp", ["number": shown]))
              Spacer()
              if busy { ProgressView() }
            }
          }
          .disabled(busy)
          if failed { note(Text(t("form.flightFailed"))) }
        }
      }
    }
    .task { able = await session.world.offersFlights() }
    .onChange(of: number + day) { (found, failed) = (nil, false) }
  }

  private func note(_ text: Text) -> some View {
    text.font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
  }
  private func name(_ end: WorldFlight.End) -> String {
    (end.code ?? end.city ?? end.airport) + " " + formats.clock(end.time)
  }
  private func look() async {
    let asked = number + day
    (busy, failed) = (true, false)
    defer { busy = false }
    do {
      let flights = try await session.world.flights(shown, day: day)
      // Someone may have typed on.
      guard asked == number + day else { return }
      found = flights
      if flights.items.count == 1 { pick(flights.items[0]) }
    } catch {
      if asked == number + day { failed = true }
    }
  }
}
