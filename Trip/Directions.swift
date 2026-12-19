import MapKit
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

/// Opens a ride app with the stop as the drop-off, for the ride apps on this phone.
struct RideButtons: View {
  let stop: Stop
  let trip: Trip
  @Environment(\.openURL) private var openURL
  @ViewState private var apps: [String] = []
  var body: some View {
    HStack(spacing: 8) {
      ForEach(apps, id: \.self) { app in
        Button {
          Task { await ride(app) }
        } label: {
          HStack(spacing: 6) {
            ActionLine("car", 17)
            Text(app == "uber" ? "Uber" : "Lyft").font(.custom("Tupa-Strong", size: 14))
          }.frame(minHeight: 30)
        }.buttonStyle(.glass)
          .accessibilityLabel(app == "uber" ? "Ride there with Uber" : "Ride there with Lyft")
      }
    }.onAppear {
      apps = ["uber", "lyft"].filter {
        URL(string: "\($0)://").map(UIApplication.shared.canOpenURL) ?? false
      }
    }
  }

  private func ride(_ app: String) async {
    var point = stop.latitude.flatMap { lat in
      stop.longitude.map { CLLocationCoordinate2D(latitude: lat, longitude: $0) }
    }
    if point == nil { point = await StopLookup.coordinate(for: stop, in: trip) }
    guard let point else { return }
    var url = URLComponents()
    url.scheme = app
    let name = stop.title
    if app == "uber" {
      url.host = ""
      url.queryItems = [
        .init(name: "action", value: "setPickup"), .init(name: "pickup", value: "my_location"),
        .init(name: "dropoff[latitude]", value: "\(point.latitude)"),
        .init(name: "dropoff[longitude]", value: "\(point.longitude)"),
        .init(name: "dropoff[nickname]", value: name),
        .init(name: "dropoff[formatted_address]", value: stop.location),
      ]
    } else {
      url.host = "ridetype"
      url.queryItems = [
        .init(name: "id", value: "lyft"),
        .init(name: "destination[latitude]", value: "\(point.latitude)"),
        .init(name: "destination[longitude]", value: "\(point.longitude)"),
      ]
    }
    if let link = url.url { openURL(link) }
  }
}
