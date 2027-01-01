package one.tupa.records

/** Runs prepared SQLite statements in the current server and account directory. */
interface LocalSQL {
  fun execute(sql: String, vararg arguments: Any)
  fun integer(sql: String, key: String): Long?
}

/** Optional sync feedback must never prevent opening records or saving an edit. */
internal class SyncHistory(private val db: LocalSQL, private val profile: String) {
  fun read(): Long? =
    runCatching {
      db.execute(HistorySQL.create)
      db.integer(HistorySQL.read, profile)
    }.getOrNull()

  fun save(time: Long) {
    val _ = runCatching {
      db.execute(HistorySQL.create)
      db.execute(HistorySQL.save, profile, time)
    }
  }
}
