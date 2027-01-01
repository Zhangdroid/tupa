import Foundation
#if canImport(SQLite3)
  import SQLite3
#endif

/// Optional sync feedback must never prevent opening records or saving an edit.
struct SyncHistory: Sendable {
  let folder: URL
  let profile: String

  func read() -> Date? {
    #if canImport(SQLite3)
      guard let time = execute(HistorySQL.read) else { return nil }
      return Date(timeIntervalSince1970: Double(time) / 1000)
    #else
      return nil
    #endif
  }

  func save(_ time: Int64) {
    #if canImport(SQLite3)
      _ = execute(HistorySQL.save, time)
    #endif
  }

  #if canImport(SQLite3)
    private func execute(_ sql: String, _ time: Int64? = nil) -> Int64? {
      let file = folder.appending(path: "sync.sqlite")
      var db: OpaquePointer?
      defer { sqlite3_close(db) }
      let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE
      guard sqlite3_open_v2(file.path, &db, flags, nil) == SQLITE_OK,
        sqlite3_exec(db, HistorySQL.create, nil, nil, nil) == SQLITE_OK
      else { return nil }
      var query: OpaquePointer?
      defer { sqlite3_finalize(query) }
      guard sqlite3_prepare_v2(db, sql, -1, &query, nil) == SQLITE_OK else { return nil }
      return profile.withCString { text in
        defer { sqlite3_clear_bindings(query) }
        guard sqlite3_bind_text(query, 1, text, -1, nil) == SQLITE_OK else { return nil }
        if let time, sqlite3_bind_int64(query, 2, time) != SQLITE_OK { return nil }
        return sqlite3_step(query) == SQLITE_ROW ? sqlite3_column_int64(query, 0) : nil
      }
    }
  #endif
}
