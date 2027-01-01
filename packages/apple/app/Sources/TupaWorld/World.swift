import Foundation
import Observation

/// Facts about the world outside a person's records. The shapes are those of
/// `packages/typescript/schemas/src/world.ts`.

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

/// Days that a forecast does not reach.
public struct WorldWeatherDays: Hashable, Codable, Sendable {
  public enum Kind: String, Codable, Sendable {
    case forecast
    /// How a day was.
    case measured
    /// What the last years brought at this time of the year. Never show it as a forecast.
    case usual
  }
  public struct Day: Hashable, Codable, Sendable {
    public let day: String
    public let high: Double
    public let low: Double
    public let condition: WeatherCondition
    public let kind: Kind
    public init(day: String, high: Double, low: Double, condition: WeatherCondition, kind: Kind) {
      (self.day, self.high, self.low, self.condition, self.kind) = (day, high, low, condition, kind)
    }
  }
  public let days: [Day]
}

/// One leg of a flight. Days and times are those of each airport.
public struct WorldFlight: Hashable, Codable, Sendable {
  public struct End: Hashable, Codable, Sendable {
    public let airport: String
    /// Such as `HND`.
    public let code: String?
    public let city: String?
    public let latitude: Double?
    public let longitude: Double?
    public let timeZone: String
    public let day: String
    public let time: String
    public let terminal: String?
  }
  public let number: String
  public let airline: String?
  public let from: End
  public let to: End
}
/// Several legs when one number has several that day. None when there is no such flight.
public struct WorldFlights: Hashable, Codable, Sendable {
  public let items: [WorldFlight]
  public let source: String
  public let sourceUrl: URL
  public init(items: [WorldFlight], source: String, sourceUrl: URL) {
    (self.items, self.source, self.sourceUrl) = (items, source, sourceUrl)
  }
}

/// A currency to know in another one, for the days from `start` to `end`.
public struct WorldRateNeed: Hashable, Sendable {
  public let from: String
  public let to: String
  public let start: String
  public let end: String
  public init(from: String, to: String, start: String, end: String) {
    (self.from, self.to, self.start, self.end) = (from, to, start, end)
  }
}

/// Looks things up through the person's own server. Everything here is optional to a screen: while
/// signed out, offline or on a server without a service, the answer is simply missing.
@MainActor @Observable public final class World {
  public typealias Request =
    @Sendable (
      _ path: String, _ method: String, _ body: Data?
    ) async throws -> Data
  private struct Services: Decodable {
    let photos: Bool, weather: Bool
    /// Older servers do not know these.
    let weatherDays: Bool?
    let landmarks: Bool?
    let rates: Bool?
    let flights: Bool?
  }
  private struct Sight: Decodable { let item: WorldLandmark? }
  private struct Found: Decodable { let items: [WorldPhoto] }
  private struct Rates: Codable {
    var start: String
    var end: String
    /// Banks add the rate of today later in the day, so an answer grows old.
    var asked: Date
    var days: [String: Double]
  }
  private struct RateAnswer: Decodable {
    struct Day: Decodable { let day: String, rate: Double }
    let days: [Day]
  }

  private var rates: [String: Rates]
  @ObservationIgnored private let memory: UserDefaults
  private static let ratesKey = "tupa.rates"

  /// Nil looks nothing up, as for samples.
  @ObservationIgnored private let request: Request?
  @ObservationIgnored private var services: Services?
  private var known: [String: (weather: WorldWeather, at: Date)] = [:]
  private var otherDays: [String: (days: [WorldWeatherDays.Day], at: Date)] = [:]
  /// Every day of a trip asks for the same, and all of them share one request.
  @ObservationIgnored private var asked: [String: Task<Bool, Never>] = [:]
  /// Kept until the app closes, also when there is nothing to say.
  @ObservationIgnored private var sights: [String: Task<WorldLandmark?, any Error>] = [:]
  private static let halfHour: TimeInterval = 30 * 60

  public init(_ request: Request? = nil, memory: UserDefaults = .standard) {
    (self.request, self.memory) = (request, memory)
    rates =
      memory.data(forKey: Self.ratesKey)
      .flatMap { try? JSONDecoder().decode([String: Rates].self, from: $0) } ?? [:]
  }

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

  /// Whether this server can search for photos.
  public func offersPhotos() async -> Bool {
    guard let request else { return false }
    return (try? await offers(\.photos, request)) == true
  }

  /// Whether this server can look up flights.
  public func offersFlights() async -> Bool {
    guard let request else { return false }
    if services == nil { _ = try? await offers(\.photos, request) }
    return services?.flights == true
  }
  /// The legs of a flight, such as `NH 106`, that leave on this day.
  public func flights(_ number: String, day: String) async throws -> WorldFlights {
    guard let request else { throw URLError(.notConnectedToInternet) }
    let data = try await request(
      "world/flights?" + Self.query(["number": number, "day": day]), "GET", nil)
    return try JSONDecoder().decode(WorldFlights.self, from: data)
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
  /// Asks again after half an hour. Returns false when it failed, which is worth another try soon.
  @discardableResult public func updateWeather(
    latitude: Double, longitude: Double, now: Date = .now
  ) async -> Bool {
    let key = "\(latitude),\(longitude)"
    if let last = known[key], now.timeIntervalSince(last.at) < Self.halfHour { return true }
    let query = Self.query(["latitude": String(latitude), "longitude": String(longitude)])
    return await once(key) { request in
      guard try await self.offers(\.weather, request) else { return }
      let data = try await request("world/weather?" + query, "GET", nil)
      self.known[key] = (try JSONDecoder().decode(WorldWeather.self, from: data), now)
    }
  }

  /// The forecast knows these days around today. The outermost depend on the time zone.
  private static let forecast = -6...14
  private static func away(_ day: String, now: Date) -> Int {
    let style = Date.ISO8601FormatStyle(timeZone: .gmt).year().month().day()
    guard let date = try? Date(day, strategy: style) else { return 0 }
    return Int((date.timeIntervalSince(now) / 86_400).rounded(.up))
  }
  /// The days that are asked for together with this one. The server answers for sixty at a time.
  private static func group(_ day: String, of days: [String]) -> (String, String) {
    let index = days.firstIndex(of: day) ?? 0
    let part = days[(index / 60 * 60)...].prefix(60)
    guard let first = part.first, let last = part.last, part.contains(day),
      away(last, now: .distantPast) - away(first, now: .distantPast) < 60
    else { return (day, day) }
    return (first, last)
  }
  private static func key(_ latitude: Double, _ longitude: Double, _ days: (String, String))
    -> String
  { "\(latitude),\(longitude)/\(days.0)/\(days.1)" }

  /// The weather of one day of a trip, however far away it is. `days` are all of them, in order.
  public func weather(
    on day: String, of days: [String], latitude: Double, longitude: Double, now: Date = .now
  ) -> WorldWeatherDays.Day? {
    if let near = weather(latitude: latitude, longitude: longitude, now: now)?.days
      .first(where: { $0.day == day })
    {
      return .init(
        day: day, high: near.high, low: near.low, condition: near.condition, kind: .forecast)
    }
    return otherDays[Self.key(latitude, longitude, Self.group(day, of: days))]?.days
      .first { $0.day == day }
  }
  /// Asks for days that the forecast does not reach. Returns false when it failed.
  @discardableResult public func updateWeather(
    on day: String, of days: [String], latitude: Double, longitude: Double, now: Date = .now
  ) async -> Bool {
    if Self.forecast.contains(Self.away(day, now: now)) { return true }
    let group = Self.group(day, of: days)
    let key = Self.key(latitude, longitude, group)
    if let last = otherDays[key], now.timeIntervalSince(last.at) < 48 * Self.halfHour {
      return true
    }
    let query = Self.query([
      "latitude": String(latitude), "longitude": String(longitude), "start": group.0,
      "end": group.1,
    ])
    return await once(key) { request in
      if self.services == nil { _ = try await self.offers(\.weather, request) }
      guard self.services?.weatherDays == true else { return }
      let data = try await request("world/weather/days?" + query, "GET", nil)
      self.otherDays[key] = (
        try JSONDecoder().decode(WorldWeatherDays.self, from: data).days, now
      )
    }
  }
  private func once(_ key: String, _ read: @escaping @MainActor (Request) async throws -> Void)
    async -> Bool
  {
    guard let request else { return true }
    if let running = asked[key] { return await running.value }
    let task = Task {
      do {
        try await read(request)
        return true
      } catch {
        return false
      }
    }
    asked[key] = task
    defer { asked[key] = nil }
    return await task.value
  }

  /// What one unit was worth on this day, or on the last day before it that has a rate.
  public func rate(from: String, to: String, on day: String) -> Double? {
    if from == to { return 1 }
    guard let days = rates[from + "/" + to]?.days else { return nil }
    return (days.keys.filter { $0 <= day }.max() ?? days.keys.min()).flatMap { days[$0] }
  }
  /// Reads the rates that are missing. What was read once also works without a connection.
  public func updateRates(_ needs: [WorldRateNeed], now: Date = .now) async {
    let today = Self.day(now)
    for need in needs where need.from != need.to {
      // Banks rest for some days, so begin before the first one. Nobody knows the days to come.
      let end = min(need.end, today)
      let start = Self.day(Self.date(min(need.start, end)).addingTimeInterval(-8 * 86_400))
      let key = need.from + "/" + need.to
      if let have = rates[key], have.start <= start, have.end >= end,
        have.end > end || now.timeIntervalSince(have.asked) < 6 * 3600
      {
        continue
      }
      let query = Self.query(["from": need.from, "to": need.to, "start": start, "end": end])
      guard let request, (try? await offers(\.photos, request)) != nil, services?.rates == true,
        let data = try? await request("world/rates?" + query, "GET", nil),
        let days = (try? JSONDecoder().decode(RateAnswer.self, from: data))?.days, !days.isEmpty
      else { continue }
      rates[key] = Rates(
        start: start, end: end, asked: now,
        days: Dictionary(days.map { ($0.day, $0.rate) }) { $1 })
      memory.set(try? JSONEncoder().encode(rates), forKey: Self.ratesKey)
    }
  }
  private static func day(_ date: Date) -> String {
    date.formatted(.iso8601.year().month().day())
  }
  private static func date(_ day: String) -> Date {
    (try? Date(day, strategy: .iso8601.year().month().day())) ?? .now
  }
}

/// From -1, freezing, to 1, very hot. From 18 to 25 degrees is neither.
public func warmth(_ celsius: Double) -> Double {
  if celsius < 18 { return -min(1, (18 - celsius) / 16) }
  if celsius >= 26 { return min(1, (celsius - 22) / 10) }
  return 0
}

/// In the unit that a person chose for all of their apps, see `Preferences.usesFahrenheit`.
public func degreesText(_ celsius: Double, fahrenheit: Bool) -> String {
  let value = Int((fahrenheit ? celsius * 9 / 5 + 32 : celsius).rounded())
  return (value < 0 ? "−" : "") + "\(abs(value))°"
}
