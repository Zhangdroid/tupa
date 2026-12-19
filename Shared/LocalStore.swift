import Foundation
import SQLite3

/// Single-writer local store. One zone per document, plus a device-only profile.
final class LocalStore {
  enum Failure: Error { case database, invalidRecord, newerSchema }
  private let db: OpaquePointer
  private let device: String
  private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

  init(url: URL, device: String) throws {
    self.device = device
    var handle: OpaquePointer?
    guard sqlite3_open(url.path, &handle) == SQLITE_OK, let handle else {
      sqlite3_close(handle)
      throw Failure.database
    }
    db = handle
    try execute(
      """
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS records(
        id TEXT PRIMARY KEY, zoneId TEXT NOT NULL, updatedAt INTEGER NOT NULL,
        updatedBy TEXT NOT NULL, deleted INTEGER NOT NULL, schemaVersion INTEGER NOT NULL,
        payload BLOB NOT NULL
      );
      """)
  }

  deinit { sqlite3_close(db) }

  private func execute(_ sql: String) throws {
    guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else { throw Failure.database }
  }

  func load() throws -> [String: Data] {
    var query: OpaquePointer?
    guard
      sqlite3_prepare_v2(
        db, "SELECT id,payload,schemaVersion FROM records WHERE deleted=0", -1, &query, nil)
        == SQLITE_OK
    else { throw Failure.database }
    defer { sqlite3_finalize(query) }
    var documents: [String: Data] = [:]
    while true {
      switch sqlite3_step(query) {
      case SQLITE_ROW:
        guard sqlite3_column_int(query, 2) == 1 else { throw Failure.newerSchema }
        guard let id = sqlite3_column_text(query, 0), let bytes = sqlite3_column_blob(query, 1)
        else { throw Failure.invalidRecord }
        documents[String(cString: id)] = Data(
          bytes: bytes, count: Int(sqlite3_column_bytes(query, 1)))
      case SQLITE_DONE: return documents
      default: throw Failure.database
      }
    }
  }

  func save(_ documents: [String: Data], removing: Set<String>) throws {
    try execute("BEGIN IMMEDIATE")
    do {
      for (id, data) in documents { try write(id, data) }
      for id in removing { try write(id, nil) }
      try execute("COMMIT")
    } catch {
      try? execute("ROLLBACK")
      throw error
    }
  }

  private func write(_ id: String, _ data: Data?) throws {
    let sql = """
      INSERT INTO records VALUES(?1,?1,?2,?3,?4,1,?5)
      ON CONFLICT(id) DO UPDATE SET updatedAt=max(records.updatedAt+1,excluded.updatedAt),
        updatedBy=excluded.updatedBy, deleted=excluded.deleted, payload=excluded.payload
      WHERE records.payload != excluded.payload OR records.deleted != excluded.deleted
      """
    var stmt: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { throw Failure.database }
    defer { sqlite3_finalize(stmt) }
    sqlite3_bind_text(stmt, 1, id, -1, transient)
    sqlite3_bind_int64(stmt, 2, Int64(Date().timeIntervalSince1970 * 1000) << 16)
    sqlite3_bind_text(stmt, 3, device, -1, transient)
    sqlite3_bind_int(stmt, 4, data == nil ? 1 : 0)
    let payload = data ?? Data("{}".utf8)
    guard !payload.isEmpty, payload.count <= Int(Int32.max) else { throw Failure.invalidRecord }
    let result = payload.withUnsafeBytes {
      sqlite3_bind_blob(stmt, 5, $0.baseAddress, Int32($0.count), transient)
    }
    guard result == SQLITE_OK, sqlite3_step(stmt) == SQLITE_DONE else { throw Failure.database }
  }
}

extension UUID {
  static func v7() -> UUID {
    var bytes = UUID().uuid
    let timestamp = UInt64(Date().timeIntervalSince1970 * 1000)
    withUnsafeMutableBytes(of: &bytes) { buffer in
      for i in 0..<6 { buffer[i] = UInt8(truncatingIfNeeded: timestamp >> ((5 - i) * 8)) }
    }
    bytes.6 = (bytes.6 & 0x0f) | 0x70
    return UUID(uuid: bytes)
  }
}
