import SwiftUI
import TripCore
import TupaUI

/// Leads to a plan in the map that this person uses. It asks once, and holding the button asks again.
struct Directions: View {
  let stop: Stop
  /// The destination, which makes the name of a place clear to a map.
  let near: String?
  @AppStorage("maps") private var chosen = ""
  @State private var asks = false
  @Environment(\.openURL) private var openURL

  var body: some View {
    let links = MapLinks(stop, near: near)
    Button {
      if chosen.isEmpty { asks = true } else { openURL(chosen == "google" ? links.google : links.apple) }
    } label: {
      IconLabel(t("stop.directions", ["title": stop.title]), .directions, size: 23)
        .frame(width: 28, height: 28)
    }
    .buttonStyle(.glass).buttonBorderShape(.circle)
    .frame(width: 44, height: 44)
    .simultaneousGesture(LongPressGesture().onEnded { _ in asks = true })
    .confirmationDialog(t("stop.whichMap"), isPresented: $asks, titleVisibility: .visible) {
      Button(t("stop.apple")) { go("apple", links.apple) }
      Button(t("stop.google")) { go("google", links.google) }
    }
  }
  private func go(_ map: String, _ link: URL) {
    chosen = map
    openURL(link)
  }
}

extension Stop {
  /// A map can find it.
  var hasPlace: Bool { !isJourney && (place != nil || details.latitude != nil) }
}
