import Foundation
import Synchronization
import TupaCore
#if canImport(SQLite3)
  import SQLite3
#else
  import CSQLite
#endif

/// The handle never escapes a single transaction. Only bound text crosses into SQLite.
private struct Connection {
  let handle: OpaquePointer

  func query(_ sql: String, _ args: [String] = [], row: (OpaquePointer) throws -> Void) throws {
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(handle, sql, -1, &statement, nil) == SQLITE_OK, let statement else {
      throw ServerFailure.invalid
    }
    defer { sqlite3_finalize(statement) }
    for (index, value) in args.enumerated() {
      let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
      guard sqlite3_bind_text(statement, Int32(index + 1), value, -1, transient) == SQLITE_OK
      else { throw ServerFailure.invalid }
    }
    while true {
      switch sqlite3_step(statement) {
      case SQLITE_ROW: try row(statement)
      case SQLITE_DONE: return
      default: throw ServerFailure.invalid
      }
    }
  }

  func execute(_ sql: String, _ args: String...) throws {
    try query(sql, args) { _ in throw ServerFailure.invalid }
  }

  func number(_ sql: String, _ args: String...) throws -> Int64? {
    var value: Int64?
    try query(sql, args) { value = sqlite3_column_int64($0, 0) }
    return value
  }

  func text(_ statement: OpaquePointer, _ column: Int32) throws -> String {
    guard let text = sqlite3_column_text(statement, column) else { throw ServerFailure.invalid }
    return String(cString: text)
  }
}

/// A profile generation prevents an old store from overwriting a newer edit or revocation.
final class ZoneDatabase: Sendable {
  private let folder: URL
  private let profile: String
  private let device: String
  private let generation = Mutex<Int64>(-1)
  private var archive: URL { folder.appending(path: "legacy-v1") }

  private var ready: URL { archive.appending(path: "ready") }
  private func fence(_ id: String) -> URL { archive.appending(path: id + ".revoking") }

  init(folder: URL, profile: String, device: String) {
    self.folder = folder
    self.profile = profile
    self.device = device
  }

  private func current(_ db: Connection) throws -> Int64 {
    guard let value = try db.number(NativeSQL.generation, profile, device) else {
      throw ServerFailure.invalid
    }
    return value
  }

  private func transaction<T: Sendable>(
    opening: Bool = false, observing: Bool = false, _ body: (Connection, Int64) throws -> T
  ) throws -> T {
    try generation.withLock { saved in
      let file = folder.appending(path: "records.sqlite")
      let create = opening && !FileManager.default.fileExists(atPath: archive.path)
      var handle: OpaquePointer?
      defer { sqlite3_close(handle) }
      guard sqlite3_open_v2(file.path, &handle,
        SQLITE_OPEN_READWRITE | (create ? SQLITE_OPEN_CREATE : 0), nil) == SQLITE_OK, let handle
      else { throw ServerFailure.invalid }
      let db = Connection(handle: handle)
      try db.execute(NativeSQL.configure)
      try db.execute(NativeSQL.beginWrite)
      do {
        let result = try body(db, saved)
        let next = try current(db)
        try db.execute(NativeSQL.commit)
        if !observing { saved = next }
        return result
      } catch {
        try? db.execute(NativeSQL.rollback)
        throw error
      }
    }
  }

  private func legacy(_ file: URL) throws -> Data {
    let facts = try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
    guard facts.isRegularFile == true, facts.isSymbolicLink != true else { throw ServerFailure.invalid }
    return try Data(contentsOf: file)
  }

  private func zone(_ body: String) throws -> Zone {
    try JSONDecoder().decode(Zone.self, from: Data(body.utf8))
  }

  func prepare() throws -> Set<String> {
    let manager = FileManager.default
    let sources = try manager.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
      .filter { $0.pathExtension == "json" || $0.pathExtension == "held" }
    let copies = Dictionary(grouping: sources) { $0.deletingPathExtension().lastPathComponent }
    guard copies.keys.allSatisfy({ $0.wholeMatch(of: /[a-zA-Z0-9_-]+/) != nil })
    else { throw ServerFailure.invalid }
    var blocked = Set(copies.filter { tupa_legacy(Int32(clamping: $0.value.count), 0, -1) != 1 }.keys)
    try transaction(opening: true) { db, _ in
      let version = try db.number(NativeSQL.version) ?? -1
      let empty = try db.number(NativeSQL.empty) ?? -1
      switch tupa_migrate(Int32(clamping: version), manager.fileExists(atPath: archive.path) ? 1 : 0,
        Int32(clamping: empty)) {
      case 1:
        try db.execute(NativeSQL.createOwner)
        try db.execute(NativeSQL.register, profile, device)
        try db.execute(NativeSQL.createArchive)
        try db.execute(NativeSQL.createSource)
        for (id, files) in copies where !blocked.contains(id) {
          let file = files[0]
          let bytes = try legacy(file)
          guard let body = String(data: bytes, encoding: .utf8) else { throw ServerFailure.invalid }
          for hash in try zone(body).uploads ?? [] {
            guard hash.wholeMatch(of: /[0-9a-f]{64}/) != nil,
              try sha256(legacy(folder.appending(path: "files/" + id + "/" + hash))) == hash
            else { throw ServerFailure.invalid }
          }
          try db.execute(NativeSQL.remember, file.lastPathComponent, sha256(bytes))
          try db.execute(NativeSQL.stage, profile, id, file.pathExtension == "held" ? "1" : "0", body)
        }
        for sql in NativeSQL.migration { try db.execute(sql) }
        try db.query(NativeSQL.verify, [profile]) { _ = try zone(db.text($0, 0)) }
        try db.execute(NativeSQL.finish)
      case 2: _ = try current(db)
      default: throw ServerFailure.invalid
      }
      try db.execute(NativeSQL.indexTypes)
    }
    // If a crash interrupted archiving, only move unchanged inputs out of the legacy scan.
    try manager.createDirectory(at: archive, withIntermediateDirectories: true)
    // Rename an existing marker before a revocation writes to SQLite.
    // If journal creation or commit failed, finish the hold before loading records.
    for file in try manager.contentsOfDirectory(at: archive, includingPropertiesForKeys: nil)
      where file.pathExtension == "revoking"
    {
      let id = file.deletingPathExtension().lastPathComponent
      guard id.wholeMatch(of: /[a-zA-Z0-9_-]+/) != nil else { throw ServerFailure.invalid }
      try lock(id)
    }
    if !manager.fileExists(atPath: ready.path) {
      try Data("1".utf8).write(to: ready, options: .withoutOverwriting)
    }
    if !sources.isEmpty {
      try transaction { db, _ in
        for (id, files) in copies where !blocked.contains(id) {
          let file = files[0]
          let destination = archive.appending(path: file.lastPathComponent)
          var digest: String?
          try db.query(NativeSQL.digest, [file.lastPathComponent]) { digest = try db.text($0, 0) }
          let occupied = manager.fileExists(atPath: destination.path)
          let matches = try digest.map { try sha256(legacy(file)) == $0 } ?? false
          guard tupa_legacy(Int32(clamping: files.count), occupied ? 1 : 0, matches ? 1 : 0) == 2 else {
            blocked.insert(id)
            continue
          }
          try manager.moveItem(at: file, to: destination)
        }
      }
    }
    return blocked
  }

  func load(excluding blocked: Set<String>, directory: String? = nil,
    detail: String? = nil, live: Bool = false) throws -> [String: Zone] {
    // A snapshot can observe another writer without adopting its generation.
    // Read all outstanding intents once under the same lock as the active rows.
    try transaction(observing: true) { db, saved in
      if live { guard try current(db) == saved else { throw ServerFailure.invalid } }
      let sql: String
      let args: [String]
      let markers: Set<String>
      if let detail {
        guard !FileManager.default.fileExists(atPath: fence(detail).path) else { throw ServerFailure.invalid }
        (sql, args, markers) = (NativeSQL.detail, [profile, detail], [])
      } else {
        markers = Set(try FileManager.default.contentsOfDirectory(atPath: archive.path)
          .filter { $0.hasSuffix(".revoking") })
        if let directory { (sql, args) = (NativeSQL.catalog, [directory, profile]) }
        else { (sql, args) = (NativeSQL.active, [profile]) }
      }
      var zones: [String: Zone] = [:]
      try db.query(sql, args) { row in
        let id = try db.text(row, 0)
        let state: Int32 = markers.contains(id + ".revoking") ? 3 : blocked.contains(id) ? 2 : 0
        if tupa_storage(4, state, 1, 0) != 0 { zones[id] = try zone(db.text(row, 1)) }
      }
      return zones
    }
  }

  func state(_ id: String) throws -> Int64 {
    try transaction { db, saved in
      guard try current(db) == saved else { throw ServerFailure.invalid }
      if FileManager.default.fileExists(atPath: fence(id).path) { return 3 }
      return try db.number(NativeSQL.state, profile, id) ?? -1
    }
  }

  private func change(
    _ db: Connection, _ saved: Int64, _ id: String, _ action: Int32,
    body: String = "", approved: Bool = false, delta: Int32 = 0, offset: Int = 0
  ) throws {
    let state = try db.number(NativeSQL.state, profile, id) ?? -1
    let live = try current(db) == saved && saved >= 0 && saved < Int64.max
    let effects = tupa_storage(action, Int32(clamping: state), live ? 1 : 0, approved ? 1 : 0)
    guard effects != 0 else { throw ServerFailure.invalid }
    let marker = fence(id)
    let manager = FileManager.default
    if manager.fileExists(atPath: marker.path) {
      guard action == 2 else { throw ServerFailure.invalid }
    } else if action == 2 {
      if manager.fileExists(atPath: ready.path) {
        try manager.moveItem(at: ready, to: marker)
      } else {
        try Data("1".utf8).write(to: marker, options: .withoutOverwriting)
      }
    }
    try NativeSQL.apply(effects | delta, profile: profile, id: id, body: body, offset: String(offset)) { sql, args in
      try db.query(sql, args) { _ in throw ServerFailure.invalid }
    }
  }

  func save(_ zone: Zone, id: String, changed: [String: Record]?, previous: Zone?) throws {
    let prior = previous?.queue ?? []
    let plan = tupa_delta(
      previous == nil ? -1 : Int64(prior.count), Int64(zone.queue.count),
      zone.queue.starts(with: prior) ? 1 : 0, previous?.uploads == zone.uploads ? 1 : 0)
    let offset = plan & NativeSQL.replaceQueue == 0 ? prior.count : 0
    var delta = zone
    if let changed { delta.base = changed }
    if offset > 0 { delta.queue = Array(zone.queue.dropFirst(offset)) }
    if plan & NativeSQL.replaceUploads == 0 { delta.uploads = nil }
    let body = String(decoding: try JSONEncoder().encode(delta), as: UTF8.self)
    try transaction { db, saved in
      try change(db, saved, id, changed == nil ? 1 : 0, body: body, delta: plan, offset: offset)
    }
  }

  func lock(_ id: String) throws {
    guard id.wholeMatch(of: /[a-zA-Z0-9_-]+/) != nil else { throw ServerFailure.invalid }
    try transaction { db, saved in try change(db, saved, id, 2) }
    let manager = FileManager.default
    if manager.fileExists(atPath: ready.path) {
      try manager.removeItem(at: fence(id))
    } else {
      try manager.moveItem(at: fence(id), to: ready)
    }
  }

  func resume(_ id: String, as access: JoinedZone) throws -> Zone? {
    try transaction { db, saved in
      guard try current(db) == saved else { throw ServerFailure.invalid }
      var next: Zone?
      try db.query(NativeSQL.locked, [profile, id]) { next = try zone(db.text($0, 0)) }
      if next != nil {
        let role = String(decoding: try JSONEncoder().encode(access), as: UTF8.self)
        try change(db, saved, id, 3, body: role, approved: true)
        next?.joined = access
      }
      return next
    }
  }
}
