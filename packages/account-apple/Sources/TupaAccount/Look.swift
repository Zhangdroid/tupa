import Foundation

/// How the signed-in person looks in every app: the face they chose, else their photo, else a face
/// of their own. `packages/account/src/look.ts` does the same on the web.
public struct AccountLook: Equatable, Sendable {
  /// Another one for every other look: the face, or the id of the photo.
  public let id: String
  /// False while they show the face that everyone starts with.
  public let isChosen: Bool
  public let face: String
  public let photo: Data?
}

extension AccountStore {
  /// How others should see the signed-in person: as in the corner of the app.
  public func look(_ preferences: Preferences) -> AccountLook? {
    guard let user else { return nil }
    let chosen = preferences[.face]
    let face = chosen ?? PersonFace.first(for: user.id)
    // Until the photo is here, there is nothing to show of it.
    let photo = chosen == nil && user.photo != nil ? photo : nil
    return AccountLook(
      id: photo == nil ? face : user.photo ?? face, isChosen: chosen != nil || photo != nil,
      face: face, photo: photo)
  }

  /// The same, asked from the server. What this device remembers may be older than a change on
  /// another one, so ask before writing it down where others see it.
  public func latestLook(_ preferences: Preferences) async throws -> AccountLook? {
    guard let user, let server else { return nil }
    try await refreshProfile()
    try await preferences.sync(as: server.origin + "/" + user.id) { path, method, body in
      guard self.user?.id == user.id, self.server == server else { throw AccountError.accountChanged }
      return try await self.data(path, method: method, body: body)
    }
    return self.user?.id == user.id ? look(preferences) : nil
  }
}
