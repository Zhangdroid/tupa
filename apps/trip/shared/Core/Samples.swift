import Foundation
import Synchronization
import TupaRecords
import TupaWorld

private struct Sample: Decodable {
  struct Plan: Decodable {
    let day: Int
    let time: String?
    let endTime: String?
    let kind: StopKind
    let title: String
    let place: String?
    let notes: String?
    let address: String?
    let latitude: Double?
    let longitude: Double?
    let number: String?
    let seat: String?
    let confirmation: String?
    let status: StopStatus?
    let link: String?
    let timeZone: String?
    let endTimeZone: String?
    /// How long a stay lasts.
    let nights: Int?
    /// Positions in `people`.
    let who: [Int]?
  }
  struct Idea: Codable {
    let kind: StopKind
    let name: String
    let notes: String?
    let location: Location?
  }
  struct Location: Codable {
    let lat: Double
    let lng: Double
  }
  struct Item: Codable {
    let title: String
    let done: Bool
  }
  struct Bill: Decodable {
    let day: Int
    let title: String
    let minor: Int
    let payer: Int
    let sharedBy: [Int]
  }
  let title: String
  let destination: String
  let scene: SceneChoice
  let photo: WorldPhoto?
  /// The rest of the first destination, which a person would pick from the suggestions.
  let place: TripDestination
  /// Where the trip goes after that.
  let more: [TripDestination]?
  let timeZone: String
  let currency: String
  let budgetMinor: Int?
  /// Days from today. Missing leaves the trip without dates.
  let starts: Int?
  let length: Int?
  let people: [String]
  let plans: [Plan]?
  let ideas: [Idea]?
  let tasks: [Item]?
  let purchases: [Bill]?
}

extension Sample.Plan {
  func input(from first: Day, people: [String]) -> StopInput {
    var details = StopDetails()
    details.address = address
    details.latitude = latitude
    details.longitude = longitude
    details.number = number
    details.seat = seat
    details.confirmation = confirmation
    details.status = status
    details.link = link
    details.people = who?.map { people[$0] }
    var input = StopInput(
      title: title, kind: kind, day: first.adding(day), time: time, endTime: endTime,
      endDay: nights.map { first.adding(day + $0) }, place: place, notes: notes, details: details)
    input.timeZone = timeZone.flatMap(TimeZone.init(identifier:))
    input.endTimeZone = endTimeZone.flatMap(TimeZone.init(identifier:))
    return input
  }
}

extension RecordStore {
  /// Fills an empty store with example trips around today's date.
  public func addSamples(language: String, now: Date = .now) throws {
    let samples: [Sample] = decodeResource("samples.\(language)")
    for sample in samples {
      let zone = TimeZone(identifier: sample.timeZone)!
      let first = sample.starts.map { now.day(in: zone).adding($0) }
      var details = TripDetails()
      details.destination = sample.destination
      details.destinations = ([sample.place] + (sample.more ?? [])).map {
        var place = $0
        (place.timeZone, place.currency) = (sample.timeZone, sample.currency)
        return place
      }
      details.timeZone = sample.timeZone
      details.currency = sample.currency
      details.budgetMinor = sample.budgetMinor
      details.startDay = first
      details.endDay = first?.adding((sample.length ?? 1) - 1)
      var input = TripInput(
        title: sample.title, details: details, scene: sample.scene, photo: sample.photo)
      input.sample = true
      let (_, id) = try createTrip(input, people: sample.people)
      let trip = TripPlan(id, in: records, now: now)!.trip
      if let first {
        for plan in sample.plans ?? [] {
          try saveStop(plan.input(from: first, people: trip.people.map(\.id)), in: trip)
        }
      }
      try write(
        trip.zoneId,
        (sample.ideas ?? []).map {
          .create(type: "tupa.place", try JSON(encoding: $0).object!)
        }
          + (sample.tasks ?? []).map {
            .create(type: "tupa.task", try JSON(encoding: $0).object!)
          })
      for bill in sample.purchases ?? [] {
        try saveExpense(
          ExpenseInput(
            title: bill.title, minor: bill.minor, currency: sample.currency,
            day: first!.adding(bill.day), payer: trip.people[bill.payer].id,
            sharedBy: bill.sharedBy.map { trip.people[$0].id }), in: trip)
      }
    }
  }
}

/// What is known of a sight in the samples, which look nothing up.
public func sampleSight(_ title: String, language: String) -> WorldLandmark? {
  sights.withLock { known in
    if known[language] == nil { known[language] = decodeResource("sights.\(language)") }
    return known[language]?[title]
  }
}
private let sights = Mutex<[String: [String: WorldLandmark]]>([:])

/// Made-up weather of any day. Days that no forecast reaches say what is usual.
public func sampleDay(_ day: Day, country: String?, now: Date = .now) -> WorldWeatherDays.Day? {
  guard let weather = sampleWeather(country: country, now: now) else { return nil }
  if let near = weather.days.first(where: { $0.day == day }) {
    return .init(
      day: day, high: near.high, low: near.low, condition: near.condition, kind: .forecast)
  }
  let past = day < now.day(in: .gmt)
  // It changes a little from day to day.
  let turn = (Int(day.suffix(2)) ?? 0) % 4
  let warmth = weather.now.temperature + Double(turn) / (past ? 1 : 2)
  return .init(
    day: day, high: warmth, low: warmth - 7,
    condition: turn == 1 ? .partlyCloudy : turn == 3 && past ? .cloudy : weather.now.condition,
    kind: past ? .measured : .usual)
}

/// Made-up weather, so that the samples show what a signed-in trip would.
public func sampleWeather(country: String?, now: Date = .now) -> WorldWeather? {
  let climates: [String: (Double, WeatherCondition, String)] = [
    "JP": (9, .partlyCloudy, "Asia/Tokyo"), "PT": (16, .clear, "Europe/Lisbon"),
    "MA": (27, .clear, "Africa/Casablanca"), "IS": (1, .snow, "Atlantic/Reykjavik"),
  ]
  guard let (temperature, condition, zone) = country.flatMap({ climates[$0] }),
    let hour = TimeZone(identifier: zone).flatMap({ Int(now.clock(in: $0).prefix(2)) })
  else { return nil }
  let skies: [(WeatherCondition, high: Double, low: Double)] = [
    (.clear, 11, 3), (.partlyCloudy, 9, 2), (.rain, 7, 4), (.clear, 12, 3), (.snow, 2, -3),
    (.cloudy, 6, 1), (.fog, 8, 2),
  ]
  let today = now.day(in: TimeZone(identifier: zone)!)
  return WorldWeather(
    now: .init(temperature: temperature, condition: condition, daylight: (7..<18).contains(hour)),
    // Only the trip under way has a forecast that reaches its days.
    days: country == "JP"
      ? skies.enumerated().map {
        .init(day: today.adding($0 - 1), high: $1.high, low: $1.low, condition: $1.0)
      } : [])
}
