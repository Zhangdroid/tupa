import Foundation

/// Someone with an account on the server, as the one who runs it sees them. The same as
/// `packages/typescript/schemas/src/people.ts`.
public struct ServerPerson: Decodable, Equatable, Identifiable, Sendable {
  struct Zone: Decodable, Equatable, Sendable {
    let id: String
    let title: String?
  }
  public let id: String
  let name: String
  let email: String
  let createdAt: Double
  /// Another one for every new photo.
  let photo: String?
  let face: String?
  /// Files in their own zones.
  let bytes: Int64
  /// How many of their own zones other people are in.
  let sharing: Int
  let zones: [Zone]
  /// Zones of theirs that this person is in, and loses with them. An older server does not say it.
  let losing: [Zone]?
  /// The zone whose invitation made the account.
  let through: String?
  /// A removal that was interrupted.
  var leaving: Bool

  var since: Date { Date(timeIntervalSince1970: createdAt / 1000) }
  /// What the invitation was about.
  var cameWith: String? { zones.first { $0.id == through }?.title }
  /// What they can open, unless the invitation names the only one already.
  var opens: [String] { zones.count == 1 && cameWith != nil ? [] : zones.compactMap(\.title) }
}
