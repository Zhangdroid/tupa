import Foundation

/// An invitation into one thing on someone's server, such as a trip. It is the address that people
/// send, `https://my.example.com/join#…`, or the one that a web page opens an app with,
/// `tupa-trip://join?server=…&secret=…`.
public struct JoinLink: Hashable, Sendable, Identifiable {
  public let server: ServerAddress
  let secret: String
  public var id: String { secret }

  public init(_ text: String) throws(AccountError) {
    guard let parts = URLComponents(string: text) else { throw .notPairingCode }
    let secret: String?
    let address: String?
    if parts.path == "/join", parts.host != nil {
      secret = parts.fragment
      var origin = parts
      (origin.path, origin.fragment) = ("", nil)
      address = origin.string
    } else if parts.host == "join", parts.scheme?.hasPrefix("tupa") == true {
      func value(_ name: String) -> String? { parts.queryItems?.first { $0.name == name }?.value }
      (secret, address) = (value("secret"), value("server"))
    } else {
      throw .notPairingCode
    }
    guard let secret, secret.wholeMatch(of: /[0-9a-f]{64}/) != nil, let address else {
      throw .notPairingCode
    }
    // The address must pass the same checks as a typed one, HTTPS included.
    server = try ServerAddress(address)
    self.secret = secret
  }

  /// For the browser, where someone can use another account.
  public var web: URL { URL(string: server.origin + "/join#" + secret)! }
}

/// What someone reads before they join.
public struct JoinPreview: Decodable, Equatable, Sendable {
  public struct Inviter: Decodable, Equatable, Sendable { public let name: String }
  public let label: String
  public let app: String
  public let role: MemberRole
  public let inviter: Inviter
  /// Whether someone without an account on this server can make one with the link.
  public let newAccounts: Bool
}

/// What someone may do in a zone that belongs to another person.
public enum MemberRole: String, Codable, CaseIterable, Sendable { case edit, view }

/// Someone with access to a zone.
public struct ZoneMember: Decodable, Hashable, Identifiable, Sendable {
  public let id: String
  public let name: String
  /// `owner`, or the name of a `MemberRole`.
  public let role: String
  public var access: MemberRole? { MemberRole(rawValue: role) }
}

/// A link that brings people into a zone. The server shows it once.
public struct ZoneInvite: Decodable, Hashable, Identifiable, Sendable {
  public let id: String
  public let link: URL
  /// In milliseconds.
  let expires: Double
  public var until: Date { Date(timeIntervalSince1970: expires / 1000) }
}

extension AccountStore {
  /// Makes a link. `record` stands for the whole zone, and `app` is the path of the app on the web.
  public func invite(
    into zone: String, record: String, app: String, label: String, as role: MemberRole
  ) async throws -> ZoneInvite {
    try answer(
      await data(
        "zones/\(zone)/invites", method: "POST",
        body: JSONEncoder().encode([
          "role": role.rawValue, "label": String(label.prefix(120)), "app": app, "recordId": record,
        ])))
  }

  /// Ends every link into this zone. Whoever joined stays.
  public func endInvites(into zone: String) async throws {
    struct Listing: Decodable {
      struct Item: Decodable { let id: String }
      let items: [Item]
    }
    let list: Listing = try answer(await data("zones/\(zone)/invites"))
    for item in list.items {
      _ = try await data("zones/\(zone)/invites/\(item.id)", method: "DELETE")
    }
  }

  /// Everyone with access to a zone, its owner first.
  public func members(of zone: String) async throws -> [ZoneMember] {
    struct Listing: Decodable { let items: [ZoneMember] }
    let list: Listing = try answer(await data("zones/\(zone)/members"))
    return list.items
  }
  public func setRole(_ role: MemberRole, of member: String, in zone: String) async throws {
    _ = try await data(
      "zones/\(zone)/members/\(member)", method: "PATCH",
      body: JSONEncoder().encode(["role": role.rawValue]))
  }
  /// Takes someone out and ends every link. Someone who removes themselves leaves.
  public func remove(_ member: String, from zone: String) async throws {
    _ = try await data("zones/\(zone)/members/\(member)", method: "DELETE")
  }

  private func answer<Answer: Decodable>(_ data: Data) throws -> Answer {
    do { return try JSONDecoder().decode(Answer.self, from: data) } catch {
      throw AccountError.notTupa
    }
  }
}
