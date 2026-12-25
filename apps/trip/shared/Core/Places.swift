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

/// "京都、奈良、大阪" and "Kyoto, Nara, Osaka" are three places, as the example in the field says.
/// "Kyoto, Japan" and "Portland, Oregon" are one, so commas divide only a longer list that does not
/// end with a country.
public func placesIn(_ text: String, locale: Locale) -> [String] {
  func split(by marks: String) -> [String] {
    var names: [String] = []
    for part in text.split(whereSeparator: { marks.contains($0) }) {
      let name = part.trimmingCharacters(in: .whitespacesAndNewlines)
      if !name.isEmpty, !names.contains(name) { names.append(name) }
    }
    return names
  }
  let parts = split(by: "、，,;；")
  let last = parts.last ?? ""
  let isShort = last.count < 4 && last.allSatisfy { $0.isLetter && $0.isLowercase != $0.isUppercase }
  let isWhole = isShort || isCountry(last, locale: locale)
  let enough = text.contains { "，;；".contains($0) } ? 2 : 3
  return isWhole || parts.count < enough ? split(by: "、") : parts
}

private func isCountry(_ name: String, locale: Locale) -> Bool {
  let wanted = name.lowercased()
  return Locale.Region.isoRegions.contains { region in
    [locale, Locale(identifier: "en")].contains {
      $0.localizedString(forRegionCode: region.identifier)?.lowercased() == wanted
    }
  }
}

func decodeResource<Value: Decodable>(_ name: String) -> Value {
  let file = Bundle.module.url(forResource: name, withExtension: "json")!
  // The files are part of the app, so a failure is a mistake in the build.
  return try! JSONDecoder().decode(Value.self, from: Data(contentsOf: file))
}
