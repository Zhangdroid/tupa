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

  /// "Balboa Park" and "Balboa Park, San Diego" are one place. "Lunch" and "Lunch Box Deli" are not.
  public func fits(_ found: String) -> Bool {
    func fold(_ text: String) -> String {
      text.folding(
        options: [.diacriticInsensitive, .caseInsensitive, .widthInsensitive], locale: nil
      )
      .filter { $0.isLetter || $0.isNumber }
    }
    let (a, b) = (fold(name), fold(found))
    guard loose, !a.isEmpty, !b.isEmpty else { return !loose }
    return a == b || (min(a.count, b.count) > 5 && (a.contains(b) || b.contains(a)))
  }
}
