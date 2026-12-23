import Foundation
import Testing

@testable import TupaWorld

@MainActor struct WorldTests {
  private static let weather =
    #"{"now":{"temperature":9,"condition":"partly-cloudy","daylight":true},"days":[],"source":"x","sourceUrl":"https://x.org"}"#

  private actor Server {
    var paths: [String] = []
    let answers: [String: String]
    init(_ answers: [String: String]) { self.answers = answers }
    func answer(_ path: String) throws -> Data {
      paths.append(path)
      guard let text = answers[String(path.prefix { $0 != "?" })] else {
        throw URLError(.notConnectedToInternet)
      }
      return Data(text.utf8)
    }
  }
  private func world(_ answers: [String: String]) -> (World, Server) {
    let server = Server(answers)
    return (World { path, _, _ in try await server.answer(path) }, server)
  }

  /// Seven days on one page once asked seven times, which could use up what a person may ask.
  @Test func daysOfATripShareOneQuestion() async {
    let days = #"{"days":[{"day":"2027-06-02","high":24,"low":15,"condition":"clear","kind":"usual"}]}"#
    let (world, server) = world([
      "world": #"{"photos":false,"places":false,"weather":true,"weatherDays":true}"#,
      "world/weather": Self.weather, "world/weather/days": days,
    ])
    let now = Date(timeIntervalSince1970: 1_798_000_000)  // 2026-12-23
    let trip = ["2027-06-01", "2027-06-02", "2027-06-03"]
    await withTaskGroup { group in
      for day in trip {
        group.addTask {
          await world.updateWeather(latitude: 35, longitude: 135.8, now: now)
          await world.updateWeather(on: day, of: trip, latitude: 35, longitude: 135.8, now: now)
        }
      }
    }
    #expect(await server.paths.filter { $0.hasPrefix("world/weather?") }.count == 1)
    #expect(await server.paths.filter { $0.hasPrefix("world/weather/days?") } == [
      "world/weather/days?end=2027-06-03&latitude=35.0&longitude=135.8&start=2027-06-01"
    ])
    let sky = world.weather(
      on: "2027-06-02", of: trip, latitude: 35, longitude: 135.8, now: now)
    #expect(sky?.kind == .usual && sky?.high == 24)
    #expect(world.weather(on: "2027-06-01", of: trip, latitude: 35, longitude: 135.8) == nil)
    // Near days are the business of the forecast.
    #expect(
      await world.updateWeather(
        on: "2026-12-25", of: ["2026-12-25"], latitude: 35, longitude: 135.8, now: now))
    #expect(await server.paths.count { $0.hasPrefix("world/weather/days?") } == 1)
  }

  @Test func triesAgainAfterAFailure() async {
    let (broken, _) = world(["world": #"{"photos":false,"places":false,"weather":true}"#])
    #expect(await broken.updateWeather(latitude: 1, longitude: 1) == false)
  }

  @Test func asksForWeatherOnceInHalfAnHour() async {
    let (world, server) = world([
      "world": #"{"photos":false,"places":false,"weather":true}"#, "world/weather": Self.weather,
    ])
    let now = Date.now
    await world.updateWeather(latitude: 35, longitude: 135.8, now: now)
    await world.updateWeather(latitude: 35, longitude: 135.8, now: now.addingTimeInterval(60))
    #expect(await server.paths == ["world", "world/weather?latitude=35.0&longitude=135.8"])
    #expect(world.weather(latitude: 35, longitude: 135.8)?.now.condition == .partlyCloudy)
    #expect(world.weather(latitude: 35, longitude: 135.8, now: now + 7200) == nil)
  }

  @Test func staysEmptyWithoutServiceOrConnection() async {
    let (none, server) = world(["world": #"{"photos":false,"places":false,"weather":false}"#])
    #expect(await none.photos(of: "Kyoto").isEmpty)
    #expect(await server.paths == ["world"])
    let (offline, _) = world([:])
    await offline.updateWeather(latitude: 1, longitude: 1)
    #expect(offline.weather(latitude: 1, longitude: 1) == nil)
    #expect(await World().photos(of: "Kyoto").isEmpty)
  }

  @Test func keepsRatesForLater() async throws {
    let name = "rates-" + UUID().uuidString
    let memory = try #require(UserDefaults(suiteName: name))
    defer { memory.removePersistentDomain(forName: name) }
    let server = Server([
      "world": #"{"photos":false,"places":false,"weather":false,"rates":true}"#,
      "world/rates":
        #"{"days":[{"day":"2026-05-29","rate":0.0062},{"day":"2026-06-01","rate":0.0064}]}"#,
    ])
    let world = World({ path, _, _ in try await server.answer(path) }, memory: memory)
    let need = WorldRateNeed(from: "JPY", to: "USD", start: "2026-05-30", end: "2026-06-03")
    let now = try Date("2026-07-01T00:00:00Z", strategy: .iso8601)
    for _ in 0..<2 { await world.updateRates([need], now: now) }
    #expect(
      await server.paths == [
        "world", "world/rates?end=2026-06-03&from=JPY&start=2026-05-22&to=USD",
      ])
    // Banks rest on Sundays.
    #expect(world.rate(from: "JPY", to: "USD", on: "2026-05-31") == 0.0062)
    #expect(world.rate(from: "USD", to: "JPY", on: "2026-05-31") == nil)
    let later = World(memory: memory)
    #expect(later.rate(from: "JPY", to: "USD", on: "2026-06-03") == 0.0064)
  }

  @Test func looksUpASightOnce() async {
    let item =
      #"{"item":{"summary":{"text":"A shrine.","url":"https://en.wikipedia.org/wiki/X"}}}"#
    let (world, server) = world([
      "world": #"{"photos":false,"places":false,"weather":false,"landmarks":true}"#,
      "world/landmark": item,
    ])
    for _ in 0..<2 {
      let sight = await world.landmark("X", latitude: 1, longitude: 2, language: "en")
      #expect(sight?.summary?.text == "A shrine." && sight?.photo == nil)
    }
    #expect(await server.paths.count == 2)
    let (old, _) = self.world(["world": #"{"photos":true,"places":false,"weather":true}"#])
    #expect(await old.landmark("X", latitude: 1, longitude: 2, language: "en") == nil)
  }

  @Test func findsAFlight() async throws {
    let (world, server) = world([
      "world": #"{"photos":false,"places":false,"weather":false,"flights":true}"#,
      "world/flights": #"""
        {"source":"S","sourceUrl":"https://x.org","items":[{"number":"NH 106",
        "from":{"airport":"Haneda","timeZone":"Asia/Tokyo","day":"2026-12-22","time":"22:55"},
        "to":{"airport":"LAX","timeZone":"America/Los_Angeles","day":"2026-12-22","time":"15:50"}}]}
        """#,
    ])
    #expect(await world.offersFlights())
    #expect(await world.offersPhotos() == false)
    let found = try await world.flights("NH 106", day: "2026-12-22")
    #expect(found.items.first?.to.time == "15:50" && found.items.first?.airline == nil)
    #expect(await server.paths.last == "world/flights?day=2026-12-22&number=NH%20106")
    let (old, _) = self.world(["world": #"{"photos":true,"places":false,"weather":true}"#])
    #expect(await old.offersPhotos())
    #expect(await old.offersFlights() == false)
  }

  @Test func escapesWhatAPersonTyped() async {
    let (world, server) = world([
      "world": #"{"photos":true,"places":false,"weather":false}"#,
      "world/photos": #"{"items":[]}"#,
    ])
    _ = await world.photos(of: " A&B + 京 ")
    #expect(await server.paths.last == "world/photos?q=A%26B%20%2B%20%E4%BA%AC")
  }

  @Test func sizesAPhotoAndKeepsItsParameters() throws {
    let photo = WorldPhoto(
      id: "a", url: URL(string: "https://images.unsplash.com/p?ixid=9&w=1")!, width: 1, height: 1,
      color: "#000000", alt: nil, author: "A", authorUrl: URL(string: "https://x.org")!,
      source: "S", sourceUrl: URL(string: "https://x.org")!)
    #expect(
      photo.address(width: 300).absoluteString
        == "https://images.unsplash.com/p?ixid=9&fit=max&fm=jpg&q=75&w=300")
  }

  @Test func feelsWarmAndCold() {
    #expect(warmth(17.9) < 0 && warmth(18) == 0 && warmth(25.9) == 0 && warmth(26) > 0)
    #expect(degreesText(9, fahrenheit: false) == "9°" && degreesText(9, fahrenheit: true) == "48°")
    #expect(degreesText(-0.3, fahrenheit: false) == "0°")
    #expect(degreesText(-4, fahrenheit: false) == "−4°")
  }
}
