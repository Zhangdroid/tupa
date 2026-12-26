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
  private var codes: [String: String] = [:]
  private var count = 0
  private(set) var opened = 0
  var connected = true
  var twoStep = false
  let invitation = String(repeating: "ab", count: 32)
  private var removed = false
  private var photos: [String: Data] = [:]
  private var names: [String: String] = [:]

  func pair(_ person: String, _ code: String) { codes[code] = person }
  func disconnect() { connected = false }
  private var face: String?
  func choose(_ face: String) { self.face = face }
  func rename(_ person: String, _ name: String) { names[person] = name }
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
    case "/v1/auth/device/claim":
      guard let person = codes.removeValue(forKey: body["code"] ?? "") else {
        return try reply(["error": "invalid_code"], 400)
      }
      keys["device\(count)"] = person
      return try reply(["deviceKey": "device\(count)"], 201)
    case "/v1/auth/device/session":
      guard let key = body["deviceKey"], let person = keys[key] else {
        return try reply(["error": "invalid_token"], 401)
      }
      opened += 1
      tokens["access\(count)"] = person
      return try reply(["accessToken": "access\(count)"])
    case "/v1/auth/register":
      guard body["join"] == invitation else { return try reply(["error": "invalid_invite"], 400) }
      if keys.values.contains(body["email"]!) { return try reply(["error": "email_taken"], 409) }
      tokens["new\(count)"] = body["email"]
      names[body["email"]!] = body["name"]
      return try reply(["accessToken": "new\(count)"], 201)
    default: break
    }
    guard let person else { return try reply(["error": "invalid_token"], 401) }
    switch request.url!.path {
    case "/v1/me" where request.httpMethod == "DELETE":
      guard body["password"] == "correct" else {
        return try reply(["error": "invalid_credentials"], 401)
      }
      keys = keys.filter { $0.value != person }
      tokens = tokens.filter { $0.value != person }
      return (Data(), 204)
    case "/v1/me":
      if let name = body["name"] { names[person] = name }
      var me = ["id": person, "email": person, "name": names[person] ?? person, "zoneId": "zone-" + person]
      me["photo"] = photos[person].map { "photo\($0.count)" }
      return try reply(me)
    case "/v1/me/settings":
      let settings = face.map { ["face": $0] } ?? [:]
      return (try JSONEncoder().encode(["settings": settings]), 200)
    case "/v1/me/photo":
      switch request.httpMethod {
      case "PUT":
        photos[person] = request.httpBody
        return try reply(["photo": "photo\(request.httpBody!.count)"])
      case "DELETE":
        photos[person] = nil
        return (Data(), 204)
      default: return (photos[person]!, 200)
      }
    case "/v1/join":
      guard body["secret"] == invitation else { return try reply(["error": "invalid_invite"], 404) }
      return try reply(["zoneId": "trip"])
    case "/v1/auth/device":
      keys["device\(count)"] = person
      return try reply(["deviceKey": "device\(count)"], 201)
    case "/v1/me/people":
      let ann =
        #"{"id":"ann","name":"Ann","email":"ann@example.test","admin":false,"createdAt":1000,"photo":null,"face":null,"bytes":14,"sharing":1,"zones":[{"id":"z","title":"Kyoto","joinedAt":1000}],"through":"z","leaving":false}"#
      return (Data(#"{"items":[\#(removed ? "" : ann)]}"#.utf8), 200)
    case "/v1/me/people/ann":
      guard body["password"] == "correct" else {
        return try reply(["error": "invalid_credentials"], 401)
      }
      if removed { return try reply(["error": "person_not_found"], 404) }
      removed = true
      return (Data(), 204)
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

  private let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)

  /// Another folder is another app on the same device.
  private func app(_ name: String = "trip") -> AccountStore {
    let server = server
    return AccountStore(
      vault: vault, transport: { try await server.answer($0) },
      lines: { request in
        let (data, status) = try await server.answer(request)
        return (
          AsyncThrowingStream { more in
            more.yield(String(decoding: data, as: UTF8.self))
            more.finish()
          }, status
        )
      }, folder: folder.appending(path: name))
  }
  private func person(_ app: AccountStore) async throws -> String? {
    try JSONDecoder().decode([String: String].self, from: await app.data("anything"))["person"]
  }

  @Test func readsInvitations() throws {
    let secret = server.invitation
    let web = try JoinLink("https://my.example.com/join#\(secret)")
    #expect(web.server == address)
    #expect(web.web.absoluteString == "https://my.example.com/join#\(secret)")
    let app = try JoinLink("tupa-trip://join?server=https%3A%2F%2Fmy.example.com&secret=\(secret)")
    #expect(app == web)
    for text in [
      "https://my.example.com/join", "https://my.example.com/other#\(secret)",
      "tupa-trip://join?server=http%3A%2F%2Fmy.example.com&secret=\(secret)",
      "other://join?server=https%3A%2F%2Fmy.example.com&secret=\(secret)",
    ] {
      #expect(throws: AccountError.self) { try JoinLink(text) }
    }
  }

  @Test func joinsWithANewAccount() async throws {
    let store = app()
    let link = try JoinLink("https://my.example.com/join#\(server.invitation)")
    try await store.register(with: link, name: "Ken", email: "ken", password: "long enough")
    #expect(store.user?.name == "Ken")
    #expect(try await store.join(link) == "trip")

    let ended = try JoinLink("https://my.example.com/join#" + String(repeating: "0", count: 64))
    await #expect(throws: AccountError.invitationEnded) { try await store.join(ended) }
    let another = try JoinLink("https://other.example.com/join#\(server.invitation)")
    await #expect(throws: AccountError.accountChanged) { try await store.join(another) }
    try await store.signOut()
    await #expect(throws: AccountError.invitationEnded) {
      try await store.register(with: ended, name: "Ken", email: "ken", password: "long enough")
    }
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

  @Test func aScannedCodeSignsInOnce() async throws {
    let code = "pair_" + String(repeating: "a", count: 64)
    await server.pair("one", code)
    let link = try PairingLink("https://my.example.com/pair#" + code)
    #expect(link.server == address)
    let trip = app()
    try await trip.signIn(with: link)
    #expect(try await person(trip) == "one")
    #expect(app().user?.email == "one")
    await #expect(throws: AccountError.pairingCodeExpired) {
      try await app().signIn(with: link)
    }
    #expect(vault.read()?.user.email == "one")
  }

  @Test func otherCodesAreRefused() {
    let code = "pair_" + String(repeating: "a", count: 64)
    for text in [
      "https://my.example.com/", "https://my.example.com/pair#pair_short", "hello",
      "https://my.example.com/other#" + code, "http://my.example.com/pair#" + code,
      "https://me:secret@my.example.com/pair#" + code,
    ] {
      #expect(throws: AccountError.self) { try PairingLink(text) }
    }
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

  @Test func deletingTheAccountNeedsThePasswordAndLeavesNothing() async throws {
    let trip = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    try await trip.setPhoto(Data("face".utf8))
    var erased = 0
    trip.onDeletion = { erased += 1 }
    await #expect(throws: AccountError.wrongPassword) {
      try await trip.deleteAccount(password: "guess")
    }
    #expect(trip.user?.email == "one" && erased == 0)
    #expect(await server.opened == 0)
    try await trip.deleteAccount(password: "correct")
    #expect(trip.user == nil && trip.photo == nil && vault.read() == nil && erased == 1)
    let next = app()
    #expect(next.user == nil && next.photo == nil)
  }

  @Test func removesSomeoneFromTheServer() async throws {
    let trip = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    let ann = try #require(try await trip.people().first)
    #expect(ann.cameWith == "Kyoto" && ann.bytes == 14 && ann.since == Date(timeIntervalSince1970: 1))
    await #expect(throws: AccountError.wrongPassword) { try await trip.remove(ann, password: "guess") }
    #expect(trip.user?.email == "one")
    try await trip.remove(ann, password: "correct")
    #expect(try await trip.people().isEmpty)
    // Another device was faster.
    try await trip.remove(ann, password: "correct")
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

  @Test func aPhotoShowsInEveryAppAndOffline() async throws {
    let trip = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    let photos = app("photos")
    let picture = Data("a picture".utf8)
    try await trip.setPhoto(picture)
    #expect(trip.photo == picture)
    photos.refresh()
    #expect(photos.user?.photo == trip.user?.photo && photos.photo == nil)
    try await photos.refreshProfile()
    #expect(photos.photo == picture)
    await server.disconnect()
    #expect(app("photos").photo == picture)
  }

  @Test func knowsTheLookThatChangedOnAnotherDevice() async throws {
    let trip = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    let name = UUID().uuidString
    defer { UserDefaults.standard.removePersistentDomain(forName: name) }
    let preferences = Preferences(defaults: try #require(UserDefaults(suiteName: name)))
    let first = try #require(try await trip.latestLook(preferences))
    #expect(first.id == first.face && !first.isChosen && first.photo == nil)
    let other = app("other")
    try await other.signIn(server: address, email: "one", password: "correct")
    let picture = Data("a picture".utf8)
    try await other.setPhoto(picture)
    let pictured = try #require(try await trip.latestLook(preferences))
    #expect(pictured.id == trip.user?.photo && pictured.isChosen && pictured.photo == picture)
    // A face comes before the photo.
    await server.choose("🦊")
    let fox = try #require(try await trip.latestLook(preferences))
    #expect(fox.id == "🦊" && fox.face == "🦊" && fox.isChosen && fox.photo == nil)
    await server.disconnect()
    await #expect(throws: AccountError.unreachable) { try await trip.latestLook(preferences) }
  }

  @Test func aNewNameOrPhotoDoesNotEndTheSession() async throws {
    let trip = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    try await trip.rename("Ada")
    #expect(trip.user?.name == "Ada" && vault.read()?.user.name == "Ada")
    try await trip.setPhoto(Data("a picture".utf8))
    await server.rename("one", "Ada L")
    try await trip.refreshProfile()
    #expect(trip.user?.name == "Ada L")
    try await trip.removePhoto()
    #expect(trip.photo == nil && trip.user?.photo == nil)
    #expect(try await person(trip) == "one")
    #expect(await server.opened == 0)
  }

  @Test func aSignInFromBeforePhotosStillOpens() throws {
    let old = #"{"server":{"origin":"https://my.example.com"},"deviceKey":"k","user":{"id":"one","email":"e","name":"n","zoneId":"z"}}"#
    let value = try JSONDecoder().decode(DeviceSignIn.self, from: Data(old.utf8))
    #expect(value.user.name == "n" && value.user.photo == nil)
  }

  @Test func readsLinesWithAFreshToken() async throws {
    let trip = app()
    try await trip.signIn(server: address, email: "one", password: "correct")
    await server.expireTokens()
    var lines: [String] = []
    for try await line in try await trip.lines("anything", body: Data("{}".utf8)) {
      lines.append(line)
    }
    #expect(lines == [#"{"person":"one"}"#])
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
