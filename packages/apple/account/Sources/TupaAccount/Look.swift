import Foundation

/// How the signed-in person looks in every app: the face they chose, else their photo, else a face
/// of their own. `packages/web/account/src/look.ts` does the same on the web.
public struct AccountLook: Equatable, Sendable {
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
    return AccountLook(isChosen: chosen != nil || photo != nil, face: face, photo: photo)
  }

  /// Gives them another face or photo, here and in every app.
  public func setLook(face: String, _ preferences: Preferences) { preferences[.face] = face }
  public func setLook(photo: Data, _ preferences: Preferences) async throws {
    try await setPhoto(photo)
    preferences[.face] = nil
  }
}
