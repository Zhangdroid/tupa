#if os(iOS)
  import Foundation
  import TupaAccount
  import TupaAssistant
  import TupaRecords
  import TupaWorld

  /// What is particular to one app.
  public struct AppInfo {
    let id: String
    let directory: String
    let types: JSON?
    let personal: PersonalRecords?
    let addSamples: @MainActor (RecordStore) throws -> Void

    /// `id` is `app.` and the path on the web, such as `app.reading`. `directory` is the record type
    /// of a zone header. It finds the zones of this app. `types` says what the app's own record types
    /// mean, such as which field is the title, so that search and an assistant can find them.
    /// `personal` is for an app whose records are single things of the person, such as notes. They lie
    /// in the zone that everyone has.
    public init(
      id: String, directory: String, types: JSON? = nil, personal: PersonalRecords? = nil,
      addSamples: @escaping @MainActor (RecordStore) throws -> Void
    ) {
      (self.id, self.directory, self.types) = (id, directory, types)
      (self.personal, self.addSamples) = (personal, addSamples)
    }
  }

  /// Chooses where records come from: the server of whoever is signed in, or samples that vanish
  /// with the app. `AppFrame` keeps it up to date.
  @MainActor @Observable public final class AppSession {
    public let account = AccountStore()
    public let preferences = Preferences()
    /// Nil while nobody is signed in and no samples are open.
    public private(set) var store: RecordStore?
    /// Photos and weather from this person's server. Samples look nothing up.
    public private(set) var world = World()
    /// Nil while nobody is signed in. Samples stay on the device, so nobody can answer about them.
    public private(set) var assistant: Assistant?
    public private(set) var isDemo = false
    @ObservationIgnored private let app: AppInfo
    @ObservationIgnored private var opened: String?
    /// Where everything of this person is kept on the device. It goes with their account.
    public private(set) var folder: URL?

    public init(_ app: AppInfo) {
      self.app = app
      account.onDeletion = { [weak self] in self?.erase() }
      ProblemWatch.shared.start(app: app.id.replacing(/^app\./, with: ""))
    }

    /// Someone who deleted their account leaves nothing on the device either.
    private func erase() {
      guard let folder else { return }
      close()
      let files = FileManager.default
      try? files.removeItem(at: folder)
      // Its name is the address of the server. Someone else may have records there.
      let server = folder.deletingLastPathComponent()
      if (try? files.contentsOfDirectory(atPath: server.path))?.isEmpty == true {
        try? files.removeItem(at: server)
      }
    }

    public func openSamples() {
      let samples = RecordStore()
      do { try app.addSamples(samples) } catch { assertionFailure("\(error)") }
      close()
      (store, isDemo) = (samples, true)
    }

    /// Leaves the samples, or lets go of the records of someone who signed out.
    public func close() {
      store?.pause()
      (store, world, opened, folder, isDemo) = (nil, World(), nil, nil, false)
      assistant?.stop()
      assistant = nil
    }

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
          folder: folder, account: user.id, directory: app.directory,
          server: AccountServer(account: account), personal: app.personal,
          home: app.personal == nil ? nil : user.zoneId)
      else { return }
      (self.store, self.folder, opened) = (store, folder, key)
      world = World { [account] path, method, body in
        try await account.data(path, method: method, body: body)
      }
      // The main app is `app.home`, and it looks at everything.
      let path = app.id.replacing(/^app\./, with: "")
      assistant = Assistant(account, app: path == "home" ? nil : path, person: key)
      store.resume()
      learnAssistant()
      Task { await declare(for: key) }
      sendProblems()
    }

    /// What ended the app before goes to the server of this person, and nowhere else.
    private func sendProblems() {
      Task { [account] in
        await ProblemWatch.shared.send { try await account.data("me/problems", method: "POST", body: $0) }
      }
    }

    func resume() {
      store?.resume()
      learnAssistant()
      if let opened {
        Task { await declare(for: opened) }
        sendProblems()
      }
    }
    func pause() { store?.pause() }
    /// Someone may have chosen a model on another device in the meantime.
    private func learnAssistant() {
      if let assistant { Task { await assistant.update() } }
    }

    /// Tells the server what the app's record types mean. Once for each person and version, so that
    /// taking it out on the server lasts.
    private func declare(for person: String) async {
      guard let types = app.types else { return }
      let manifest: JSON = ["version": 2, "appId": .string(app.id), "types": types]
      let encoder = JSONEncoder()
      encoder.outputFormatting = .sortedKeys
      guard let body = try? encoder.encode(manifest) else { return }
      let mark = person + " " + String(decoding: body, as: UTF8.self)
      let defaults = UserDefaults.standard
      guard opened == person, defaults.string(forKey: "tupa.types") != mark else { return }
      // The records work without it. The next visit tries again.
      guard (try? await account.data("me/apps/" + app.id, method: "PUT", body: body)) != nil else {
        return
      }
      defaults.set(mark, forKey: "tupa.types")
    }
  }

  extension AccountStore {
    /// Everything of this person in every app on their server, as one ZIP file.
    func saveCopy() async throws -> URL {
      let day = Date.now.formatted(.iso8601.year().month().day())
      return try await saveAccountCopy(from: AccountServer(account: self), named: "tupa-" + day)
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
#endif
