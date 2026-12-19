import Foundation

struct Profile: Codable, Equatable {
  var name = ""
  var emoji = "🐧"
  var photo: Data?
  var maps = "ask"
  var onboarded = false
  var settleCurrency: String?
}

struct Traveler: Codable, Identifiable, Equatable {
  var id = UUID.v7()
  var name: String
  var emoji = "🌿"
  var photo: Data?
}

struct Destination: Codable, Equatable, Identifiable {
  var id = UUID.v7()
  var name: String
  var detail = ""
  var country: String?
  var zone: String?
  var latitude: Double?
  var longitude: Double?
  var currency: String?
}

struct Trip: Codable, Identifiable, Equatable {
  var id = UUID.v7()
  var title: String
  var city: String
  var start: Date
  var end: Date
  var timeZone = TimeZone.current.identifier
  var latitude: Double?
  var longitude: Double?
  var cover: Data?
  var travelers: [Traveler] = []
  var items: [Stop] = []
  var ideas: [Stop] = []
  var expenses: [Expense] = []
  var currency = "USD"
  var unsplash: CoverPhoto?
  var scene: String?
  var undated: Bool?
  var settleCurrency: String?
  var rates: [String: RateQuote]?
  var destinations: [Destination]?
  var places: [Destination] {
    destinations
      ?? (city.isEmpty
        ? []
        : [
          Destination(
            id: id, name: city, zone: timeZone, latitude: latitude, longitude: longitude,
            currency: currency)
        ])
  }
  var greetingPlace: String { city.isEmpty ? title : Destination.compact(city) }
  var routeName: String { places.map(\.displayName).joined(separator: " → ") }
  var calendar: Calendar {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: timeZone) ?? .current
    return cal
  }
}

extension Trip {
  // The editor stores calendar days in the device's time zone until save.
  static func editorTitle(
    _ input: String, destinations: [Destination], start: Date, undated: Bool, now: Date = .now
  ) -> String {
    let custom = input.trimmingCharacters(in: .whitespacesAndNewlines)
    guard custom.isEmpty else { return custom }
    guard let first = destinations.first?.name.trimmingCharacters(in: .whitespacesAndNewlines),
      !first.isEmpty else { return "" }
    let year = String(Calendar(identifier: .gregorian).component(.year, from: undated ? now : start))
    return String(localized: "\(first) \(year)")
  }
}

struct Stop: Codable, Identifiable, Equatable {
  var id = UUID.v7()
  var title: String
  var date: Date
  var kind = "Activity"
  var location = ""
  var notes = ""
  var confirmation: String?
  var status = "Planned"
  var end: Date?
  var latitude: Double?
  var longitude: Double?
}

struct Expense: Codable, Identifiable, Equatable {
  var id = UUID.v7()
  var title: String
  var amount: Decimal
  var payer: UUID
  var participants: [UUID]
  var date = Date()
  var currency = "USD"
  var settlement: Bool?
  var shares: [String: Decimal]?
}

extension Destination {
  // Display only. Keep the original address for details, sharing and navigation.
  static func cardAddress(_ address: String) -> String {
    guard !address.contains("→") else { return address }
    let parts = compact(address).components(separatedBy: CharacterSet(charactersIn: ",，\n"))
      .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    guard let first = parts.first else { return "" }
    // A place name can precede the street. Don't treat a ZIP or unit as a street.
    let street =
      #"(?i)^\d+[a-z]?(?:[-–/]\d+)?\s+\S+|\b(?:st|street|rd|road|dr|drive|ave|avenue|way|blvd|boulevard|ln|lane|hwy|highway|plaza|pkwy|parkway|ct|court|terrace|cir|circle)\.?$"#
    if let i = parts.prefix(2).firstIndex(where: {
      $0.range(of: street, options: .regularExpression) != nil
    }) {
      var line = parts[i]
      if i + 1 < parts.count,
        parts[i + 1].range(
          of: #"(?i)^(?:#|(?:apt|unit|suite|ste|floor|fl|room)\b)"#, options: .regularExpression)
          != nil
      {
        line += ", " + parts[i + 1]
      }
      return line
    }
    if parts.count >= 3,
      parts.dropFirst().contains(where: {
        $0.range(of: #"^[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?$"#, options: .regularExpression) != nil
      })
    {
      return first
    }
    return compact(address)
  }

  // Locale is a display preference. Preserve the full address for maps and sharing.
  static func compact(
    _ address: String, home: String? = Locale.current.region?.identifier, subtitle: Bool = false
  ) -> String {
    guard let home else { return address }
    var names = [Locale.current, Locale(identifier: "en_US")].compactMap {
      $0.localizedString(forRegionCode: home)
    }
    if home == "US" { names += ["USA", "U.S.A.", "United States of America", "美国", "美國"] }
    if home == "GB" { names += ["UK", "U.K."] }
    let parts = address.components(separatedBy: CharacterSet(charactersIn: ",，"))
    guard let last = parts.last?.trimmingCharacters(in: .whitespacesAndNewlines),
      parts.count > 1 || subtitle,
      names.contains(where: { $0.localizedCaseInsensitiveCompare(last) == .orderedSame })
    else { return address }
    return parts.dropLast().joined(separator: ",").trimmingCharacters(in: .whitespacesAndNewlines)
  }
  var shortName: String { Self.compact(name) }
  var subtitle: String {
    let short = Self.compact(detail, subtitle: true)
    guard let country, country != Locale.current.region?.identifier,
      let label = Locale.current.localizedString(forRegionCode: country)
    else { return short }
    if short.localizedCaseInsensitiveContains(label)
      || short.localizedCaseInsensitiveContains(
        Locale(identifier: "en").localizedString(forRegionCode: country) ?? label)
      || name.localizedCaseInsensitiveContains(label)
    {
      return short
    }
    return short.isEmpty ? label : "\(short), \(label)"
  }
  var displayName: String {
    guard let country, country != Locale.current.region?.identifier,
      let label = Locale.current.localizedString(forRegionCode: country),
      !name.localizedCaseInsensitiveContains(label)
    else { return shortName }
    return "\(shortName), \(label)"
  }
}

enum GreetingSchedule {
  static func shouldPlay(last: Date?, now: Date, calendar: Calendar) -> Bool {
    guard let last else { return true }
    return !calendar.isDate(last, inSameDayAs: now)
  }
}
