package one.tupa.app

import android.database.sqlite.SQLiteDatabase
import java.io.File
import one.tupa.records.LocalSQL

/** Android only supplies the connection and bindings. Never delete a damaged store on open. */
internal class DeviceSQL(private val file: File) : LocalSQL {
  private fun open() =
    SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.CREATE_IF_NECESSARY) {
      throw android.database.sqlite.SQLiteDatabaseCorruptException()
    }

  override fun execute(sql: String, vararg arguments: Any) {
    open().use { db ->
      if (arguments.isEmpty()) db.execSQL(sql) else db.execSQL(sql, arguments)
    }
  }

  override fun integer(sql: String, key: String): Long? =
    open().use { db ->
      db.rawQuery(sql, arrayOf(key)).use { if (it.moveToFirst()) it.getLong(0) else null }
    }
}
