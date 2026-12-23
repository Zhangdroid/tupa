import SwiftUI
import TripCore
import TupaTokens
import TupaUI

/// Leads to a plan in the map that this person uses. It asks once, and holding the button asks again.
struct Directions: View {
  let stop: Stop
  /// The destination, which makes the name of a place clear to a map.
  let near: String?
  /// With a word beside the sign, where this is the main thing to do.
  var wide = false
  @AppStorage("maps") private var chosen = ""
  @State private var asks = false
  @Environment(\.openURL) private var openURL

  var body: some View {
    Group {
      if wide {
        Button(action: leave) {
          HStack(spacing: 8) {
            TupaIconView(.directions).frame(width: 21, height: 21)
            Text(t("trip.route")).font(tupaFont(15, .semibold, relativeTo: .subheadline))
              .lineLimit(1).minimumScaleFactor(0.6)
          }
          .foregroundStyle(.onInk).padding(.horizontal, 6).frame(minHeight: 32)
        }
        .buttonStyle(.glassProminent).buttonBorderShape(.capsule).tint(.ink)
        .accessibilityLabel(t("stop.directions", ["title": stop.title]))
      } else {
        Button(action: leave) {
          IconLabel(t("stop.directions", ["title": stop.title]), .directions, size: 23)
            .frame(width: 28, height: 28)
        }
        .buttonStyle(.glass).buttonBorderShape(.circle)
        .frame(width: 44, height: 44)
      }
    }
    .simultaneousGesture(LongPressGesture().onEnded { _ in asks = true })
    .tint(.ink)
    .confirmationDialog(t("stop.whichMap"), isPresented: $asks, titleVisibility: .visible) {
      Button(t("stop.apple")) { go("apple") }
      Button(t("stop.google")) { go("google") }
    }
    .tint(phoneInk)
  }
  /// The question is a surface of the phone, light by day, also when the page is dark on its photo.
  private var phoneInk: Color {
    let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }
      .first
    guard let window else { return .ink }
    return Color(uiColor: UIColor(Color.ink).resolvedColor(with: window.traitCollection))
  }
  private func leave() { if chosen.isEmpty { asks = true } else { go(chosen) } }
  private func go(_ map: String) {
    chosen = map
    let links = MapLinks(stop, near: near)
    openURL(map == "google" ? links.google : links.apple)
  }
}

extension Stop {
  /// A map can find it.
  var hasPlace: Bool { !isJourney && (place != nil || details.latitude != nil) }
}
