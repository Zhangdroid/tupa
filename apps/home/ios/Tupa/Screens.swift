import HomeCore
import SwiftUI
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// What the pages of one person need.
@MainActor final class Room {
  let library: Library
  let uploads: Uploads
  let pictures: Pictures
  let watch: ServerWatch
  /// The last answers of the server. iOS may clear them, and signing out does.
  private let answers: URL

  init?(_ session: AppSession) {
    guard let folder = session.folder, let user = session.account.user else { return nil }
    let account = session.account
    let server = DataServer { path, method, zone, body in
      do {
        return try await account.data(path, method: method, zone: zone, body: body)
      } catch let error as AccountError {
        throw switch error {
        case .signedOut, .accountChanged: DataFailure.signedOut
        case .rejected(let status, let code): DataFailure.refused(status: status, code: code)
        case .unreachable: DataFailure.offline
        default: DataFailure.invalid
        }
      }
    }
    answers = .cachesDirectory.appending(path: "answers/" + user.id, directoryHint: .isDirectory)
    library = Library(server: server, folder: answers)
    pictures = Pictures(library.server)
    watch = ServerWatch(server)
    guard
      let uploads = try? Uploads(
        folder: folder.appending(path: "uploads", directoryHint: .isDirectory), zone: user.zoneId,
        server: server, look: { readCamera($0) })
    else { return nil }
    self.uploads = uploads
  }

  func close() {
    uploads.close()
    library.close()
    try? FileManager.default.removeItem(at: answers)
  }
}

/// How the server is doing. Only its administrator learns that.
@MainActor @Observable final class ServerWatch {
  private(set) var status: ServerStatus?
  private(set) var recovery: RecoveryStatus?
  private(set) var report: StorageCheck?
  private(set) var checkFailed = false

  func checkStorage() async {
    report = nil
    checkFailed = false
    async let jobs = try? server.recovery()
    report = try? await server.checkStorage()
    recovery = await jobs
    checkFailed = report == nil
  }

  /// It did not answer the last time.
  private(set) var isAway = false
  /// What broke lately, in the apps or in the server.
  private(set) var problems: [Problem] = []
  private let server: DataServer
  init(_ server: DataServer) { self.server = server }

  func look() async {
    // A server that is older than this list has none.
    async let found = try? server.problems()
    async let jobs = try? server.recovery()
    do {
      let now = try await server.status()
      (status, isAway, problems) = (now, false, await found ?? [])
      recovery = await jobs
    } catch {
      if !Task.isCancelled { (status, isAway) = (nil, true) }
    }
  }

  func forget(_ problem: Problem) async {
    do {
      try await server.forget(problem)
      problems.removeAll { $0.id == problem.id }
    } catch {
      // The page then says what is there, or that nobody answers.
      await look()
    }
  }
}

/// A page on top of the first one.
enum Place: Hashable {
  case bin
  /// The ID of the zone of a trip.
  case inside(String)
}

struct Screens: View {
  @Environment(AppSession.self) private var session
  @State private var room: Room?

  var body: some View {
    ZStack {
      if let room {
        Rooms(room: room)
          .environment(room.library).environment(room.uploads).environment(room.pictures)
          .environment(room.watch)
          .id(ObjectIdentifier(room))
      }
    }
    .onChange(of: session.folder, initial: true) {
      room?.close()
      room = Room(session)
    }
    .onDisappear { room?.close() }
  }
}

private struct Rooms: View {
  let room: Room
  @State private var path: [Place] = []
  @Environment(AppSession.self) private var session
  @Environment(\.scenePhase) private var phase

  var body: some View {
    NavigationStack(path: $path) {
      HomeScreen(path: $path)
        .toolbar(.hidden, for: .navigationBar)
        .containerBackground(.clear, for: .navigation)
        .navigationDestination(for: Place.self) { place in
          Group {
            switch place {
            case .bin: BinScreen()
            case .inside(let zone): InsideScreen(zoneID: zone, path: $path)
            }
          }
          .background { Color.page.ignoresSafeArea() }
          .toolbarTitleDisplayMode(.inline)
        }
    }
    // The wall stands on every page here.
    .coversPicture()
    .environment(
      \.words, Words(t, locale: session.preferences.locale(language: t.language))
    )
    .task(id: room.library.version) { await room.library.load() }
    .task(id: phase) {
      if phase == .active, session.account.user?.admin == true { await room.watch.look() }
    }
    .onChange(of: room.uploads.changes) { room.library.changedOften() }
    .onChange(of: phase) {
      switch phase {
      case .active:
        room.uploads.resume()
        room.library.changed()
      case .background: finishSoon()
      default: break
      }
    }
  }

  /// iOS gives about half a minute, which is enough for the last few photos.
  private func finishSoon() {
    guard room.uploads.waiting > 0 else { return }
    let app = UIApplication.shared
    var task = UIBackgroundTaskIdentifier.invalid
    func end() {
      app.endBackgroundTask(task)
      task = .invalid
    }
    task = app.beginBackgroundTask { end() }
    Task {
      while task != .invalid, room.uploads.waiting > 0, room.uploads.stopped == nil {
        try? await Task.sleep(for: .seconds(1))
      }
      if task != .invalid { end() }
    }
  }
}

extension EnvironmentValues {
  @Entry var words = Words(t, locale: .autoupdatingCurrent)
}
