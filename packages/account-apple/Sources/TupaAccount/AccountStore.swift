import Foundation
import Observation

#if os(iOS)
  import UIKit
#endif

/// The sign-in that every Tupa app on this device shares.
@MainActor @Observable public final class AccountStore {
  public private(set) var signIn: DeviceSignIn?
  public var user: AccountUser? { signIn?.user }
  public var server: ServerAddress? { signIn?.server }
  /// The picture of the person, also without a network.
  public private(set) var photo: Data?

  @ObservationIgnored private let vault: any DeviceVault
  @ObservationIgnored private let transport: AccountTransport
  @ObservationIgnored private let stream: AccountLines
  @ObservationIgnored private let photos: PhotoFile
  @ObservationIgnored private var access: String?
  @ObservationIgnored private var renewal: Task<String, any Error>?

  /// Reads the shared sign-in at once, so an app can open on its content without a network.
  public init(
    vault: any DeviceVault = KeychainVault(), transport: AccountTransport? = nil,
    lines: AccountLines? = nil, folder: URL = .applicationSupportDirectory
  ) {
    self.vault = vault
    photos = PhotoFile(folder: folder)
    self.transport = transport ?? ServerClient.network
    stream = lines ?? ServerClient.lines
    signIn = try? vault.read()
    photo = photos.read(signIn?.user.photo)
  }

  /// Picks up a sign-in or sign-out made in another app. Call it when the app becomes active.
  public func refresh() {
    do {
      adopt(try vault.read())
    } catch {
      // The Keychain can refuse while the device is locked. That is not a sign-out.
    }
  }

  /// Checks that a Tupa server answers, before anyone types a password.
  public func check(_ server: ServerAddress) async throws {
    struct Health: Decodable { let service: String }
    do {
      let health: Health = try await client(server).json("/health")
      guard health.service == "tupa-cloud" else { throw AccountError.notTupa }
    } catch AccountError.rejected {
      throw AccountError.notTupa
    }
  }

  public func signIn(server: ServerAddress, email: String, password: String) async throws {
    struct Login: Decodable {
      let accessToken: String?
      let next: String?
    }
    let client = client(server)
    let login: Login
    do {
      login = try await client.json(
        "/v1/auth/login", method: "POST", body: ["email": email, "password": password])
    } catch AccountError.rejected(401, _) {
      throw AccountError.wrongPassword
    } catch AccountError.rejected(429, _) {
      throw AccountError.tooManyAttempts
    }
    guard let token = login.accessToken else {
      throw login.next == "passkey" ? AccountError.passkeyRequired : AccountError.notTupa
    }
    try await enter(server, token)
  }

  /// Turns the session of a sign-in into one that every Tupa app on this device can use.
  private func enter(_ server: ServerAddress, _ token: String) async throws {
    struct Device: Decodable { let deviceKey: String }
    let client = client(server)
    let user: AccountUser = try await client.json("/v1/me", token: token)
    let device: Device = try await client.json(
      "/v1/auth/device", method: "POST", token: token, body: ["label": Self.deviceName])
    let value = DeviceSignIn(server: server, user: user, deviceKey: device.deviceKey)
    try vault.write(value)
    adopt(value)
    access = token
  }

  // MARK: Invitations

  /// What an invitation leads to. It changes nothing.
  public func preview(_ link: JoinLink) async throws -> JoinPreview {
    do {
      return try await client(link.server).json(
        "/v1/join/preview", method: "POST", body: ["secret": link.secret])
    } catch AccountError.rejected(let status, _) where status < 500 && status != 429 {
      throw AccountError.invitationEnded
    }
  }

  /// Makes an account on the server of the invitation, and signs in to it.
  public func register(with link: JoinLink, name: String, email: String, password: String)
    async throws
  {
    struct Session: Decodable { let accessToken: String }
    let session: Session
    do {
      session = try await client(link.server).json(
        "/v1/auth/register", method: "POST",
        body: ["email": email, "name": name, "password": password, "join": link.secret])
    } catch AccountError.rejected(_, "invalid_invite") {
      throw AccountError.invitationEnded
    } catch AccountError.rejected(409, _) {
      throw AccountError.emailTaken
    } catch AccountError.rejected(429, _) {
      throw AccountError.tooManyAttempts
    }
    try await enter(link.server, session.accessToken)
  }

  /// Joins as the signed-in person. Returns the zone that opens. Joining twice does no harm.
  public func join(_ link: JoinLink) async throws -> String {
    struct Answer: Decodable { let zoneId: String }
    guard link.server == server else { throw AccountError.accountChanged }
    do {
      let answer: Answer = try decode(
        await data("join", method: "POST", body: JSONEncoder().encode(["secret": link.secret])))
      return answer.zoneId
    } catch AccountError.rejected(_, "invalid_invite") {
      throw AccountError.invitationEnded
    }
  }

  /// Signs in with the QR code that a signed-in device shows.
  public func signIn(with link: PairingLink) async throws {
    struct Device: Decodable { let deviceKey: String }
    let client = client(link.server)
    let device: Device
    do {
      device = try await client.json(
        "/v1/auth/device/claim", method: "POST",
        body: ["code": link.code, "label": Self.deviceName])
    } catch AccountError.rejected(400, _) {
      throw AccountError.pairingCodeExpired
    } catch AccountError.rejected(429, _) {
      throw AccountError.tooManyAttempts
    }
    let token = try await Self.open(deviceKey: device.deviceKey, client)
    let user: AccountUser = try await client.json("/v1/me", token: token)
    let value = DeviceSignIn(server: link.server, user: user, deviceKey: device.deviceKey)
    try vault.write(value)
    adopt(value)
    access = token
  }

  /// Signs out every Tupa app on this device. It works offline: the key is
  /// erased here even if the server cannot be told.
  public func signOut() async throws {
    guard let value = signIn else { return }
    try vault.write(nil)
    adopt(nil)
    let client = client(value.server)
    if let token = try? await Self.open(deviceKey: value.deviceKey, client) {
      _ = try? await client.send("/v1/auth/logout", method: "POST", token: token, body: Data("{}".utf8))
    }
  }

  /// Whether the person runs this server.
  func isOwner() async throws -> Bool {
    struct Role: Decodable { let admin: Bool }
    let role: Role = try decode(await data("me"))
    return role.admin
  }

  /// Called after the account was deleted, so that an app erases what it keeps of it on the device.
  @ObservationIgnored public var onDeletion: (() -> Void)?

  /// Erases the account and everything in it from the server. After an answer of 503 the server has
  /// begun, and the same call finishes it. `leaving` runs once it is gone, before the screens change.
  public func deleteAccount(
    password: String, leaving: @MainActor () async -> Void = {}
  ) async throws {
    do {
      _ = try await data("me", method: "DELETE", body: JSONEncoder().encode(["password": password]))
    } catch {
      throw Self.confirming(error)
    }
    await leaving()
    photos.erase()
    onDeletion?()
    try? vault.write(nil)
    adopt(nil)
  }

  /// Sends a request as the signed-in person. `path` starts after `/v1/`.
  public func data(
    _ path: String, method: String = "GET", zone: String? = nil, body: Data? = nil
  ) async throws -> Data {
    try await signedIn { client, token in
      try await client.send("/v1/" + path, method: method, token: token, zone: zone, body: body)
    }
  }

  /// Sends JSON as the signed-in person, and gives the lines of the answer while they are written.
  public func lines(_ path: String, body: Data) async throws
    -> AsyncThrowingStream<String, any Error>
  {
    try await signedIn { [stream] client, token in
      try await client.lines("/v1/" + path, token: token, body: body, through: stream)
    }
  }

  private func signedIn<Answer: Sendable>(
    _ send: (ServerClient, String) async throws -> Answer
  ) async throws -> Answer {
    guard let value = signIn else { throw AccountError.signedOut }
    let client = client(value.server)
    var token = try await token(for: value, rejected: nil)
    for attempt in 0..<2 {
      do {
        let answer = try await send(client, token)
        guard value.isSame(as: signIn) else { throw AccountError.accountChanged }
        return answer
      } catch AccountError.rejected(401, let code)
        // A wrong password is not a sign-in that ran out.
        where attempt == 0 && code != "invalid_credentials"
      {
        token = try await self.token(for: value, rejected: token)
      }
    }
    throw AccountError.signedOut
  }

  private func client(_ server: ServerAddress) -> ServerClient {
    ServerClient(server: server, transport: transport)
  }

  private static func open(deviceKey: String, _ client: ServerClient) async throws -> String {
    struct Session: Decodable { let accessToken: String }
    let session: Session = try await client.json(
      "/v1/auth/device/session", method: "POST", body: ["deviceKey": deviceKey])
    return session.accessToken
  }

  private func token(for value: DeviceSignIn, rejected: String?) async throws -> String {
    guard value.isSame(as: signIn) else { throw AccountError.accountChanged }
    if let access, access != rejected { return access }
    if renewal == nil {
      let client = client(value.server)
      renewal = Task { try await Self.open(deviceKey: value.deviceKey, client) }
    }
    let running = renewal
    do {
      let token = try await running!.value
      guard value.isSame(as: signIn) else { throw AccountError.accountChanged }
      access = token
      if renewal == running { renewal = nil }
      return token
    } catch {
      if renewal == running { renewal = nil }
      if case AccountError.rejected(401, _) = error {
        // Another app may have signed in again. Erase only the key that failed.
        if let stored = try? vault.read(), !value.isSame(as: stored) {
          adopt(stored)
          throw AccountError.accountChanged
        }
        try? vault.write(nil)
        if value.isSame(as: signIn) { adopt(nil) }
        throw AccountError.signedOut
      }
      throw error
    }
  }

  private func adopt(_ value: DeviceSignIn?) {
    guard value != signIn else { return }
    if value?.isSame(as: signIn) != true {
      renewal?.cancel()
      renewal = nil
      access = nil
    }
    let next = photos.read(value?.user.photo)
    // The earlier photo stays until the new one is here.
    if next != nil || value?.user.photo == nil || value?.user.id != signIn?.user.id { photo = next }
    signIn = value
  }

  // MARK: Profile

  /// Fetches the name and photo, which may have changed on another device.
  public func refreshProfile() async throws {
    guard let value = signIn else { return }
    let user: AccountUser = try decode(await data("me"))
    guard value.isSame(as: signIn) else { return }
    try show(user)
    if let id = user.photo, photos.read(id) == nil {
      let bytes = try await data("me/photo")
      guard signIn?.user.photo == id else { return }
      keepPhoto(bytes, id)
    }
  }

  public func rename(_ name: String) async throws {
    _ = try await data("me", method: "PATCH", body: JSONEncoder().encode(["name": name]))
    guard let user else { return }
    try show(AccountUser(id: user.id, email: user.email, name: name, zoneId: user.zoneId, photo: user.photo, admin: user.admin))
  }

  /// Takes a JPEG, PNG or WebP of at most 256 KB.
  public func setPhoto(_ bytes: Data) async throws {
    struct Answer: Decodable { let photo: String }
    let answer: Answer = try decode(await data("me/photo", method: "PUT", body: bytes))
    try showPhoto(answer.photo)
    keepPhoto(bytes, answer.photo)
  }

  public func removePhoto() async throws {
    _ = try await data("me/photo", method: "DELETE")
    try showPhoto(nil)
  }

  private func showPhoto(_ id: String?) throws {
    guard let user else { return }
    try show(AccountUser(id: user.id, email: user.email, name: user.name, zoneId: user.zoneId, photo: id, admin: user.admin))
  }

  /// The other apps on this device read it from the vault.
  private func show(_ user: AccountUser) throws {
    guard let value = signIn, user.id == value.user.id, user != value.user else { return }
    let next = DeviceSignIn(server: value.server, user: user, deviceKey: value.deviceKey)
    // Another app may have signed out meanwhile.
    guard value.isSame(as: try vault.read()) else { return refresh() }
    try vault.write(next)
    adopt(next)
  }

  private func keepPhoto(_ bytes: Data, _ id: String) {
    photos.write(bytes, id)
    photo = bytes
  }

  private func decode<Answer: Decodable>(_ data: Data) throws -> Answer {
    do { return try JSONDecoder().decode(Answer.self, from: data) } catch {
      throw AccountError.notTupa
    }
  }

  // MARK: Devices

  /// Where the person is signed in. This device comes first.
  public func devices() async throws -> [AccountDevice] {
    struct Answer: Decodable { let items: [AccountDevice] }
    let answer: Answer = try decode(await data("me/sessions"))
    return answer.items.filter(\.current) + answer.items.filter { !$0.current }
  }

  /// Ends every Tupa app on a device.
  public func signOut(_ device: AccountDevice) async throws {
    _ = try await data("me/sessions/" + device.id, method: "DELETE")
  }

  // MARK: People

  /// Everyone with an account on the server. Only for the one who runs it.
  /// Whether ChatGPT, Claude and the like can be connected to this server.
  public func takesAssistants() async -> Bool {
    guard let server else { return false }
    let answer = try? await ServerClient(server: server, transport: transport)
      .send("/.well-known/oauth-authorization-server")
    // A server without it may answer with a web page.
    return answer.map { (try? JSONSerialization.jsonObject(with: $0)) != nil } ?? false
  }

  public func people() async throws -> [ServerPerson] {
    struct Answer: Decodable { let items: [ServerPerson] }
    let answer: Answer = try decode(await data("me/people"))
    return answer.items
  }

  func photo(of person: ServerPerson) async throws -> Data {
    try await data("me/people/" + person.id + "/photo")
  }

  /// Erases someone's account and all they own. After an answer of 503 the server has begun, and the
  /// same call finishes it.
  func remove(_ person: ServerPerson, password: String) async throws {
    do {
      _ = try await data(
        "me/people/" + person.id, method: "DELETE", body: JSONEncoder().encode(["password": password]))
    } catch AccountError.rejected(404, "person_not_found") {
      // Someone removed on another device is gone, which is what was asked for.
    } catch {
      throw Self.confirming(error)
    }
  }

  /// What the server says about the password that confirms a deletion.
  private static func confirming(_ error: any Error) -> any Error {
    switch error as? AccountError {
    case .rejected(401, _): AccountError.wrongPassword
    case .rejected(429, _): AccountError.tooManyAttempts
    // Only an account without a password is asked for this.
    case .rejected(403, "recent_login_required"): AccountError.passkeyRequired
    default: error
    }
  }

  private static var deviceName: String {
    #if os(iOS)
      UIDevice.current.model
    #else
      "Mac"
    #endif
  }
}
