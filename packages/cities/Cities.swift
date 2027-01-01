import Foundation

/// A city, in the words of the reader.
public struct City: Hashable, Sendable {
  public let name: String
  /// Region and country. A whole country has none.
  public let detail: String?
  public let timeZone: String
  public let latitude: Double
  public let longitude: Double
}

/// Between two points of the earth, in kilometers.
public func kilometers(
  _ a: (latitude: Double, longitude: Double), _ b: (latitude: Double, longitude: Double)
) -> Double {
  let rad = Double.pi / 180
  func half(_ x: Double) -> Double { let sine = sin(x / 2); return sine * sine }
  let h =
    half((b.latitude - a.latitude) * rad)
    + cos(a.latitude * rad) * cos(b.latitude * rad) * half((b.longitude - a.longitude) * rad)
  return 12_742 * asin(min(1, h).squareRoot())
}

/// The cities of the world on this device, so that nobody else learns where someone has been.
/// `cities.ts` in `app-web` does the same on the web.
public final class Cities: Sendable {
  private struct Row: Sendable {
    let name: String
    let chinese: [Substring]
    let country: String
    let region: String
    let latitude: Double
    let longitude: Double
    let zone: Int
    /// What is compared with typed text.
    let keys: [String]
  }
  private struct Head: Decodable {
    let zones: [String]
    let currencies: [String: String]
  }
  /// The largest first.
  private let rows: [Row]
  private let zones: [String]
  private let countries: [String]

  private static let loading = Task.detached(priority: .userInitiated) { Cities() }
  /// Reads the list once, away from the screen.
  public static func load() async -> Cities? { await loading.value }

  init?() {
    guard let file = Bundle.module.url(forResource: "cities", withExtension: "txt"),
      let text = try? String(contentsOf: file, encoding: .utf8)
    else { return nil }
    let lines = text.split(separator: "\n")
    guard let first = lines.first,
      let head = try? JSONDecoder().decode(Head.self, from: Data(first.utf8))
    else { return nil }
    zones = head.zones
    countries = head.currencies.keys.sorted()
    rows = lines.dropFirst().compactMap { line in
      let parts = line.split(separator: "\t", omittingEmptySubsequences: false)
      guard parts.count >= 6, let latitude = Double(parts[3]), let longitude = Double(parts[4]),
        let zone = Int(parts[5]), head.zones.indices.contains(zone)
      else { return nil }
      let chinese = parts.count > 6 ? parts[6].split(separator: "/") : []
      return Row(
        name: String(parts[0]), chinese: chinese, country: String(parts[1]),
        region: String(parts[2]), latitude: latitude, longitude: longitude, zone: zone,
        keys: [fold(parts[0])] + chinese.map(String.init))
    }
  }

  private func city(_ row: Row, _ language: String) -> City {
    let country = countryName(row.country, language)
    return City(
      name: language == "zh-Hans" ? row.chinese.first.map(String.init) ?? row.name : row.name,
      detail: [row.region, country].filter { !$0.isEmpty }.joined(separator: ", "),
      timeZone: zones[row.zone], latitude: row.latitude, longitude: row.longitude)
  }

  /// Countries and cities whose names begin with this text, the best known first.
  public func search(_ text: String, language: String, limit: Int = 6) -> [City] {
    // "Kyoto, Japan" looks for Kyoto and keeps those in Japan.
    let parts = text.split(omittingEmptySubsequences: false) { ",，、".contains($0) }.map(fold)
    let first = parts[0]
    guard first.count >= (first.contains(/\p{Han}/) ? 1 : 2) else { return [] }
    let within = parts.dropFirst().filter { !$0.isEmpty }
    func isInside(_ row: Row) -> Bool {
      within.allSatisfy { part in
        [
          row.region.lowercased(), row.country.lowercased(),
          fold(countryName(row.country, "en")), fold(countryName(row.country, language)),
        ].contains { $0.hasPrefix(part) }
      }
    }
    var (exact, begins, contains): ([Row], [Row], [Row]) = ([], [], [])
    for row in rows {
      var fit = 0
      for key in row.keys {
        if key == first {
          fit = 3
        } else if key.hasPrefix(first) {
          fit = max(fit, 2)
        } else if fit == 0, key.contains(" " + first) || key.contains("-" + first) {
          fit = 1
        }
      }
      guard fit > 0, isInside(row) else { continue }
      switch fit {
      case 3: exact.append(row)
      case 2: begins.append(row)
      default: contains.append(row)
      }
      if exact.count + begins.count > 60 { break }
    }
    let whole = within.isEmpty ? countries(first, language) : []
    // The largest exact match goes first. A tiny namesake elsewhere does not beat a famous city.
    let found = Array(exact.prefix(2)) + begins + Array(exact.dropFirst(2)) + contains
    return Array((whole + found.prefix(limit).map { city($0, language) }).prefix(limit))
  }

  /// People also travel to a whole country. Its largest city stands in for its time and position.
  private func countries(_ text: String, _ language: String) -> [City] {
    var found: [City] = []
    for country in countries where found.count < 2 {
      let name = countryName(country, language)
      let fits = [name, countryName(country, "en")].contains { one in
        let key = fold(one)
        return key == text || (text.count > 2 && key.hasPrefix(text))
      }
      guard fits, let row = rows.first(where: { $0.country == country }) else { continue }
      found.append(
        City(
          name: name, detail: nil, timeZone: zones[row.zone], latitude: row.latitude,
          longitude: row.longitude))
    }
    return found
  }

  /// This many of the largest cities have over a million people.
  private static let famous = 500
  /// How far such a city goes from its middle, in kilometers.
  private static let reach = 10.0

  /// What people would call the city of a point. The list also holds the districts of large cities,
  /// and someone who was in Mitte says Berlin.
  public func around(latitude: Double, longitude: Double, language: String) -> City? {
    let known = rows.prefix(Self.famous).first {
      // Most are ruled out without any trigonometry.
      abs($0.latitude - latitude) < 0.2
        && kilometers((latitude, longitude), ($0.latitude, $0.longitude)) < Self.reach
    }
    if let known { return city(known, language) }
    let narrow = cos(latitude * .pi / 180)
    var (best, least): (Row?, Double) = (nil, .infinity)
    for row in rows {
      let north = row.latitude - latitude
      if north * north >= least { continue }
      var east = abs(row.longitude - longitude)
      if east > 180 { east = 360 - east }
      let away = north * north + (east * narrow) * (east * narrow)
      if away < least { (best, least) = (row, away) }
    }
    return best.map { city($0, language) }
  }
}

private func fold(_ text: some StringProtocol) -> String {
  text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
    .replacing(/[’']/, with: "").trimmingCharacters(in: .whitespaces)
}

private func countryName(_ code: String, _ language: String) -> String {
  Locale(identifier: language).localizedString(forRegionCode: code) ?? code
}
