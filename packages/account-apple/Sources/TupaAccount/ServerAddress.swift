import Foundation

/// The origin of a person's own server, such as `https://my.example.com`.
public struct ServerAddress: Hashable, Sendable, Codable {
  public let origin: String

  /// Accepts what a person types: a host alone, with `https://`, or with a trailing slash.
  public init(_ input: String) throws(AccountError) {
    var text = input.trimmingCharacters(in: .whitespacesAndNewlines)
    if !text.contains("://") {
      let host = text.split(whereSeparator: { ":/".contains($0) }).first.map(String.init) ?? ""
      text = (Self.isLoopback(host) ? "http://" : "https://") + text
    }
    guard let parts = URLComponents(string: text), let scheme = parts.scheme?.lowercased(),
      let host = parts.host?.lowercased(), !host.isEmpty, parts.user == nil, parts.password == nil,
      parts.query == nil, parts.fragment == nil, ["", "/"].contains(parts.path),
      host.contains(".") || Self.isLoopback(host)
    else { throw .address }
    // A password must never cross a network in the clear.
    guard scheme == "https" || (scheme == "http" && Self.isLoopback(host)) else {
      throw scheme == "http" ? .insecure : .address
    }
    let port = parts.port.flatMap { $0 == (scheme == "https" ? 443 : 80) ? nil : ":\($0)" } ?? ""
    origin = "\(scheme)://\(host)\(port)"
  }

  /// The short form for people, without `https://`.
  public var display: String {
    origin.hasPrefix("https://") ? String(origin.dropFirst(8)) : origin
  }

  private static func isLoopback(_ host: String) -> Bool {
    ["localhost", "127.0.0.1"].contains(host.lowercased())
  }
}
