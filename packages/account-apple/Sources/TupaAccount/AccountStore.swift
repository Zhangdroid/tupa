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

  @ObservationIgnored private let vault: any DeviceVault
  @ObservationIgnored private let transport: AccountTransport
  @ObservationIgnored private var access: String?
  @ObservationIgnored private var renewal: Task<String, any Error>?

  /// Reads the shared sign-in at once, so an app can open on its content without a network.
  public init(
    vault: any DeviceVault = KeychainVault(), transport: AccountTransport? = nil
  ) {
    self.vault = vault
    self.transport = transport ?? ServerClient.network
    signIn = try? vault.read()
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
    struct Device: Decodable { let deviceKey: String }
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
    let user: AccountUser = try await client.json("/v1/me", token: token)
    let device: Device = try await client.json(
      "/v1/auth/device", method: "POST", token: token, body: ["label": Self.deviceName])
    let value = DeviceSignIn(server: server, user: user, deviceKey: device.deviceKey)
    try vault.write(value)
    adopt(value)
    access = token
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

  /// Sends a request as the signed-in person. `path` starts after `/v1/`.
  public func data(
    _ path: String, method: String = "GET", zone: String? = nil, body: Data? = nil
  ) async throws -> Data {
    guard let value = signIn else { throw AccountError.signedOut }
    let client = client(value.server)
    var token = try await token(for: value, rejected: nil)
    for attempt in 0..<2 {
      do {
        let data = try await client.send(
          "/v1/" + path, method: method, token: token, zone: zone, body: body)
        guard signIn == value else { throw AccountError.accountChanged }
        return data
      } catch AccountError.rejected(401, _) where attempt == 0 {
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
    guard signIn == value else { throw AccountError.accountChanged }
    if let access, access != rejected { return access }
    if renewal == nil {
      let client = client(value.server)
      renewal = Task { try await Self.open(deviceKey: value.deviceKey, client) }
    }
    let running = renewal
    do {
      let token = try await running!.value
      guard signIn == value else { throw AccountError.accountChanged }
      access = token
      if renewal == running { renewal = nil }
      return token
    } catch {
      if renewal == running { renewal = nil }
      if case AccountError.rejected(401, _) = error {
        // Another app may have signed in again. Erase only the key that failed.
        if let stored = try? vault.read(), stored != value {
          adopt(stored)
          throw AccountError.accountChanged
        }
        try? vault.write(nil)
        if signIn == value { adopt(nil) }
        throw AccountError.signedOut
      }
      throw error
    }
  }

  private func adopt(_ value: DeviceSignIn?) {
    guard value != signIn else { return }
    renewal?.cancel()
    renewal = nil
    access = nil
    signIn = value
  }

  private static var deviceName: String {
    #if os(iOS)
      UIDevice.current.model
    #else
      "Mac"
    #endif
  }
}
