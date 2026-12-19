import SwiftUI

struct DirectionsButton: View {
  let stop: Stop
  @Binding var profile: Profile
  var inline = false
  @ViewState private var choosing = false
  @Environment(\.openURL) private var openURL
  var body: some View {
    Group {
      if inline {
        action.buttonStyle(.plain)
      } else {
        action.buttonStyle(.glass).buttonBorderShape(.circle)
      }
    }.frame(width: 44, height: 44)
      .accessibilityLabel("Directions to \(stop.title)")
      .confirmationDialog("Directions", isPresented: $choosing) {
        Button("Apple Maps") { navigate("apple") }
        Button("Google Maps") { navigate("google") }
      }
  }
  private var action: some View {
    Button {
      if profile.maps == "ask" { choosing = true } else { navigate(profile.maps) }
    } label: {
      ActionLine("pin", 23).frame(width: inline ? 44 : 28, height: inline ? 44 : 28).contentShape(
        Rectangle())
    }
  }
  private func navigate(_ provider: String) {
    let destination: String
    if let lat = stop.latitude, let lon = stop.longitude {
      destination = "\(lat),\(lon)"
    } else {
      destination = stop.location.isEmpty ? stop.title : stop.location
    }
    let google = provider == "google"
    var url = URLComponents(
      string: google ? "https://www.google.com/maps/dir/" : "https://maps.apple.com/")!
    url.queryItems =
      google
      ? [.init(name: "api", value: "1"), .init(name: "destination", value: destination)]
      : [.init(name: "daddr", value: destination)]
    if let link = url.url { openURL(link) { success in if success { profile.maps = provider } } }
  }
}
