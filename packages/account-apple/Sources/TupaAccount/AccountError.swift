import Foundation

public enum AccountError: Error, Equatable, Sendable {
  /// The text is not a server address.
  case address
  /// The address uses HTTP outside this device.
  case insecure
  /// Something answers at the address, but it is not a Tupa server.
  case notTupa
  /// The server cannot be reached.
  case unreachable
  case wrongPassword
  /// The account needs a passkey, which apps cannot offer for a person's own server yet.
  case passkeyRequired
  case tooManyAttempts
  /// The scanned text is not a sign-in code.
  case notPairingCode
  /// The sign-in code was used before or is too old.
  case pairingCodeExpired
  /// The link of an invitation is too old, was withdrawn or never existed.
  case invitationEnded
  /// Someone has an account with this email already.
  case emailTaken
  case signedOut
  /// Another app signed in as someone else while this request was running.
  case accountChanged
  case keychain(Int32)
  /// Any other answer, with the server's code.
  case rejected(status: Int, code: String)
}
