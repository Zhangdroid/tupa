import Testing

@testable import TupaCities

private let cities = Cities()!

// The same places as in `cities.test.ts`.
@Test(arguments: [
  // Beside the middle of Berlin lies one of its districts.
  (52.521, 13.401, "Berlin"), (48.86, 2.38, "Paris"), (35.02, 135.78, "Kyoto"),
  // Towns near a large city keep their own names.
  (37.87, -122.27, "Berkeley"), (48.8, 2.13, "Versailles"),
])
func names(latitude: Double, longitude: Double, name: String) {
  #expect(cities.around(latitude: latitude, longitude: longitude, language: "en")?.name == name)
}

@Test func finds() {
  func first(_ text: String, _ language: String = "en") -> City? {
    cities.search(text, language: language).first
  }
  #expect(first("kyo")?.name == "Kyoto")
  #expect(first("Kyoto, Japan")?.timeZone == "Asia/Tokyo")
  #expect(first("京都", "zh-Hans")?.name == "京都")
  #expect(first("reykjavik")?.name == "Reykjavík")
  #expect(first("Iceland")?.name == "Iceland")
  #expect(first("san diego, us")?.timeZone == "America/Los_Angeles")
  #expect(cities.search("k", language: "en").isEmpty)
  #expect(cities.search("Kyoto, France", language: "en").isEmpty)
}

@Test func measures() {
  let away = kilometers((52.52, 13.4), (48.86, 2.35))
  #expect(abs(away - 878) < 5)
}
