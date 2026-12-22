import Foundation
import Observation

/// Facts about the world outside a person's records. The shapes are those of
/// `packages/schemas/src/world.ts`.

/// A photo and whom to thank for it. Keep it with the record that shows it, so that it is searched
/// for only once.
public struct WorldPhoto: Hashable, Codable, Sendable, Identifiable {
  public let id: String
  public let url: URL
  public let width: Int
  public let height: Int
  /// Stands in while the picture loads.
  public let color: String
  public let alt: String?
  public let author: String
  public let authorUrl: URL
  public let source: String
  public let sourceUrl: URL

  /// An address for a picture of this width. The source keeps its own parameters, which count views.
  public func address(width: Int) -> URL {
    guard url.host() == "images.unsplash.com",
      var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
    else { return url }
    let size = ["w": String(width), "q": "75", "fm": "jpg", "fit": "max"]
    parts.queryItems =
      (parts.queryItems ?? []).filter { size[$0.name] == nil }
      + size.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
    return parts.url ?? url
  }
}

extension [WorldPhoto] {
  /// The best match that also fills a wide window. A tall screen can cut any photo to size.
  public var widest: WorldPhoto? { first { $0.width >= $0.height } ?? first }
}

/// What a sight looks like and a few lines about it.
public struct WorldLandmark: Hashable, Codable, Sendable {
  public struct Photo: Hashable, Codable, Sendable {
    public let url: URL
    public let smallUrl: URL
    public let width: Int
    public let height: Int
    public let author: String
    public let license: String
    public let licenseUrl: URL
    public let sourceUrl: URL
  }
  public struct Summary: Hashable, Codable, Sendable {
    public let text: String
    public let url: URL
  }
  public let photo: Photo?
  public let summary: Summary?
}

public enum WeatherCondition: String, Codable, Sendable {
  case clear, cloudy, fog, drizzle, rain, snow, thunder
  case partlyCloudy = "partly-cloudy"
}

/// Temperatures are in degrees Celsius.
public struct WorldWeather: Hashable, Codable, Sendable {
  public struct Now: Hashable, Codable, Sendable {
    public let temperature: Double
    public let condition: WeatherCondition
    public let daylight: Bool
    public init(temperature: Double, condition: WeatherCondition, daylight: Bool) {
      (self.temperature, self.condition, self.daylight) = (temperature, condition, daylight)
    }
  }
  public struct Day: Hashable, Codable, Sendable {
    public let day: String
    public let high: Double
    public let low: Double
    public let condition: WeatherCondition
    public init(day: String, high: Double, low: Double, condition: WeatherCondition) {
      (self.day, self.high, self.low, self.condition) = (day, high, low, condition)
    }
  }
  public let now: Now
  /// Days of the place itself.
  public let days: [Day]
  public init(now: Now, days: [Day] = []) { (self.now, self.days) = (now, days) }
}

/// Looks things up through the person's own server. Everything here is optional to a screen: while
/// signed out, offline or on a server without a service, the answer is simply missing.
@MainActor @Observable public final class World {
  public typealias Request = @Sendable (
    _ path: String, _ method: String, _ body: Data?
  ) async throws -> Data
  private struct Services: Decodable {
    let photos: Bool, weather: Bool
    /// Older servers do not know it.
    let landmarks: Bool?
  }
  private struct Sight: Decodable { let item: WorldLandmark? }
  private struct Found: Decodable { let items: [WorldPhoto] }

  /// Nil looks nothing up, as for samples.
  @ObservationIgnored private let request: Request?
  @ObservationIgnored private var services: Services?
  private var known: [String: (weather: WorldWeather, at: Date)] = [:]
  /// Kept until the app closes, also when there is nothing to say.
  @ObservationIgnored private var sights: [String: Task<WorldLandmark?, any Error>] = [:]
  private static let halfHour: TimeInterval = 30 * 60

  public init(_ request: Request? = nil) { self.request = request }

  private func offers(_ service: KeyPath<Services, Bool>, _ request: Request) async throws -> Bool {
    if services == nil {
      services = try JSONDecoder().decode(
        Services.self, from: try await request("world", "GET", nil))
    }
    return services?[keyPath: service] ?? false
  }
  private static func query(_ values: [String: String]) -> String {
    // A plus sign means a space to the server, so it is escaped too.
    let plain = CharacterSet.alphanumerics.union(.init(charactersIn: "-._~"))
    return values.sorted { $0.key < $1.key }.map {
      $0.key + "=" + ($0.value.addingPercentEncoding(withAllowedCharacters: plain) ?? "")
    }.joined(separator: "&")
  }

  /// Photo services know places best by their English name.
  public func photos(of place: String) async -> [WorldPhoto] {
    let place = place.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let request, !place.isEmpty, (try? await offers(\.photos, request)) == true,
      let data = try? await request("world/photos?" + Self.query(["q": place]), "GET", nil)
    else { return [] }
    return (try? JSONDecoder().decode(Found.self, from: data))?.items ?? []
  }

  /// Tells the source of the photo that someone kept it.
  public func use(_ photo: WorldPhoto) {
    guard let request, let body = try? JSONEncoder().encode(["id": photo.id]) else { return }
    Task { _ = try? await request("world/photos/used", "POST", body) }
  }

  /// A sight by its name and position. Nil when nothing nearby has this name.
  public func landmark(
    _ name: String, latitude: Double, longitude: Double, language: String
  ) async -> WorldLandmark? {
    guard let request else { return nil }
    let query = Self.query([
      "name": name, "latitude": String(latitude), "longitude": String(longitude),
      "language": language,
    ])
    let task =
      sights[query]
      ?? Task {
        if services == nil { _ = try await offers(\.photos, request) }
        guard services?.landmarks == true else { return nil }
        let data = try await request("world/landmark?" + query, "GET", nil)
        return try JSONDecoder().decode(Sight.self, from: data).item
      }
    sights[query] = task
    do {
      return try await task.value
    } catch {
      sights[query] = nil
      return nil
    }
  }

  /// What is known now. What the sky did hours ago says nothing about now.
  public func weather(latitude: Double, longitude: Double, now: Date = .now) -> WorldWeather? {
    known["\(latitude),\(longitude)"].flatMap {
      now.timeIntervalSince($0.at) < 3 * Self.halfHour ? $0.weather : nil
    }
  }
  /// Asks again after half an hour.
  public func updateWeather(latitude: Double, longitude: Double, now: Date = .now) async {
    let key = "\(latitude),\(longitude)"
    if let last = known[key], now.timeIntervalSince(last.at) < Self.halfHour { return }
    let query = Self.query(["latitude": String(latitude), "longitude": String(longitude)])
    guard let request, (try? await offers(\.weather, request)) == true,
      let data = try? await request("world/weather?" + query, "GET", nil),
      let weather = try? JSONDecoder().decode(WorldWeather.self, from: data)
    else { return }
    known[key] = (weather, now)
  }
}

/// From -1, freezing, to 1, very hot. From 18 to 25 degrees is neither.
public func warmth(_ celsius: Double) -> Double {
  if celsius < 18 { return -min(1, (18 - celsius) / 16) }
  if celsius >= 26 { return min(1, (celsius - 22) / 10) }
  return 0
}

/// In the unit that people of this region think in.
public func degreesText(_ celsius: Double, region: String? = Locale.current.region?.identifier)
  -> String
{
  degreesText(celsius, fahrenheit: ["US", "LR", "KY", "BS", "PW", "FM", "MH"].contains(region ?? ""))
}

/// In the unit that a person chose for all of their apps, see `Preferences.usesFahrenheit`.
public func degreesText(_ celsius: Double, fahrenheit: Bool) -> String {
  let value = Int((fahrenheit ? celsius * 9 / 5 + 32 : celsius).rounded())
  return (value < 0 ? "−" : "") + "\(abs(value))°"
}
