import Foundation
import Testing

@testable import TupaAccount

private final class MemoryVault: DeviceVault, @unchecked Sendable {
  private let lock = NSLock()
  private var value: DeviceSignIn?
  func read() -> DeviceSignIn? { lock.withLock { value } }
  func write(_ next: DeviceSignIn?) { lock.withLock { value = next } }
}

/// The parts of the server that sign-in uses.
private actor FakeServer {
  private var keys: [String: String] = [:]
  private var tokens: [String: String] = [:]
  private var count = 0
  private(set) var opened = 0
  var connected = true
  var twoStep = false

  func disconnect() { connected = false }
  func requirePasskey() { twoStep = true }
  func expireTokens() { tokens = [:] }
  func revokeEverything() {
    tokens = [:]
    keys = [:]
  }

  func answer(_ request: URLRequest) throws -> (Data, Int) {
    guard connected else { throw URLError(.notConnectedToInternet) }
    let body =
      request.httpBody.flatMap { try? JSONDecoder().decode([String: String].self, from: $0) } ?? [:]
    let token = request.value(forHTTPHeaderField: "Authorization")?.dropFirst(7).description
    let person = token.flatMap { tokens[$0] }
    func reply(_ value: [String: String], _ status: Int = 200) throws -> (Data, Int) {
      (try JSONEncoder().encode(value), status)
    }
    count += 1
    switch request.url!.path {
    case "/health": return try reply(["service": "tupa-cloud"])
    case "/v1/auth/login":
      guard body["password"] == "correct" else {
        return try reply(["error": "invalid_credentials"], 401)
      }
      if twoStep { return try reply(["next": "passkey"], 202) }
      tokens["login\(count)"] = body["email"]
      return try reply(["accessToken": "login\(count)"])
    case "/v1/auth/device/session":
      guard let key = body["deviceKey"], let person = keys[key] else {
        return try reply(["error": "invalid_token"], 401)
      }
      opened += 1
      tokens["access\(count)"] = person
      return try reply(["accessToken": "access\(count)"])
    default: break
    }
    guard let person else { return try reply(["error": "invalid_token"], 401) }
    switch request.url!.path {
    case "/v1/me":
      return try reply(["id": person, "email": person, "name": person, "zoneId": "zone-" + person])
    case "/v1/auth/device":
      keys["device\(count)"] = person
      return try reply(["deviceKey": "device\(count)"], 201)
    case "/v1/auth/logout":
      keys = keys.filter { $0.value != person }
      tokens = tokens.filter { $0.value != person }
      return (Data(), 204)
    default: return try reply(["person": person])
    }
  }
}

@MainActor @Suite struct AccountStoreTests {
  private let server = FakeServer()
  private let vault = MemoryVault()
  private let address = try! ServerAddress("my.example.com")

  private func app() -> AccountStore {
    let server = server
    return AccountStore(vault: vault) { try await server.answer($0) }
  }
  private func person(_ app: AccountStore) async throws -> String? {
    try JSONDecoder().decode([String: String].self, from: await app.data("anything"))["person"]
  }

  @Test func otherAppsAreSignedInToo() async throws {
    let trip = app()
    let photos = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    #expect(app().user?.email == "one")
    #expect(photos.user == nil)
    photos.refresh()
    #expect(try await person(photos) == "one")
    #expect(try await person(trip) == "one")
  }

  @Test func signingOutEndsEveryAppEvenOffline() async throws {
    let trip = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    let photos = app()
    await server.disconnect()
    try await photos.signOut()
    #expect(vault.read() == nil)
    trip.refresh()
    #expect(trip.user == nil)
    await #expect(throws: AccountError.signedOut) { try await trip.data("anything") }
  }

  @Test func concurrentRequestsRenewOnce() async throws {
    let trip = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    await server.expireTokens()
    try await withThrowingTaskGroup(of: Void.self) { group in
      for _ in 0..<8 { group.addTask { _ = try await trip.data("anything") } }
      try await group.waitForAll()
    }
    #expect(await server.opened == 1)
  }

  @Test func aRevokedSignInEndsAndIsErased() async throws {
    let trip = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    await server.revokeEverything()
    await #expect(throws: AccountError.signedOut) { try await trip.data("anything") }
    #expect(trip.user == nil)
    #expect(vault.read() == nil)
  }

  @Test func requestsNeverMoveToAnotherPerson() async throws {
    let trip = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    await server.revokeEverything()
    try await app().signIn(server: address, email: "two", password: "correct")
    await #expect(throws: AccountError.accountChanged) { try await trip.data("anything") }
    #expect(trip.user?.email == "two")
    #expect(vault.read()?.user.email == "two")
  }

  @Test func losingTheNetworkKeepsTheSignIn() async throws {
    try await app().signIn(server: address, email: "one", password: "correct")
    await server.disconnect()
    let trip = app()
    await #expect(throws: AccountError.unreachable) { try await trip.data("anything") }
    #expect(trip.user?.email == "one")
  }

  @Test func explainsWhySignInFailed() async throws {
    let trip = app()
    await #expect(throws: AccountError.wrongPassword) {
      try await trip.signIn(server: address, email: "one", password: "wrong")
    }
    await server.requirePasskey()
    await #expect(throws: AccountError.passkeyRequired) {
      try await trip.signIn(server: address, email: "one", password: "correct")
    }
    #expect(vault.read() == nil)
  }
}

@Suite struct ServerAddressTests {
  @Test(arguments: [
    ("my.example.com", "https://my.example.com"),
    (" https://My.Example.com/ ", "https://my.example.com"),
    ("nas.example.com:8443", "https://nas.example.com:8443"),
    ("https://my.example.com:443", "https://my.example.com"),
    ("localhost:8787", "http://localhost:8787"),
  ])
  func accepts(input: String, origin: String) throws {
    #expect(try ServerAddress(input).origin == origin)
  }

  @Test(arguments: [
    "", "tupa", "my.example.com/trip", "https://user:secret@my.example.com", "ftp://example.com",
    "https://my.example.com?x=1",
  ])
  func refuses(input: String) {
    #expect(throws: AccountError.address) { try ServerAddress(input) }
  }

  @Test func refusesPlainHTTPOutsideThisDevice() {
    #expect(throws: AccountError.insecure) { try ServerAddress("http://192.168.1.4:8787") }
  }
}
