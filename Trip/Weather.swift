import Combine
import Foundation
import Observation

enum TripWeatherCondition: String, Codable {
  case clear, partlyCloudy, cloudy, fog, haze, windy, drizzle, rain, thunder, snow, sleet

  var symbol: String {
    switch self {
    case .clear: "sun.max.fill"
    case .partlyCloudy: "cloud.sun.fill"
    case .cloudy: "cloud.fill"
    case .fog, .haze: "cloud.fog.fill"
    case .windy: "wind"
    case .drizzle: "cloud.drizzle.fill"
    case .rain: "cloud.rain.fill"
    case .thunder: "cloud.bolt.rain.fill"
    case .snow, .sleet: "cloud.snow.fill"
    }
  }

  var words: String {
    switch self {
    case .clear: String(localized: "Clear")
    case .partlyCloudy: String(localized: "Partly cloudy")
    case .cloudy: String(localized: "Cloudy")
    case .fog: String(localized: "Fog")
    case .haze: String(localized: "Hazy")
    case .windy: String(localized: "Windy")
    case .drizzle: String(localized: "Drizzle")
    case .rain: String(localized: "Rain")
    case .thunder: String(localized: "Thunderstorms")
    case .snow: String(localized: "Snow")
    case .sleet: String(localized: "Sleet")
    }
  }
}

struct TripForecastDay: Decodable, Identifiable {
  var date: String
  var high: Double
  var low: Double
  var condition: TripWeatherCondition
  var id: String { date }
}

struct TripWeatherResponse: Decodable {
  var source: String
  var attribution: URL?
  var now: Current?
  var days: [TripForecastDay]

  struct Current: Decodable {
    var temp: Double
    var condition: TripWeatherCondition
    var daylight: Bool
  }
}

@MainActor
final class TripWeatherModel: ObservableObject {
  @Published var days: [TripForecastDay] = []
  @Published var current: TripWeatherResponse.Current?
  @Published var attribution: URL?

  /// Configure the same deployment endpoint used by the web app with TUPA_WEATHER_ORIGIN.
  func load(for trip: Trip) async {
    guard let lat = trip.latitude, let lng = trip.longitude,
      let origin = Bundle.main.object(forInfoDictionaryKey: "TUPA_WEATHER_ORIGIN") as? String,
      !origin.isEmpty
    else { return }
    var parts = URLComponents(
      string: origin.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/at")
    parts?.queryItems = [
      URLQueryItem(name: "lat", value: String(format: "%.2f", lat)),
      URLQueryItem(name: "lng", value: String(format: "%.2f", lng)),
      URLQueryItem(name: "tz", value: trip.timeZone),
    ]
    guard let url = parts?.url else { return }
    do {
      var request = URLRequest(url: url)
      request.timeoutInterval = 8
      let (data, response) = try await URLSession.shared.data(for: request)
      guard (response as? HTTPURLResponse)?.statusCode == 200 else { return }
      let result = try JSONDecoder().decode(TripWeatherResponse.self, from: data)
      days = result.days
      current = result.now
      if result.source == "apple", result.attribution?.scheme == "https" {
        attribution = result.attribution
      }
    } catch { /* Weather is an enhancement; the local plan remains available. */  }
  }

  static func temperature(_ celsius: Double) -> String {
    let fahrenheit = Locale.current.measurementSystem == .us
    let value = fahrenheit ? celsius * 9 / 5 + 32 : celsius
    return "\(Int(value.rounded()))°\(fahrenheit ? "F" : "C")"
  }
}
