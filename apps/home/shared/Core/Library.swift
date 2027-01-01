import Foundation
import Observation
import Synchronization
import TupaRecords

/// What the pages show, besides the list itself.
public struct Overview: Hashable, Sendable {
  public var inventory: Inventory
  public var doors: [Door]
  /// Where the assistant inside the apps sends what it reads. Nothing while it is off.
  public var assistant: String?

  public var zones: [Inventory.Zone] { inventory.zones }
  public var things: Int { zones.reduce(0) { $0 + $1.things } }
  public var bytes: Int { zones.reduce(0) { $0 + $1.bytes } }
  public func zone(of record: Record) -> Inventory.Zone? { zones.first { $0.id == record.zoneId } }
  /// Who else can open this one thing. The record that stands for a trip opens all of it.
  public func readers(of record: Record) -> [Reader] {
    guard let zone = zone(of: record) else { return [] }
    return HomeCore.readers(
      of: zone, doors: doors, record: zone.header?.id == record.id ? nil : record)
  }
  /// Who can open new things of these types among those of the person, also the first of its kind.
  public func readers(ofNew types: Set<String>) -> [Reader] {
    guard var home = zones.first(where: \.personal) else { return [] }
    return types.sorted().flatMap { type in
      home.types = [Inventory.TypeCount(type: type, count: 1)]
      // One picked record says nothing about new ones.
      return HomeCore.readers(of: home, doors: doors.filter { $0.ids == nil })
    }
  }
}

/// Everything of one person, as the server last told it.
@MainActor @Observable public final class Library {
  public private(set) var overview: Overview?
  /// Nothing can be shown, not even from the last visit.
  public private(set) var failed = false
  /// Grows when something may have changed. Pages read again then.
  public private(set) var version = 0
  public let server: DataServer
  let memory: DataServer
  private let login: AnswerLogin
  @ObservationIgnored private var soon: Task<Void, Never>?

  /// `folder` keeps the last answers, so the pages are there at once and without a connection.
  public init(server: DataServer, folder: URL) {
    let login = AnswerLogin()
    self.login = login
    self.server = server.remembering(in: folder, login: login)
    memory = .remembered(in: folder, login: login)
  }

  /// Stop late requests before the account adapter removes this person's cache.
  public func close() {
    login.open.withLock { $0 = false }
    soon?.cancel()
    overview = nil
  }

  public func load() async {
    if overview == nil, let answer = try? await Self.read(memory), login.open.withLock({ $0 }) {
      overview = answer
    }
    do {
      let next = try await Self.read(server)
      if Task.isCancelled || !login.open.withLock({ $0 }) { return }
      (overview, failed) = (next, false)
    } catch {
      if !Task.isCancelled {
        if refusesAccess(error) { overview = nil }
        failed = overview == nil
      }
    }
  }
  public func changed() { version += 1 }
  /// The same for something that happens often, such as each file of many.
  public func changedOften() {
    guard soon == nil else { return }
    soon = Task { [weak self] in
      try? await Task.sleep(for: .seconds(2.5))
      self?.soon = nil
      self?.changed()
    }
  }

  /// What came with the last files, the newest first and only a few of them. The app can stay open for
  /// days, and after an hour nobody would call them new.
  public func arrived(_ ids: [String], now: Date = .now) async throws -> [Item] {
    let ids = Array(ids.suffix(5).reversed())
    if ids.isEmpty { return [] }
    var query = Query(view: .entries)
    query.within = [.init(ids: ids)]
    let items = try await server.records(query).items.filter { item in
      item.record.changed.map { now.timeIntervalSince($0) < 3600 } ?? false
    }
    return ids.compactMap { id in items.first { $0.id == id } }
  }

  private static func read(_ server: DataServer) async throws -> Overview {
    // Who can open what must be right, so a failure there fails the page.
    async let inventory = server.inventory()
    async let doors = server.doors()
    async let assistant = try? server.assistant()
    return try await Overview(inventory: inventory, doors: doors, assistant: assistant ?? nil)
  }
}

/// The question behind a list.
public enum Question: Hashable, Sendable {
  case bin
  case things(Query)
}

public enum Who: String, CaseIterable, Sendable { case all, people, apps }

extension Question {
  /// Missing where every type is asked for.
  public var types: [String]? {
    guard case .things(let query) = self else { return nil }
    return query.types
  }

  /// `inside` looks into a trip, and `kind` lists single records. `reader` is the only one of `who`
  /// whose things are asked for.
  public static func list(
    of overview: Overview, kind: Kind?, who: Who, search: String, inside: Inventory.Zone? = nil,
    also: Query.Also? = nil, reader: Reach? = nil
  ) -> Question {
    let search = search.trimmingCharacters(in: .whitespacesAndNewlines)
    // Whoever looks for words also means what is inside a trip.
    let isWhole = kind == nil && inside == nil && search.isEmpty
    var query = Query(view: isWhole ? .things : .entries)
    query.types = kind?.types
    if !search.isEmpty {
      (query.q, query.also) = (String(search.prefix(256)), also)
      (query.similar, query.by) = (true, "name")
    }
    let zones = inside.map { [$0] } ?? overview.zones
    if who == .people { query.shared = true }
    if who == .apps {
      query.within = appScopes(
        zones, doors: reader?.doors ?? overview.doors, view: query.view)
    } else if who == .people, let reader {
      query.within = reader.shared(among: zones).map { .init(zoneId: $0.id) }
    } else if let inside {
      query.within = [.init(zoneId: inside.id)]
    }
    return .things(query)
  }
}

/// One list that grows while it is read.
@MainActor @Observable public final class Listing {
  /// Nothing until the first answer.
  public private(set) var items: [Item]?
  /// What the items answer, which stays while the next question is on its way.
  public private(set) var question: Question?
  public private(set) var failed = false
  public private(set) var hasMore = false
  /// The typed words and those that were found instead.
  public private(set) var meant: (typed: String, found: String)?
  @ObservationIgnored private var next: Page.Cursor?
  @ObservationIgnored private var asked: Question?
  @ObservationIgnored private var isLoading = false
  private let library: Library
  public init(_ library: Library) { self.library = library }

  private static func page(_ server: DataServer, _ question: Question, _ after: Page.Cursor?)
    async throws -> Page
  {
    switch question {
    case .bin: return try await server.bin(after: after)
    case .things(var query):
      query.after = after
      do { return try await server.records(query) } catch {
        // A server from before this looks for the words alone.
        switch error {
        case DataFailure.refused(status: 400, code: _), DataFailure.offline: break
        default: throw error
        }
        guard query.duplicates == nil, query.by == nil || query.by == "name",
          query.also != nil || query.by == "name"
        else { throw error }
        (query.also, query.similar, query.by) = (nil, nil, nil)
        return try await server.records(query)
      }
    }
  }
  private func take(
    _ question: Question, _ items: [Item], _ next: Page.Cursor?, _ found: String?
  ) {
    (self.question, self.items, self.next, failed) = (question, items, next, false)
    hasMore = next != nil
    if case .things(let query) = question, let typed = query.q, let found {
      meant = (typed, found)
    } else {
      meant = nil
    }
  }

  /// Asks again when the question is the same, for as much as was read before.
  public func show(_ question: Question) async {
    asked = question
    let isSame = question == self.question
    if !isSame, let page = try? await Self.page(library.memory, question, nil), asked == question {
      take(question, page.items, page.next, page.meant)
    }
    do {
      var items: [Item] = []
      var known = Set<String>()
      var next: Page.Cursor?
      var found: String?
      let count = isSame ? self.items?.count ?? 0 : 0
      repeat {
        let page = try await Self.page(library.server, question, next)
        items += page.items.filter { known.insert($0.location).inserted }
        (next, found) = (page.next, page.meant)
      } while next != nil && items.count < count
      if asked == question, !Task.isCancelled { take(question, items, next, found) }
    } catch {
      if asked == question, !Task.isCancelled {
        if refusesAccess(error) { forget() }
        failed = self.question != question
      }
    }
  }

  private func forget() {
    (question, items, next, meant, hasMore) = (nil, nil, nil, nil, false)
    failed = true
  }

  public func more() async {
    guard let question, question == asked, let from = next, !isLoading else { return }
    isLoading = true
    defer { isLoading = false }
    let page: Page
    do {
      page = try await Self.page(library.server, question, from)
    } catch {
      if next == from, self.question == question, refusesAccess(error) { forget() }
      return
    }
    guard next == from, self.question == question else { return }
    var known = Set((items ?? []).map(\.location))
    take(
      question, (items ?? []) + page.items.filter { known.insert($0.location).inserted }, page.next, page.meant)
  }
}

private func statusOf(_ error: Error) -> Int {
  switch error {
  case DataFailure.offline: 0
  case DataFailure.signedOut: 401
  case DataFailure.refused(let status, _): status
  default: -1
  }
}

private func refusesAccess(_ error: Error) -> Bool {
  AnswerPolicy.decide(current: true, status: statusOf(error)) == .forget
}

/// Serialize local cache access with sign-out. No lock is held across the network.
private final class AnswerLogin: Sendable {
  let open = Mutex(true)
}

extension DataServer {
  /// The address of the provider that the assistant uses.
  func assistant() async throws -> String? {
    let data = try await send("assistant", "GET", nil, nil)
    return try? JSONDecoder().decode(JSON.self, from: data)["settings"]?["host"]?.string
  }

  /// The name under which an answer is kept, for those that only read.
  private static func name(_ path: String, _ method: String, _ zone: String?, _ body: Data?)
    -> String?
  {
    // How the server is doing is only worth saying while it answers.
    if path == "me/server" || path.hasPrefix("me/server/") { return nil }
    let isRead =
      method == "GET"
      ? path.hasPrefix("me/") || path == "assistant" || path.hasSuffix("/thumbnail")
      : method == "POST" && ["me/data/records", "me/data/bin"].contains(path)
    return isRead
      ? sha256(Data([path, zone ?? ""].joined(separator: "\n").utf8) + (body ?? Data())) : nil
  }
  /// Keeps the last answer to every question, and gives it while there is no connection.
  public func remembering(in folder: URL) -> DataServer {
    remembering(in: folder, login: AnswerLogin())
  }
  fileprivate func remembering(in folder: URL, login: AnswerLogin) -> DataServer {
    let send = send
    return DataServer { path, method, zone, body in
      guard login.open.withLock({ $0 }) else { throw DataFailure.signedOut }
      guard let name = Self.name(path, method, zone, body) else {
        return try await send(path, method, zone, body)
      }
      let file = folder.appending(path: name)
      let data: Data
      do {
        data = try await send(path, method, zone, body)
      } catch {
        return try login.open.withLock { open in
          switch AnswerPolicy.decide(current: open, status: statusOf(error)) {
          case .cached:
            if let bytes = try? Data(contentsOf: file) { return bytes }
          case .forget: try? FileManager.default.removeItem(at: file)
          default: break
          }
          throw open ? error : DataFailure.signedOut
        }
      }
      return try login.open.withLock { open in
        guard AnswerPolicy.decide(current: open, status: 200) == .fresh else {
          throw DataFailure.signedOut
        }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? data.write(to: file, options: .atomic)
        return data
      }
    }
  }
  fileprivate static func remembered(in folder: URL, login: AnswerLogin) -> DataServer {
    DataServer { path, method, zone, body in
      try login.open.withLock { open in
        guard open else { throw DataFailure.signedOut }
        guard let name = Self.name(path, method, zone, body),
          let data = try? Data(contentsOf: folder.appending(path: name))
        else { throw DataFailure.offline }
        return data
      }
    }
  }
}
