import Foundation

/// What the QR code on a signed-in device says: the server, and a code that works once.
public struct PairingLink: Hashable, Sendable {
  public let server: ServerAddress
  let code: String

  public init(_ text: String) throws(AccountError) {
    guard var parts = URLComponents(string: text), parts.path == "/pair",
      let code = parts.fragment, code.wholeMatch(of: /pair_[0-9a-f]{64}/) != nil
    else { throw .notPairingCode }
    parts.path = ""
    parts.fragment = nil
    // The address must pass the same checks as a typed one, HTTPS included.
    guard let address = parts.string else { throw .notPairingCode }
    server = try ServerAddress(address)
    self.code = code
  }
}
