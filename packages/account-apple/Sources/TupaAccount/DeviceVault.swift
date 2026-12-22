import Foundation
import Security

public struct AccountUser: Codable, Equatable, Sendable {
  public let id: String
  public let email: String
  public let name: String
  public let zoneId: String
  /// Another one for every new photo. Nil without one, or on a server from before photos.
  public let photo: String?
  /// Runs this server. Nil in a sign-in that an earlier version kept.
  public let admin: Bool?
}

/// What the Tupa apps on one device share.
public struct DeviceSignIn: Codable, Equatable, Sendable {
  public let server: ServerAddress
  public let user: AccountUser
  let deviceKey: String

  /// The same person may have a new name or photo.
  func isSame(as other: DeviceSignIn?) -> Bool {
    server == other?.server && user.id == other?.user.id && deviceKey == other?.deviceKey
  }
}

public protocol DeviceVault: Sendable {
  func read() throws(AccountError) -> DeviceSignIn?
  func write(_ value: DeviceSignIn?) throws(AccountError)
}

/// A Keychain item in the group that every Tupa app from one developer team can read.
public struct KeychainVault: DeviceVault {
  private let group: String

  /// The app's Info.plist sets `TupaKeychainGroup` to `$(AppIdentifierPrefix)one.tupa.shared`.
  public init(bundle: Bundle = .main) {
    guard let group = bundle.object(forInfoDictionaryKey: "TupaKeychainGroup") as? String else {
      preconditionFailure("Add TupaKeychainGroup to Info.plist. See packages/account-apple.")
    }
    self.group = group
  }

  private var query: [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "one.tupa.account",
      kSecAttrAccount as String: "device",
      kSecAttrAccessGroup as String: group,
      kSecUseDataProtectionKeychain as String: true,
    ]
  }

  public func read() throws(AccountError) -> DeviceSignIn? {
    var request = query
    request[kSecReturnData as String] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(request as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = result as? Data else { throw .keychain(status) }
    // An item from an incompatible version means signing in again.
    return try? JSONDecoder().decode(DeviceSignIn.self, from: data)
  }

  public func write(_ value: DeviceSignIn?) throws(AccountError) {
    guard let value else {
      let status = SecItemDelete(query as CFDictionary)
      guard status == errSecSuccess || status == errSecItemNotFound else {
        throw .keychain(status)
      }
      return
    }
    guard let data = try? JSONEncoder().encode(value) else { throw .keychain(errSecParam) }
    let fields: [String: Any] = [
      kSecValueData as String: data,
      // Widgets and background sync run while the phone is locked. The key stays
      // on this device and out of backups.
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
    ]
    var status = SecItemUpdate(query as CFDictionary, fields as CFDictionary)
    if status == errSecItemNotFound {
      status = SecItemAdd(query.merging(fields) { _, new in new } as CFDictionary, nil)
    }
    guard status == errSecSuccess else { throw .keychain(status) }
  }
}
