#if os(iOS)
  import MapKit
  import SwiftUI
  import TupaTokens
  import TupaUI

  /// Somewhere that the map of the phone knows.
  public struct FoundPlace: Hashable, Sendable {
    public let name: String
    /// The address or region, in one line.
    public let detail: String?
    public let latitude: Double
    public let longitude: Double
    /// Two letters, such as `JP`.
    public let country: String?
    public let timeZone: String?
    public var currency: String? {
      country.flatMap { Locale(identifier: "und_" + $0).currency?.identifier }
    }
  }

  /// Suggests places while someone types. It needs no server, and finds nothing without a
  /// connection. What was typed always counts too.
  @MainActor @Observable public final class PlaceSearch: NSObject {
    public enum Kind {
      /// Cities, regions and countries.
      case destination
      /// Hotels, restaurants, sights and addresses near a point.
      case spot(latitude: Double?, longitude: Double?)
    }
    public struct Item: Identifiable {
      public var id: String { title + "/" + detail }
      public let title: String
      public let detail: String
      fileprivate let completion: MKLocalSearchCompletion
    }
    public private(set) var items: [Item] = []
    @ObservationIgnored private let completer = MKLocalSearchCompleter()

    public init(_ kind: Kind) {
      super.init()
      completer.delegate = self
      switch kind {
      case .destination:
        completer.resultTypes = .address
        completer.addressFilter = MKAddressFilter(
          including: [.locality, .administrativeArea, .country])
      case .spot(let latitude, let longitude):
        completer.resultTypes = [.pointOfInterest, .address]
        if let latitude, let longitude {
          completer.region = MKCoordinateRegion(
            center: .init(latitude: latitude, longitude: longitude), latitudinalMeters: 60_000,
            longitudinalMeters: 60_000)
        }
      }
    }

    public func look(for text: String) {
      let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
      if text.isEmpty {
        completer.cancel()
        items = []
      } else if completer.queryFragment != text {
        completer.queryFragment = text
      }
    }

    fileprivate func update() {
      items = completer.results.prefix(5).map {
        Item(title: $0.title, detail: $0.subtitle, completion: $0)
      }
    }

    public func find(_ item: Item) async -> FoundPlace? {
      let search = MKLocalSearch(request: .init(completion: item.completion))
      guard let found = try? await search.start().mapItems.first else { return nil }
      let point = found.location.coordinate
      return FoundPlace(
        name: item.title, detail: item.detail.isEmpty ? nil : item.detail,
        latitude: point.latitude, longitude: point.longitude,
        country: found.addressRepresentations?.region?.identifier,
        timeZone: found.timeZone?.identifier)
    }

    /// The place that has exactly this name, for a trip that is called after where it goes.
    public static func named(_ name: String) async -> FoundPlace? {
      let request = MKLocalSearch.Request()
      request.naturalLanguageQuery = name
      request.resultTypes = .address
      guard let items = try? await MKLocalSearch(request: request).start().mapItems,
        let found = items.first(where: {
          $0.name?.localizedCaseInsensitiveCompare(name) == .orderedSame
        })
      else { return nil }
      let point = found.location.coordinate
      return FoundPlace(
        name: found.name ?? name, detail: found.addressRepresentations?.regionName,
        latitude: point.latitude, longitude: point.longitude,
        country: found.addressRepresentations?.region?.identifier,
        timeZone: found.timeZone?.identifier)
    }

    /// Where a place is that someone only wrote down, such as "Kyoto, Japan". Santiago and San Diego
    /// have the same name in Chinese, so what else is known must fit. Rather none than another.
    public static func position(of words: String, country: String?, timeZone: TimeZone?) async
      -> (latitude: Double, longitude: Double)?
    {
      let request = MKLocalSearch.Request()
      request.naturalLanguageQuery = words
      request.resultTypes = .address
      let found = try? await MKLocalSearch(request: request).start().mapItems.first {
        let region = $0.addressRepresentations?.region?.identifier
        if let country, let region, country != region { return false }
        guard let timeZone, let other = $0.timeZone else { return true }
        return timeZone.secondsFromGMT() == other.secondsFromGMT()
      }
      return found.map { ($0.location.coordinate.latitude, $0.location.coordinate.longitude) }
    }

    /// Where something with this name is, at most a day trip away from a point. `fits` looks at the
    /// name of what was found. It throws without a connection.
    public static func spot(
      _ name: String, latitude: Double, longitude: Double, fits: (String) -> Bool = { _ in true }
    ) async throws -> (latitude: Double, longitude: Double)? {
      let center = CLLocation(latitude: latitude, longitude: longitude)
      let request = MKLocalSearch.Request()
      request.naturalLanguageQuery = name
      request.region = MKCoordinateRegion(
        center: center.coordinate, latitudinalMeters: 80_000, longitudinalMeters: 80_000)
      request.regionPriority = .required
      do {
        let found = try await MKLocalSearch(request: request).start().mapItems.first {
          $0.location.distance(from: center) < 80_000 && fits($0.name ?? "")
        }
        return found.map { ($0.location.coordinate.latitude, $0.location.coordinate.longitude) }
      } catch let error as MKError where error.code == .placemarkNotFound {
        return nil
      }
    }

    /// Photo services know places best by their English name.
    public static func englishName(latitude: Double, longitude: Double) async -> String? {
      let request = MKReverseGeocodingRequest(
        location: CLLocation(latitude: latitude, longitude: longitude))
      request?.preferredLocale = Locale(identifier: "en")
      guard let place = try? await request?.mapItems.first?.addressRepresentations else {
        return nil
      }
      let words = [place.cityName, place.regionName].compactMap(\.self)
      return words.isEmpty ? nil : words.joined(separator: " ")
    }
  }

  extension PlaceSearch: MKLocalSearchCompleterDelegate {
    nonisolated public func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
      MainActor.assumeIsolated { update() }
    }
    nonisolated public func completer(
      _ completer: MKLocalSearchCompleter, didFailWithError error: any Error
    ) {
      MainActor.assumeIsolated { items = [] }
    }
  }

  /// The suggestions below a field in a form.
  public struct PlaceRows: View {
    let search: PlaceSearch
    let choose: (PlaceSearch.Item) -> Void
    public init(_ search: PlaceSearch, choose: @escaping (PlaceSearch.Item) -> Void) {
      (self.search, self.choose) = (search, choose)
    }
    public var body: some View {
      ForEach(search.items) { item in
        Button {
          choose(item)
        } label: {
          HStack(spacing: 12) {
            TupaIconView(.pin).frame(width: 22)
            VStack(alignment: .leading, spacing: 1) {
              Text(item.title).font(tupaFont(17, .semibold))
              if !item.detail.isEmpty {
                Text(item.detail).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
              }
            }
            .lineLimit(1)
          }
        }
        .buttonStyle(RowButton())
      }
    }
  }
#endif
