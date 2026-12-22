import Foundation
import TripCore
import TupaAccount
import TupaMessages
import TupaRecords
import TupaWorld

typealias Messages = TupaMessages.Messages

/// Chooses where records come from: this person's server, or samples that vanish with the app.
@MainActor @Observable final class Session {
  let account = AccountStore()
  let earlier = Earlier()
  private(set) var store: RecordStore?
  /// Photos and weather from this person's server. Samples look nothing up.
  private(set) var world = World()
  private(set) var isDemo = false
  @ObservationIgnored private var opened: String?

  /// Opens the records of whoever is signed in now.
  func follow() {
    guard let user = account.user, let server = account.server else {
      if opened != nil { close() }
      return
    }
    // The same person can have an account on two servers.
    let key = server.origin + "/" + user.id
    if key == opened { return }
    close()
    let name = Data(server.origin.utf8).map { String(format: "%02x", $0) }.joined()
    let folder = URL.applicationSupportDirectory
      .appending(path: "servers/\(name)/\(user.id)", directoryHint: .isDirectory)
    guard
      let store = try? RecordStore(
        folder: folder, account: user.id, directory: "tupa.trip",
        server: AccountServer(account: account))
    else { return }
    (self.store, opened) = (store, key)
    world = World { [account] path, method, body in
      try await account.data(path, method: method, body: body)
    }
    store.resume()
  }

  func openSamples() {
    let samples = RecordStore()
    try? samples.addSamples(language: formats.t.language)
    (store, isDemo) = (samples, true)
  }

  func close() {
    store?.pause()
    (store, world, opened, isDemo) = (nil, World(), nil, false)
  }
}

private struct AccountServer: RecordServer {
  let account: AccountStore
  func send(_ path: String, method: String, zone: String?, body: Data?) async throws -> Data {
    do {
      return try await account.data(path, method: method, zone: zone, body: body)
    } catch let error as AccountError {
      throw switch error {
      case .signedOut, .accountChanged: ServerFailure.signedOut
      case .rejected(let status, _): ServerFailure.refused(status: status)
      case .unreachable: ServerFailure.unreachable
      default: ServerFailure.invalid
      }
    }
  }
}
