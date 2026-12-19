import MapKit
import SwiftUI

struct PlaceSuggestion: Identifiable {
  var title: String
  var address: String
  var latitude: Double
  var longitude: Double
  var id: String { "\(latitude),\(longitude)" }
  var label: String { address.isEmpty ? title : address }
}

struct ActivityPlaces: View {
  let trip: Trip
  let input: String
  var addressMode = false
  let choose: (PlaceSuggestion) -> Void
  @ViewState private var results: [PlaceSuggestion] = []
  @ViewState private var searching = false
  @Environment(\.accessibilityReduceMotion) private var reduce
  private var term: String {
    let intent = ActivityIntent(input)
    return addressMode && !intent.generic
      ? input.trimmingCharacters(in: .whitespacesAndNewlines) : intent.name(near: trip.city)
  }
  var body: some View {
    VStack(spacing: 0) {
      if searching && results.isEmpty {
        ProgressView().controlSize(.small).frame(maxWidth: .infinity, minHeight: 36)
      }
      ForEach(results.prefix(addressMode ? 5 : 3)) { place in
        Button {
          choose(place)
        } label: {
          HStack(spacing: 10) {
            ActionLine("pin", 18).foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 2) {
              Text(place.title).font(.custom("Tupa-Strong", size: 16)).lineLimit(2)
              if !place.address.isEmpty {
                Text(Destination.compact(place.address)).font(.custom("Tupa-Text", size: 13))
                  .foregroundStyle(.secondary).lineLimit(2)
              }
            }
            Spacer()
            ActionLine("arrowRight", 15).foregroundStyle(.secondary)
          }.frame(minHeight: 46).padding(.vertical, 5).contentShape(Rectangle())
        }.buttonStyle(.plain)
      }
    }.padding(.horizontal, 10).animation(
      reduce ? nil : .smooth(duration: 0.27), value: results.map(\.id)
    )
    .task(id: term) { await lookup(term) }
  }

  @MainActor private func lookup(_ term: String) async {
    searching = false
    results = []
    guard term.count >= 2 else { return }
    let local = (trip.items + trip.ideas).compactMap { stop -> PlaceSuggestion? in
      guard let lat = stop.latitude, let lon = stop.longitude,
        stop.title.localizedCaseInsensitiveContains(term)
          || stop.location.localizedCaseInsensitiveContains(term)
      else { return nil }
      return PlaceSuggestion(
        title: stop.title, address: stop.location, latitude: lat, longitude: lon)
    }
    var ids = Set<String>()
    results = local.filter { ids.insert($0.id).inserted }
    do {
      try await Task.sleep(for: .milliseconds(350))
      searching = true
      let request = MKLocalSearch.Request()
      request.naturalLanguageQuery = term
      request.resultTypes = [.address, .pointOfInterest]
      if let lat = trip.latitude, let lon = trip.longitude {
        request.region = MKCoordinateRegion(
          center: .init(latitude: lat, longitude: lon), latitudinalMeters: 70000,
          longitudinalMeters: 70000)
      } else if !trip.city.isEmpty && !term.localizedCaseInsensitiveContains(trip.city) {
        request.naturalLanguageQuery = term + ", " + trip.city
      }
      let response = try await MKLocalSearch(request: request).start()
      try Task.checkCancellation()
      for item in response.mapItems {
        let coordinate = item.location.coordinate
        guard let name = item.name, !name.isEmpty, CLLocationCoordinate2DIsValid(coordinate) else {
          continue
        }
        if results.contains(where: { existing in
          existing.title.localizedCaseInsensitiveCompare(name) == .orderedSame
            && abs(existing.latitude - coordinate.latitude) < 0.002
            && abs(existing.longitude - coordinate.longitude) < 0.002
        }) {
          continue
        }
        let place = PlaceSuggestion(
          title: name, address: item.address?.fullAddress ?? "", latitude: coordinate.latitude,
          longitude: coordinate.longitude)
        if ids.insert(place.id).inserted { results.append(place) }
      }
    } catch { if Task.isCancelled { return } }
    searching = false
  }
}
