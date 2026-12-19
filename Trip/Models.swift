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
  var routeName: String { places.map(\.name).joined(separator: " → ") }
  var calendar: Calendar {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: timeZone) ?? .current
    return cal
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
