import Foundation
import Observation

/// `blocked` means the server refused an edit. The edit stays on the device.
public enum SyncState: String, Sendable {
  case synced, syncing, offline, blocked
  case signedOut = "signed-out"
  /// Samples in memory, without a server.
  case demo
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

/// What a screen needs from storage. Reads and writes the device's own copy, and syncs with the
/// server whenever it can.
@MainActor @Observable public final class RecordStore {
  /// Live records of every zone, including edits that are not uploaded yet.
  public private(set) var records: [Record] = []
  public private(set) var pending = 0
  public private(set) var state: SyncState

  @ObservationIgnored private var zones: [String: Zone] = [:]
  /// Zones already shown, so an edit does not work out every other trip again.
  @ObservationIgnored private var views: [String: [Record]] = [:]
  @ObservationIgnored private let account: String
  @ObservationIgnored private let device: String
  @ObservationIgnored private let files: ZoneFiles?
  @ObservationIgnored private let server: (any RecordServer)?
  @ObservationIgnored private let directory: String
  @ObservationIgnored private var running: Task<Void, Never>?
  @ObservationIgnored private var again = false
  @ObservationIgnored private var polling: Task<Void, Never>?

  /// `folder` belongs to one person on one server. `directory` is the record type of a zone header,
  /// such as `tupa.trip`. It finds the zones of this app.
  public init(folder: URL, account: String, directory: String, server: any RecordServer) throws {
    let files = try ZoneFiles(folder: folder)
    self.files = files
    self.server = server
    self.account = account
    self.directory = directory
    device = files.device
    state = .syncing
    zones = try files.load()
    refresh(Array(zones.keys))
  }

  /// Keeps records in memory, for samples, previews and tests.
  public init() {
    files = nil
    server = nil
    account = "demo"
    directory = ""
    device = uuid7()
    state = .demo
  }

  /// Starts a private zone whose first record is `header`. Returns once it is saved on the device.
  @discardableResult
  public func createZone(_ label: String, header: NewRecord, more: [NewRecord] = []) throws
    -> (zoneId: String, id: String)
  {
    let zoneId = uuid7()
    var zone = Zone()
    // The server requires a unique name. Apps show the title of the header.
    zone.name = "\(label) · \(zoneId.suffix(10))"
    let created = try zone.append(
      ([header] + more).map { .create(type: $0.type, $0.payload, id: $0.id) }, zoneId: zoneId,
      account: account, device: device)
    try save(zone, zoneId)
    edited()
    return (zoneId, created[0])
  }

  /// Applies all writes, or none. Returns the ids of the created records.
  @discardableResult
  public func write(_ zoneId: String, _ writes: [Write]) throws -> [String] {
    guard var zone = zones[zoneId] else { throw RecordError.notFound }
    let created = try zone.append(writes, zoneId: zoneId, account: account, device: device)
    try save(zone, zoneId)
    edited()
    return created
  }

  private func save(_ zone: Zone, _ id: String) throws {
    try files?.save(zone, id: id)
    zones[id] = zone
    refresh([id])
  }

  private func refresh(_ ids: [String]) {
    for id in ids {
      views[id] = zones[id]!.records(id, account: account).values.filter { !$0.deleted }
        .sorted { $0.id < $1.id }
    }
    records = views.keys.sorted().flatMap { views[$0]! }
    pending = server == nil ? 0 : zones.values.reduce(0) { $0 + $1.queue.count }
  }

  private func edited() {
    guard server != nil else { return }
    if state == .synced { state = .syncing }
    if polling != nil { Task { await sync() } }
  }

  // MARK: Sync

  /// Syncs now and then every half minute, until `pause`. Call these as the app comes and goes.
  public func resume() {
    guard server != nil, polling == nil else { return }
    polling = Task { [weak self] in
      while !Task.isCancelled {
        await self?.sync()
        try? await Task.sleep(for: .seconds(30))
      }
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
    }
    running = task
    await task.value
  }

  private func pass() async {
    var result = SyncState.synced
    do {
      try await discover()
      for id in zones.keys.sorted() {
        do { try await reconcile(id) } catch {
          result = Self.explain(error)
          // One refused zone must not stop the others. No connection or no session stops them all.
          if result != .blocked { break }
        }
      }
    } catch {
      result = Self.explain(error)
    }
    if state != result { state = result }
  }

  private static func explain(_ error: any Error) -> SyncState {
    switch error as? ServerFailure {
    case .signedOut: .signedOut
    case .refused(let status) where status < 500 && status != 429: .blocked
    default: .offline
    }
  }

  private struct Page: Decodable {
    struct Entry: Decodable {
      let seq: Int
      let record: Record
    }
    let zoneId: String
    let cursor: Int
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

  /// Finds zones made on other devices.
  private func discover() async throws {
    struct Listing: Decodable {
      struct Item: Decodable { let zoneId: String }
      let items: [Item]
      let next: String?
    }
    var after: String?
    repeat {
      let start = after.map { "&after=" + $0 } ?? ""
      let page: Listing = try await request("me/records?type=\(directory)&limit=30\(start)")
      for item in page.items where zones[item.zoneId] == nil {
        // The id becomes a file name.
        guard UUID(uuidString: item.zoneId) != nil else { throw ServerFailure.invalid }
        zones[item.zoneId] = Zone()
      }
      guard page.next == nil || page.next != after else { throw ServerFailure.invalid }
      after = page.next
    } while after != nil
  }

  private func pull(_ id: String) async throws {
    while true {
      let cursor = zones[id]!.cursor
      let page: Page = try await request("sync?cursor=\(cursor)&limit=30", zone: id)
      guard page.zoneId == id, !page.hasMore || !page.items.isEmpty else {
        throw ServerFailure.invalid
      }
      // An edit may have been made while waiting, so start from the zone as it is now.
      var zone = zones[id]!
      for entry in page.items {
        guard entry.seq > zone.cursor, entry.record.zoneId == id else {
          throw ServerFailure.invalid
        }
        zone.cursor = entry.seq
        zone.base[entry.record.id] = entry.record
        zone.clock = max(zone.clock, entry.record.updatedAt)
      }
      guard page.cursor == zone.cursor else { throw ServerFailure.invalid }
      if zone.cursor != cursor { try save(zone, id) }
      if !page.hasMore { return }
    }
  }

  private func reconcile(_ id: String) async throws {
    if let name = zones[id]!.name {
      struct Receipt: Decodable { let id: String }
      let receipt: Receipt = try await request(
        "zones/" + id, method: "PUT", body: JSONEncoder().encode(["name": name]))
      guard receipt.id == id else { throw ServerFailure.invalid }
      var zone = zones[id]!
      zone.name = nil
      try save(zone, id)
    }
    try await pull(id)
    // Edits made from now on wait for the next pass, so a busy editor cannot keep this one going.
    var left = zones[id]!.queue.count
    while left > 0 {
      let batch = Self.batch(zones[id]!.queue.prefix(left))
      struct Receipts: Decodable {
        struct Item: Decodable { let id: String }
        let items: [Item]
      }
      let receipts: Receipts = try await request(
        "sync", method: "POST", zone: id, body: JSONEncoder().encode(["operations": batch]))
      guard receipts.items.map(\.id) == batch.map(\.id) else { throw ServerFailure.invalid }
      // A receipt can predate edits from another device. Wait for the feed before letting go.
      try await pull(id)
      var zone = zones[id]!
      guard batch.allSatisfy(zone.confirms) else { throw ServerFailure.invalid }
      zone.queue.removeFirst(batch.count)
      try save(zone, id)
      left -= batch.count
    }
  }

  /// The server takes ten edits and one megabyte at a time.
  private static func batch(_ queue: ArraySlice<Edit>) -> [Edit] {
    var size = 0
    return Array(
      queue.prefix(10).prefix { change in
        size += (try? JSONEncoder().encode(change).count) ?? 0
        return size < 900_000 || change.op == queue.first?.op
      })
  }
}
