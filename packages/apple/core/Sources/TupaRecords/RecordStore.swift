import Foundation
import Observation
import TupaCore

/// `blocked` means the server refused an edit. The edit stays on the device.
public enum SyncState: String, Sendable {
  case synced, syncing, offline, blocked
  case signedOut = "signed-out"
  /// Samples in memory, without a server.
  case demo

  fileprivate var wire: Int32 {
    switch self {
    case .synced: 0
    case .syncing: 1
    case .offline: 2
    case .blocked: 3
    case .signedOut: 4
    case .demo: 5
    }
  }
}

public struct SyncDisplay: Sendable {
  fileprivate let flags: Int32
  public var allowsEmpty: Bool { flags & 1 != 0 }
  public var showsNotice: Bool { flags & 2 != 0 }
  public var offersRetry: Bool { flags & 4 != 0 }
  public var allowsSync: Bool { flags & 8 != 0 }
  public var waiting: Bool { flags & 16 != 0 }
}

/// Why a request had no answer that can be used.
public enum ServerFailure: Error, Equatable, Sendable {
  case unreachable
  case signedOut
  case refused(status: Int)
  /// The answer does not follow the protocol.
  case invalid
}

/// Sends requests as the signed-in person. `path` starts after `/v1/`.
public protocol RecordServer: Sendable {
  func send(_ path: String, method: String, zone: String?, body: Data?) async throws -> Data
}

/// For an app whose records are single things of the person, such as photos. They lie in the zone that
/// everyone has, `RecordStore.home`, where any other app finds them too. Without it, an app has zones
/// of its own.
public struct PersonalRecords: Sendable {
  let types: Set<String>
  let beside: String?
  /// `types` are what the app shows. What else lies in the zone stays off this device. `beside` is the
  /// header of zones of another app, such as `tupa.trip`. The store has them too, to read only.
  public init(types: Set<String>, beside: String? = nil) {
    (self.types, self.beside) = (types, beside)
  }
}

/// What a screen needs from storage. Reads and writes the device's own copy, and syncs with the
/// server whenever it can.
@MainActor @Observable public final class RecordStore {
  /// Headers and participants are sufficient for a list of trips.
  public private(set) var directoryRecords: [Record] = []
  @ObservationIgnored private var deferred: Set<String> = []
  @ObservationIgnored private var snapshot: [Record]?
  private var revision = 0

  /// Explicit whole-library reads remain available to single-list consumers.
  public var records: [Record] {
    _ = revision
    if let snapshot { return snapshot }
    do {
      let full = deferred.isEmpty ? [:] : try files?.load(live: true) ?? [:]
      let rows = others + views.keys.sorted().flatMap { id -> [Record] in
        if deferred.contains(id) { return full[id].map { visible($0, id) } ?? [] }
        return views[id] ?? []
      }
      snapshot = rows
      return rows
    } catch { return [] }
  }

  /// Read only the requested zone. A failed read never becomes an empty writable base.
  public func records(in id: String) -> [Record] {
    _ = revision
    guard deferred.contains(id) else { return views[id] ?? [] }
    guard let zone = try? complete(id) else { return [] }
    return visible(zone, id)
  }

  private func complete(_ id: String) throws -> Zone {
    guard var zone = zones[id] else { throw RecordError.notFound }
    if deferred.contains(id) {
      guard let saved = try files?.load(detail: id, live: true)[id] else { throw ServerFailure.invalid }
      zone.base = saved.base
      if let changes = dirty[id] { zone.base.merge(changes) { _, latest in latest } }
    }
    return zone
  }

  public private(set) var pending = 0
  public enum Blocker: String, Sendable { case attachment, viewOnly, behind }
  public private(set) var blockedBy: Blocker?
  public private(set) var lastSync: Date?
  public var display: SyncDisplay {
    SyncDisplay(flags: tupa_sync_display(state.wire, lastSync == nil ? 0 : 1))
  }
  public private(set) var state: SyncState
  /// Zones of other people that this person joined. Their own have no entry.
  public private(set) var joined: [String: JoinedZone] = [:]
  /// Called when someone took away the access to a joined zone, with the records it had.
  @ObservationIgnored public var onLost: (([Record]) -> Void)?

  @ObservationIgnored private var zones: [String: Zone] = [:]
  /// Confirmed changes since the last durable cursor, including batched pull pages.
  @ObservationIgnored private var dirty: [String: [String: Record]] = [:]
  /// Zones already shown, so an edit does not work out every other trip again.
  @ObservationIgnored private var views: [String: [Record]] = [:]
  /// A new invitation to the same zone must not accept an earlier download.
  @ObservationIgnored private var downloads: [String: UUID] = [:]
  /// Files of samples, by their SHA-256.
  @ObservationIgnored private var memory: [String: Data] = [:]
  /// The zone that this person has from the start. Records in memory have one too.
  @ObservationIgnored public let home: String?
  @ObservationIgnored private let personal: PersonalRecords?
  /// Headers of another app, and when the server was last asked for them.
  @ObservationIgnored private var others: [Record] = []
  @ObservationIgnored private var needsHeaderSave = false
  @ObservationIgnored private var askedOthers = Date.distantPast
  /// Whose records these are.
  @ObservationIgnored public let account: String
  @ObservationIgnored private let history: SyncHistory?
  @ObservationIgnored private let device: String
  @ObservationIgnored private let files: ZoneFiles?
  @ObservationIgnored private let server: (any RecordServer)?
  @ObservationIgnored private let directory: String
  @ObservationIgnored private var running: Task<Void, Never>?
  /// Zones whose last sync did not get through.
  @ObservationIgnored private var troubled: Set<String> = []
  @ObservationIgnored private var again = false
  @ObservationIgnored private var polling: Task<Void, Never>?
  @ObservationIgnored private var retrySeconds: Int32 = 0

  /// `folder` belongs to one person on one server. `directory` is the record type of a zone header,
  /// such as `tupa.trip`. It finds the zones of this app. With `personal`, the records lie in the zone
  /// `home` instead, and `directory` is one of their types.
  public init(
    folder: URL, account: String, directory: String, server: any RecordServer,
    personal: PersonalRecords? = nil, home: String? = nil
  ) throws {
    let files = try ZoneFiles(folder: folder, profile: account + "/" + directory)
    self.files = files
    self.server = server
    self.account = account
    self.directory = directory
    device = files.device
    state = .syncing
    (self.personal, self.home) = (home == nil ? nil : personal, home)
    history = SyncHistory(folder: folder, profile: account + "/" + directory)
    lastSync = history?.read()
    zones = try files.load(directory: self.personal == nil ? directory : "", live: true)
    deferred = Set(zones.keys)
    if let personal = self.personal, let home {
      others = files.others()
      if zones[home]?.types != personal.types {
        var zone = zones[home] == nil ? Zone() : try complete(home)
        zone.select(personal.types)
        try files.save(zone, id: home)
        zones[home] = zone
        deferred.remove(home)
      }
    }
    refresh(Array(zones.keys))
  }

  /// Keeps records in memory, for samples, previews and tests.
  public init() {
    history = nil
    files = nil
    server = nil
    account = "demo"
    directory = ""
    device = uuid7()
    state = .demo
    let home = uuid7()
    (personal, self.home) = (nil, home)
    zones[home] = Zone()
  }

  /// Starts a private zone whose first record is `header`. Returns once it is saved on the device.
  @discardableResult
  public func createZone(_ label: String, header: NewRecord, more: [NewRecord] = []) throws
    -> (zoneId: String, id: String)
  {
    guard personal == nil else { throw RecordError.notFound }
    let zoneId = uuid7()
    var zone = Zone()
    // The server requires a unique name. Apps show the title of the header.
    zone.name = "\(label) · \(zoneId.suffix(10))"
    let writes = ([header] + more).map {
      Write.create(type: $0.type, $0.payload, id: $0.id, file: $0.file)
    }
    let created = try zone.append(
      shelve(writes, in: &zone, zoneId), zoneId: zoneId, account: account, device: device)
    try save(zone, zoneId)
    edited()
    return (zoneId, created[0])
  }

  public struct PendingRecord: Sendable {
    public let id: String
    public let operations: [String]
    public let paused: Bool
    public let revisionConflict: Bool
    public let supersededFields: Int
    public let deletionSuperseded: Bool
  }

  public enum Recovery: Int32, Sendable { case export, pause, retry }

  public func pendingRecords(_ zoneID: String) -> [PendingRecord] {
    guard let zone = zones[zoneID], zone.joined?.role != .view,
      files?.isHeld(zoneID) != true else { return [] }
    return Dictionary(grouping: zone.queue, by: \.id).compactMap { id, edits in
      if let types = zone.types, !types.contains(zone.type(of: id) ?? "") { return nil }
      var fields = 0
      var deletion = false
      _ = Zone.fieldEvidence(edits, confirmed: zone.base[id]) { key in
        if key == "deleted" { deletion = true } else { fields += 1 }
      }
      return PendingRecord(
        id: id, operations: edits.map(\.op), paused: zone.paused?.contains(id) == true,
        revisionConflict: Zone.revisionConflict(edits, confirmed: zone.base[id]?.updatedAt),
        supersededFields: fields, deletionSuperseded: deletion)
    }.sorted { $0.id < $1.id }
  }

  /// Only export local operations. Never include the confirmed record or cached files.
  @discardableResult
  public func recover(_ action: Recovery, _ review: PendingRecord, in zoneID: String) throws -> Data? {
    guard var zone = zones[zoneID], files?.isHeld(zoneID) != true else { throw RecordError.notFound }
    let edits = zone.queue.filter { $0.id == review.id }
    let same = !edits.isEmpty && edits.map(\.op) == review.operations
    let selected = zone.types?.contains(zone.type(of: review.id) ?? "") ?? true
    let writable = tupa_writable(zone.joined?.role == .view ? 1 : 0, selected ? 1 : 0,
      personal == nil || home == zoneID ? 1 : 0, 0)
    switch tupa_recovery(action.rawValue, writable, same ? 1 : 0, running == nil ? 0 : 1) {
    case 1:
      struct Copy: Encodable { let version = 1; let operations: [Edit] }
      let own = edits.map { change in
        var edit = change
        edit.expected = nil
        return edit
      }
      return try JSONEncoder().encode(Copy(operations: own))
    case 2: zone.paused = (zone.paused ?? []).union([review.id])
    case 3: zone.paused?.remove(review.id)
    default: throw RecordError.notFound
    }
    try save(zone, zoneID)
    edited()
    return nil
  }

  /// Applies all writes, or none. Returns the ids of the created records.
  @discardableResult
  public func write(_ zoneId: String, _ writes: [Write]) throws -> [String] {
    var zone = try complete(zoneId)
    // Check every edit before shelving any attachment.
    var newTypes: [String: String] = [:]
    for write in writes {
      let type: String?
      switch write {
      case .create(let kind, _, let id, _):
        type = kind
        if let id { newTypes[id] = kind }
      case .update(let id, _, _, _), .remove(let id), .restore(let id):
        type = newTypes[id] ?? zone.type(of: id)
      }
      let selected = personal?.types.contains(type ?? "") ?? true
      guard tupa_writable(zone.joined?.role == .view ? 1 : 0, selected ? 1 : 0,
        personal == nil || home == zoneId ? 1 : 0, 0) == 1 else { throw RecordError.notFound }
    }
    let created = try zone.append(
      shelve(writes, in: &zone, zoneId), zoneId: zoneId, account: account, device: device)
    try save(zone, zoneId)
    edited()
    return created
  }

  /// Puts the files away first. The records then only name them.
  private func shelve(_ writes: [Write], in zone: inout Zone, _ id: String) throws -> [Write] {
    try writes.map { write in
      let data: Data
      switch write {
      case .create(_, _, _, let file?), .update(_, _, _, let file?): data = file
      default: return write
      }
      let hash = sha256(data)
      if let files {
        try files.keep(data, as: hash, zone: id)
        zone.uploads = (zone.uploads ?? []).filter { $0 != hash } + [hash]
      } else {
        memory[hash] = data
      }
      let name: Payload = ["assetId": .string(hash)]
      switch write {
      case .create(let type, let payload, let id, _):
        return .create(type: type, payload.merging(name) { $1 }, id: id)
      case .update(let id, let patch, let unset, _):
        return .update(
          id: id, patch.merging(name) { $1 }, unset: unset.filter { $0 != "assetId" })
      default: return write
      }
    }
  }

  private func access(to zone: String, hash: String) -> (@MainActor @Sendable () -> Bool)? {
    guard isOpen(zone), Self.isName(hash) else { return nil }
    if downloads[zone] == nil { downloads[zone] = UUID() }
    let ticket = downloads[zone]
    return { self.downloads[zone] == ticket && self.isOpen(zone) && !Task.isCancelled }
  }

  /// The file that a record of this zone names in `assetId`. Nil when it cannot be reached.
  public func file(_ hash: String, in zone: String) async -> Data? {
    guard let current = access(to: zone, hash: hash) else { return nil }
    if let known = memory[hash] { return known }
    if let known = await files?.read(hash, zone: zone) { return current() ? known : nil }
    guard current(), let server,
      let data = try? await server.send("assets/" + hash, method: "GET", zone: zone, body: nil),
      current(),
      await files?.take(
        data, as: hash, zone: zone, room: personal == nil ? nil : 300_000_000,
        canKeep: current,
        canEvict: { candidate in
          current() && self.zones[zone]?.uploads?.contains(candidate) != true
        }) == true, current()
    else { return nil }
    return data
  }
  /// Whether this person may still open the zone, as their own, a joined one or one beside the app.
  private func isOpen(_ zone: String) -> Bool {
    zones[zone] != nil || others.contains { $0.zoneId == zone }
  }
  /// It becomes the name of a file.
  private static func isName(_ hash: String) -> Bool {
    hash.count == 64 && hash.allSatisfy(\.isHexDigit)
  }

  /// The small copy of a photo. Nil when there is none yet, or when it cannot be reached.
  public func thumbnail(_ hash: String, in zone: String) async -> Data? {
    guard let current = access(to: zone, hash: hash) else { return nil }
    if let known = memory["small " + hash] { return known }
    if let known = await files?.small(hash, zone: zone) {
      return current() ? known : nil
    }
    guard current(), let server,
      let data = try? await server.send(
        "assets/\(hash)/thumbnail", method: "GET", zone: zone, body: nil)
    else { return nil }
    guard current() else { return nil }
    await files?.keep(small: data, of: hash, zone: zone, canKeep: current)
    return current() ? data : nil
  }
  /// Keeps a small copy that this device has made, for this one and all others.
  public func keepThumbnail(_ data: Data, of hash: String, in zone: String) async {
    guard let current = access(to: zone, hash: hash) else { return }
    guard server != nil else { return memory["small " + hash] = data }
    await files?.keep(small: data, of: hash, zone: zone, canKeep: current)
    guard current(), zones[zone]?.joined?.role != .view, personal == nil || home == zone else { return }
    // Only other devices gain from it, so a failure here costs nothing now.
    _ = try? await server?.send("assets/\(hash)/thumbnail", method: "PUT", zone: zone, body: data)
  }

  private func save(_ zone: Zone, _ id: String) throws {
    try files?.save(zone, id: id, changed: dirty[id] ?? [:], previous: zones[id])
    dirty[id] = nil
    zones[id] = zone
    refresh([id])
  }

  private func visible(_ zone: Zone, _ id: String) -> [Record] {
    zone.records(id, account: account).values.filter {
      !$0.deleted && (zone.types?.contains($0.type) ?? true)
    }.sorted { $0.id < $1.id }
  }

  private func refresh(_ ids: [String]) {
    snapshot = nil
    revision &+= 1
    for id in ids {
      views[id] = visible(zones[id]!, id)
    }
    let shared = zones.compactMapValues(\.joined)
    if joined != shared { joined = shared }
    directoryRecords = views.keys.sorted().flatMap { views[$0]! }.filter {
      $0.type == directory || $0.type == "tupa.participant" || server == nil
    }
    pending = server == nil ? 0 : zones.values.reduce(0) { $0 + $1.queue.count }
  }

  private func edited() {
    guard server != nil else { return }
    if state == .synced { state = .syncing }
    if polling != nil { Task { await sync() } }
  }

  // MARK: Sync

  /// Sync now and schedule the next poll after the last pass, including manual attempts.
  public func resume() {
    guard server != nil, polling == nil else { return }
    schedule(after: 0)
  }

  private func schedule(after seconds: Int32) {
    polling?.cancel()
    polling = Task { [weak self] in
      if seconds > 0 { try? await Task.sleep(for: .seconds(seconds)) }
      guard !Task.isCancelled, self?.running == nil else { return }
      await self?.sync()
    }
  }

  public func pause() {
    polling?.cancel()
    polling = nil
  }

  /// Uploads waiting edits and fetches what changed elsewhere.
  public func sync() async {
    guard server != nil else { return }
    if let running {
      again = true
      return await running.value
    }
    let task = Task {
      repeat {
        again = false
        await pass()
      } while again
      running = nil
      if polling != nil { schedule(after: retrySeconds > 0 ? retrySeconds : 30) }
    }
    running = task
    await task.value
  }

  private func pass() async {
    var result: SyncState = files?.conflicts.isEmpty == false ? .blocked : .synced
    var reason: Blocker?
    do {
      let plans = try await discover()
      for (id, plan) in plans {
        do {
          troubled.insert(id)
          switch plan {
          case .behind:
            result = .blocked
            reason = .behind
            continue
          case .viewOnly, .unverified:
            try await pull(id)
            result = .blocked
            if plan == .viewOnly && reason == nil { reason = .viewOnly }
          case .pull: try await pull(id)
          case .reconcile: try await reconcile(id)
          case .revoke, .idle: continue
          }
          troubled.remove(id)
        } catch {
          if reason == nil && error as? RecordError == .missingAttachment { reason = .attachment }
          result = explain(error)
          // One refused zone must not stop the others. No connection or no session stops them all.
          if result != .blocked { break }
        }
      }
    } catch {
      result = explain(error)
    }
    if result != .offline { retrySeconds = 0 }
    blockedBy = result == .blocked ? reason : nil
    if state != result { state = result }
    let time = tupa_success(result == .synced ? 1 : 0, Int32(clamping: pending),
      Int64(Date().timeIntervalSince1970 * 1000))
    if time > 0 {
      lastSync = Date(timeIntervalSince1970: Double(time) / 1000)
      if let history { await Task.detached { history.save(time) }.value }
    }
  }

  private func explain(_ error: any Error) -> SyncState {
    let status: Int32 = switch error as? ServerFailure {
    case .signedOut: 401
    case .invalid: -2
    case .refused(let code): Int32(clamping: code)
    default: error as? RecordError == .missingAttachment ? -1 : 0
    }
    switch tupa_failure(status) {
    case 1: return .signedOut
    case 2:
      retrySeconds = tupa_retry_delay(status, Int32(clamping: pending), retrySeconds)
      return .offline
    default: return .blocked
    }
  }

  private struct Page: Decodable {
    struct Entry: Decodable {
      let seq: Int
      let record: Record
    }
    let zoneId: String
    let cursor: Int
    let checkpoint: String?
    let hasMore: Bool
    let items: [Entry]
  }

  private func request<Answer: Decodable & Sendable>(
    _ path: String, method: String = "GET", zone: String? = nil, body: Data? = nil
  ) async throws -> Answer {
    let data = try await server!.send(path, method: method, zone: zone, body: body)
    do { return try JSONDecoder().decode(Answer.self, from: data) } catch {
      throw ServerFailure.invalid
    }
  }

  private func directoryPage(
    count: Int, limit: Int, lastZone: String?, lastID: String?, next: String?, after: String?,
    complete: Bool = true, roles: Bool = true
  ) throws -> Bool {
    var matches = false
    if let next, let lastZone, let lastID,
      UUID(uuidString: lastZone) != nil, UUID(uuidString: lastID) != nil {
      matches = next == lastZone + "." + lastID
    }
    let result = tupa_directory(
      Int32(clamping: count), Int32(limit), next == nil ? 0 : 1,
      (next ?? "") > (after ?? "") ? 1 : 0, matches ? 1 : 0, complete ? 1 : 0, roles ? 1 : 0)
    guard result >= 0 else { throw ServerFailure.invalid }
    return result == 1
  }

  /// Finds zones made on other devices, and those of other people that this person joined. Says
  /// where the server has got to in each.
  private func discover() async throws -> [(String, SyncPlan)] {
    if let personal {
      let (latest, marks) = try await look(personal)
      return try plans(latest, marks: marks, joined: [:], complete: false)
    }
    struct Listing: Decodable {
      struct Item: Decodable { let zoneId: String; let id: String? }
      let items: [Item]
      let next: String?
      /// Older servers do not have it.
      let zones: [String: JoinedZone]?
      /// The last change of each zone. Older servers do not have it, so every zone is asked.
      let latest: [String: Int]?
      let checkpoints: [String: String]?
    }
    var latest: [String: Int] = [:]
    var marks: [String: String] = [:]
    var others: [String: JoinedZone] = [:]
    var found = Set<String>()
    var complete = true
    var after: String?
    repeat {
      let start = after.map { "&after=" + $0 } ?? ""
      let page: Listing = try await request("me/records?type=\(directory)&limit=30&shared=1\(start)")
      complete = try directoryPage(
        count: page.items.count, limit: 30, lastZone: page.items.last?.zoneId,
        lastID: page.items.last?.id, next: page.next, after: after,
        complete: complete, roles: page.zones != nil)
      latest.merge(page.latest ?? [:]) { $1 }
      marks.merge(page.checkpoints ?? [:]) { $1 }
      others.merge(page.zones ?? [:]) { $1 }
      for item in page.items {
        guard UUID(uuidString: item.zoneId) != nil else { throw ServerFailure.invalid }
        found.insert(item.zoneId)
      }
      after = page.next
    } while after != nil
    for id in found where zones[id] == nil {
      let held: Int32 = files?.conflicts.contains(id) == true ? 2 : (files?.isHeld(id) == true ? 1 : 0)
      if tupa_admit(held, others[id] == nil ? 0 : 1) == 1 { zones[id] = Zone() }
    }
    for (id, access) in others where zones[id] != nil && zones[id]!.joined != access {
      var zone = zones[id]!
      if let resumed = try files?.resume(id, as: access) {
        zones[id] = resumed
        refresh([id])
      } else {
        zone.joined = access
        try save(zone, id)
      }
    }
    return try plans(latest, marks: marks, joined: others, complete: complete)
  }

  /// What to do with each zone. Access that is gone is taken away at once.
  private func plans(
    _ latest: [String: Int], marks: [String: String], joined: [String: JoinedZone], complete: Bool
  ) throws -> [(String, SyncPlan)] {
    var plans: [(String, SyncPlan)] = []
    for id in zones.keys.sorted() {
      let zone = zones[id]!
      let plan = syncPlan(
        shared: zone.joined != nil, listed: joined[id] != nil, complete: complete,
        viewer: zone.joined?.role == .view,
        pending: !zone.queue.isEmpty || zone.name != nil || !(zone.uploads ?? []).isEmpty,
        retry: zone.scan != nil || troubled.contains(id), cursor: zone.cursor, latest: latest[id],
        checkpoint: zone.checkpoint, remoteMark: marks[id])
      if plan == .revoke { try lose(id) }
      else if plan != .idle { plans.append((id, plan)) }
    }
    return plans
  }

  /// The same for an app of single things. There is one zone, and the server says where it has got to.
  private func look(_ personal: PersonalRecords) async throws -> ([String: Int], [String: String]) {
    struct Listing: Decodable {
      let items: [Record]
      let next: String?
      let latest: [String: Int]?
      let checkpoints: [String: String]?
    }
    let page: Listing = try await request("me/records?type=\(directory)&limit=1&shared=1")
    // Trips change seldom while someone looks at photos.
    if let type = personal.beside, askedOthers.timeIntervalSinceNow < -300 {
      var found: [Record] = []
      var after: String?
      repeat {
        let start = after.map { "&after=" + $0 } ?? ""
        let page: Listing = try await request("me/records?type=\(type)&limit=100&shared=1\(start)")
        _ = try directoryPage(count: page.items.count, limit: 100, lastZone: page.items.last?.zoneId,
          lastID: page.items.last?.id, next: page.next, after: after)
        found += page.items
        after = page.next
      } while after != nil
      if found != others {
        let removed = Set(others.map(\.zoneId)).subtracting(found.map(\.zoneId))
        others = found
        for id in removed where zones[id] == nil {
          downloads[id] = nil
          files?.forgetBorrowed(id)
        }
        refresh([])
        needsHeaderSave = true
      }
      if needsHeaderSave {
        try files?.save(others: others)
        needsHeaderSave = false
      }
      askedOthers = .now
    }
    return (page.latest ?? [:], page.checkpoints ?? [:])
  }

  /// The owner took the access away, or this person left.
  private func lose(_ id: String) throws {
    let had = views[id] ?? []
    guard let zone = zones.removeValue(forKey: id) else { return }
    downloads[id] = nil
    deferred.remove(id)
    dirty[id] = nil
    views[id] = nil
    refresh([])
    onLost?(had)
    try files?.lock(id, zone: zone)
  }

  private func pull(_ id: String) async throws {
    // Thousands of photos come in many pages. Writing all of them down after each would take minutes.
    // Until then an interruption only means reading some of them again.
    var saved = ContinuousClock.now
    var isUnsaved = false
    defer { if isUnsaved, let zone = zones[id] { try? save(zone, id) } }
    while true {
      let watermark = zones[id]!.cursor
      let cursor = zones[id]!.scan ?? watermark
      let savedMark = zones[id]!.checkpoint
      let proof = savedMark.map { "\(watermark).\($0)" } ?? "1"
      let page: Page = try await request("sync?cursor=\(cursor)&limit=30&checkpoint=\(proof)", zone: id)
      guard page.zoneId == id else { throw ServerFailure.invalid }
      // An edit may have been made while waiting, so start from the zone as it is now.
      var zone = zones[id]!
      var last = cursor
      var changed: [String: Record] = [:]
      for entry in page.items {
        let record = entry.record
        guard record.zoneId == id else { throw ServerFailure.invalid }
        let action = tupa_entry(
          Int64(last), Int64(entry.seq), Int64(watermark),
          record.clocks.values.allSatisfy { $0 <= record.updatedAt } ? 1 : 0,
          zone.types?.contains(record.type) == false ? 0 : 1,
          zone.added?.contains(record.type) == true ? 1 : 0)
        guard action >= 0 else { throw ServerFailure.invalid }
        if action == 1 {
          zone.base[record.id] = record
          changed[record.id] = record
        }
        last = entry.seq
        zone.clock = max(zone.clock, record.updatedAt)
      }
      guard tupa_page(Int64(last), Int64(page.cursor), Int64(watermark),
        Int32(clamping: page.items.count), 30, page.hasMore ? 1 : 0) == 1
      else { throw ServerFailure.invalid }
      if let mark = page.checkpoint,
        mark.utf8.count != 32 || !mark.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) })
      { throw ServerFailure.invalid }
      let decision = tupa_checkpoint(Int64(watermark), Int64(last), savedMark == nil ? 0 : 1,
        page.checkpoint == nil ? 0 : 1, savedMark == page.checkpoint ? 1 : 0)
      guard decision >= 0 else { throw ServerFailure.refused(status: 409) }
      if decision == 1 { zone.checkpoint = page.checkpoint }
      zone.cursor = max(last, watermark)
      zone.scan = last < watermark ? last : nil
      if zone.scan == nil { zone.added = nil }
      if last != cursor {
        dirty[id, default: [:]].merge(changed) { _, newer in newer }
        (zones[id], isUnsaved) = (zone, true)
      }
      if isUnsaved, !page.hasMore || saved.duration(to: .now) > .seconds(1.5) {
        try save(zone, id)
        (saved, isUnsaved) = (.now, false)
      }
      if !page.hasMore { return }
    }
  }

  // A second store can pause an operation or revoke access while a request
  // is in flight. Validate the persisted generation before each outbound write.
  private func checkDispatch(_ id: String) throws {
    guard files?.isHeld(id) != true else { throw ServerFailure.invalid }
  }

  private func reconcile(_ id: String) async throws {
    if let name = zones[id]!.name {
      struct Receipt: Decodable { let id: String }
      try checkDispatch(id)
      let receipt: Receipt = try await request(
        "zones/" + id, method: "PUT", body: JSONEncoder().encode(["name": name]))
      guard receipt.id == id else { throw ServerFailure.invalid }
      var zone = zones[id]!
      zone.name = nil
      try save(zone, id)
    }
    try await pull(id)
    // Edits made from now on wait for the next pass, so a busy editor cannot keep this one going.
    let start = zones[id]!
    var ready = start.queue[...]
    if let types = start.types {
      let created = Set(start.queue.compactMap { edit in
        edit.type.map { types.contains($0) } == true ? edit.id : nil
      })
      ready = start.queue.filter {
        created.contains($0.id) || types.contains(start.base[$0.id]?.type ?? "")
      }[...]
    }
    if let paused = start.paused, !paused.isEmpty {
      ready = ready.filter { !paused.contains($0.id) }[...]
    }
    let held = ready.count < start.queue.count
    var sent = Set<String>()
    while !ready.isEmpty {
      let current = zones[id]!
      let batch = try Self.batch(ready)
      guard !batch.isEmpty else { throw ServerFailure.invalid }
      let sources = Set(batch.compactMap { $0.patch["assetId"]?.string })
        .intersection(current.uploads ?? [])
      for hash in sources where sent.insert(hash).inserted {
        guard let data = files?.file(hash, zone: id), sha256(data) == hash else {
          throw RecordError.missingAttachment
        }
        try checkDispatch(id)
        _ = try await server!.send("assets/" + hash, method: "PUT", zone: id, body: data)
      }
      struct Receipts: Decodable { let items: [Record] }
      struct Operations: Encodable { let operations: [Edit]; let checkpoint: String? }
      let proof = current.checkpoint.map { "\(current.cursor).\($0)" }
      let body = try JSONEncoder().encode(Operations(operations: batch, checkpoint: proof))
      try checkDispatch(id)
      let receipts: Receipts = try await request("sync", method: "POST", zone: id, body: body)
      var ids: Int32 = 0
      var zonesMatched: Int32 = 0
      for (index, pair) in zip(batch, receipts.items).enumerated() {
        if pair.0.id == pair.1.id { ids |= 1 << index }
        if pair.1.zoneId == id { zonesMatched |= 1 << index }
      }
      guard tupa_receipts(Int32(batch.count), Int32(clamping: receipts.items.count), ids, zonesMatched) == 1
      else { throw ServerFailure.invalid }
      // A receipt can predate edits from another device. Wait for the feed before letting go.
      try await pull(id)
      var zone = zones[id]!
      let count = Int32(batch.count)
      let confirmed = zone.confirmation(batch)
      guard tupa_settle(count, confirmed, 0) == 2 else { throw ServerFailure.invalid }
      let retired = Set(batch.map(\.op))
      zone.queue.removeAll { retired.contains($0.op) }
      // Include edits made while waiting for the server. Save both lists atomically.
      if !sources.isEmpty {
        let needed = Set(zone.queue.compactMap { $0.patch["assetId"]?.string })
        zone.uploads = zone.uploads?.filter {
          !sources.contains($0) || tupa_settle(count, confirmed, needed.contains($0) ? 1 : 0) != 2
        }
      }
      try save(zone, id)
      ready = ready.dropFirst(batch.count)
    }
    if held { throw ServerFailure.refused(status: 403) }
  }

  private static func batch(_ queue: ArraySlice<Edit>) throws -> [Edit] {
    var size = 0
    var result: [Edit] = []
    for edit in queue {
      size += try JSONEncoder().encode(edit).count
      if tupa_fits(Int32(result.count + 1), Int32(clamping: size)) == 0 { break }
      result.append(edit)
    }
    return result
  }
}
