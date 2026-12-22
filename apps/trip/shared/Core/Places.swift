import Foundation

public struct PlaceGuess: Hashable, Sendable {
  public let timeZone: String
  public let currency: String
  public let scene: SceneChoice

  private struct Entry: Decodable {
    let timeZone: String
    let currency: String
    let scene: SceneChoice
    let chinese: [String]
    let latin: String
    var guess: PlaceGuess { PlaceGuess(timeZone: timeZone, currency: currency, scene: scene) }
    func has(_ phrase: some StringProtocol) -> Bool { (" " + latin + " ").contains(" \(phrase) ") }
  }
  private static let table: [Entry] = decodeResource("places")
  /// Words that are in several place names.
  private static let vague: Set<Substring> = [
    "united", "south", "york", "cape", "town", "states", "lake", "city", "kingdom",
  ]

  private init(timeZone: String, currency: String, scene: SceneChoice) {
    self.timeZone = timeZone
    self.currency = currency
    self.scene = scene
  }

  /// What the destination says about local time, money and the picture. Works without a connection.
  public init?(_ text: String) {
    let value = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard value.count > 1 else { return nil }
    // Compare whole phrases between commas, then single words of four letters or more.
    let parts = value.split { ",，、·".contains($0) }
      .map { $0.trimmingCharacters(in: .whitespaces) }.filter { $0.count > 3 }
    let words = value.split { !$0.isLetter }.filter { $0.count > 3 && !Self.vague.contains($0) }
    guard
      let entry = Self.table.first(where: { entry in
        entry.chinese.contains(where: value.contains) || parts.contains(where: entry.has)
      }) ?? Self.table.first(where: { words.contains(where: $0.has) })
    else { return nil }
    self = entry.guess
  }
}

func decodeResource<Value: Decodable>(_ name: String) -> Value {
  let file = Bundle.module.url(forResource: name, withExtension: "json")!
  // The files are part of the app, so a failure is a mistake in the build.
  return try! JSONDecoder().decode(Value.self, from: Data(contentsOf: file))
}
