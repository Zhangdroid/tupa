import Foundation

/// A plan that belongs on a map and has no position. An assistant, a link and someone in a hurry
/// leave it out.
public struct Unplaced: Hashable, Sendable {
  public let id: String
  public let name: String
  public let address: String?
  /// The name is only a title, such as "Slow morning". It has to match what is found.
  public let loose: Bool

  public init(id: String, name: String, address: String? = nil, loose: Bool) {
    (self.id, self.name, self.address, self.loose) = (id, name, address, loose)
  }
  /// Nothing for a plan that has a position. Flights and trains lie between places.
  public init?(_ stop: Stop) {
    guard stop.details.latitude == nil, ![.flight, .train, .transport].contains(stop.kind) else {
      return nil
    }
    self.init(
      id: stop.id, name: stop.place ?? stop.title, address: stop.details.address,
      loose: stop.place == nil)
  }

  /// The same for an idea, which may be anything, such as "Try a public bath".
  public init?(_ idea: Idea) {
    guard idea.latitude == nil || idea.longitude == nil else { return nil }
    let place = idea.planned?.place
    self.init(id: idea.id, name: place ?? idea.name, address: idea.address, loose: place == nil)
  }

  /// "Ueno Park" and "Ueno Park, Tokyo" are one place. "Lunch" and "Lunch Box Deli" are not, and
  /// "Sleep in" is no "Sleep Inn", so whole words have to match where a language has them.
  public func fits(_ found: String) -> Bool {
    func words(_ text: String) -> [Substring] {
      text.folding(
        options: [.diacriticInsensitive, .caseInsensitive, .widthInsensitive], locale: nil
      )
      .split { !$0.isLetter && !$0.isNumber }
    }
    let (a, b) = (words(name), words(found))
    let (x, y) = (a.joined(), b.joined())
    guard loose, !x.isEmpty, !y.isEmpty else { return !loose }
    if x == y { return true }
    guard min(x.count, y.count) > 5 else { return false }
    // Chinese, Japanese and Thai write no spaces.
    let spaced = !(x + y).unicodeScalars.contains {
      (0x0E00...0x0E7F).contains($0.value) || (0x3040...0x30FF).contains($0.value)
        || (0x3400...0x9FFF).contains($0.value)
    }
    let (one, other) =
      spaced ? (" \(a.joined(separator: " ")) ", " \(b.joined(separator: " ")) ") : (x, y)
    return one.contains(other) || other.contains(one)
  }
}
