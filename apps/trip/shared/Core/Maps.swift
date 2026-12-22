import Foundation

/// Ways to get to a plan. A position is exact, a name is what the person wrote.
public struct MapLinks: Sendable {
  public let apple: URL
  public let google: URL
  /// Nil without a position, because a ride cannot start from a name.
  public let uber: URL?
  public let lyft: URL?

  public init(_ stop: Stop, near: String?) {
    let details = stop.details
    let words = [stop.place ?? stop.title, details.address ?? near]
      .compactMap(\.self).joined(separator: ", ")
    func address(_ base: String, _ query: KeyValuePairs<String, String>) -> URL {
      URL(string: base)!.appending(
        queryItems: query.map { URLQueryItem(name: $0.key, value: $0.value) })
    }
    guard let latitude = details.latitude, let longitude = details.longitude else {
      apple = address("https://maps.apple.com/", ["daddr": words])
      google = address("https://www.google.com/maps/dir/", ["api": "1", "destination": words])
      (uber, lyft) = (nil, nil)
      return
    }
    let point = "\(latitude),\(longitude)"
    apple = address("https://maps.apple.com/", ["daddr": point, "q": words])
    google = address("https://www.google.com/maps/dir/", ["api": "1", "destination": point])
    uber = address(
      "uber://",
      [
        "action": "setPickup", "pickup": "my_location", "dropoff[latitude]": "\(latitude)",
        "dropoff[longitude]": "\(longitude)", "dropoff[nickname]": stop.place ?? stop.title,
      ])
    lyft = address(
      "lyft://ridetype",
      [
        "id": "lyft", "destination[latitude]": "\(latitude)",
        "destination[longitude]": "\(longitude)",
      ])
  }

  /// Transit is a ride itself.
  public static func rides(to kind: StopKind) -> Bool { kind != .transport }
}
