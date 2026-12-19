import Foundation

struct Profile: Codable, Equatable {
  var name = ""
  var emoji = "🐧"
  var photo: Data?
  var maps = "ask"
  var onboarded = false
  var settleCurrency: String?
  /// The photo in iCloud, by hash; kept while the photo itself is still on its way.
  var photoFile: String?
}

struct Traveler: Codable, Identifiable, Equatable {
  var id = UUID.v7()
  var name: String
  var emoji = "🌿"
  var photo: Data?
  var photoFile: String?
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
  /// The cover in iCloud, by hash; kept while the photo itself is still on its way.
  var coverFile: String?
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
  /// Flights and transport: the airline or operator, the flight or service number, the seat.
  var carrier: String?
  var number: String?
  var seat: String?
  /// What it costs in total, as booked.
  var price: Decimal?
  var priceCurrency: String?
  /// Who the booking is with, its room type, and a link to it.
  var provider: String?
  var room: String?
  var link: String?
  /// The travelers it is for; nil when it is for everyone.
  var who: [UUID]?
}

extension Trip {
  /// The traveler who is the person using the app, matched by name.
  func me(_ profile: Profile) -> Traveler? {
    let name = profile.name.trimmingCharacters(in: .whitespaces)
    guard !name.isEmpty else { return nil }
    return travelers.first { $0.name.localizedCaseInsensitiveCompare(name) == .orderedSame }
  }
  /// The travelers a plan is for, when it is not for everyone.
  func people(_ stop: Stop) -> [Traveler]? {
    guard let who = stop.who, !who.isEmpty else { return nil }
    let people = travelers.filter { who.contains($0.id) }
    return people.isEmpty || people.count == travelers.count ? nil : people
  }
  func isMine(_ stop: Stop, _ profile: Profile) -> Bool {
    guard let people = people(stop), let me = me(profile) else { return true }
    return people.contains { $0.id == me.id }
  }
}

extension Stop {
  var isTravel: Bool { ["flight", "transport"].contains(kind.lowercased()) }
  /// "NH 106 · Seat 12A", for a flight or train.
  var travelLine: String? {
    let parts = [number ?? carrier, seat.map { String(localized: "Seat \($0)") }].compactMap { $0 }
    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }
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

/// Kinds and statuses are stored in English; these are their names on screen.
enum Wording {
  static func kind(_ raw: String) -> String {
    switch raw.lowercased() {
    case "flight": String(localized: "Flight")
    case "restaurant", "food": String(localized: "Restaurant")
    case "activity": String(localized: "Activity")
    case "lodging": String(localized: "Lodging")
    case "expense": String(localized: "Expense")
    case "idea": String(localized: "Idea")
    case "transport": String(localized: "Transport")
    case "note": String(localized: "Note")
    default: raw
    }
  }

  static func status(_ raw: String) -> String {
    switch raw.lowercased() {
    case "planned": String(localized: "Planned")
    case "booked": String(localized: "Booked")
    case "maybe": String(localized: "Maybe")
    default: raw.capitalized
    }
  }
}
