package one.tupa.records

import androidx.sqlite.SQLiteConnection
import androidx.sqlite.SQLiteStatement
import androidx.sqlite.driver.bundled.BundledSQLiteDriver
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.StandardCopyOption

/** A separate connection per transaction. Only the current profile may advance the generation. */
internal class ZoneDatabase(
  private val folder: File,
  private val profile: String,
  private val device: String,
) {
  private val database = File(folder, "records.sqlite")
  private val archive = File(folder, "legacy-v1")
  private val ready = File(archive, "ready")
  private fun fence(id: String) = File(archive, "$id.revoking")
  @Volatile var generation = -1L
    private set
  private val blocked = mutableSetOf<String>()
  val conflicts: Set<String> get() = blocked

  private fun invalid(): Nothing = throw IOException("invalid_record_store")

  private fun SQLiteConnection.query(sql: String, vararg args: String, row: (SQLiteStatement) -> Unit) {
    prepare(sql).use { statement ->
      args.forEachIndexed { index, value -> statement.bindText(index + 1, value) }
      while (statement.step()) row(statement)
    }
  }

  private fun SQLiteConnection.execute(sql: String, vararg args: String) =
    query(sql, *args) { invalid() }

  private fun SQLiteConnection.number(sql: String, vararg args: String): Long? {
    var value: Long? = null
    query(sql, *args) { value = it.getLong(0) }
    return value
  }

  private fun SQLiteConnection.current() = number(NativeSQL.generation, profile, device) ?: invalid()

  @Synchronized
  private fun <T> transaction(
    opening: Boolean = false,
    observing: Boolean = false,
    body: SQLiteConnection.() -> T,
  ): T {
    if ((!opening || archive.exists()) && !database.isFile) invalid()
    return try {
      runTransaction(observing, body)
    } catch (error: RuntimeException) {
      // The Android and JVM drivers expose different SQLite exception classes.
      // A failed transaction must follow the record store's I/O recovery path.
      throw IOException("invalid_record_store", error)
    }
  }

  private fun <T> runTransaction(observing: Boolean, body: SQLiteConnection.() -> T): T =
    BundledSQLiteDriver().open(database.path).use { db ->
      db.execute(NativeSQL.configure)
      db.execute(NativeSQL.beginWrite)
      try {
        val result = db.body()
        val next = db.current()
        db.execute(NativeSQL.commit)
        if (!observing) generation = next
        result
      } catch (error: Throwable) {
        runCatching { db.execute(NativeSQL.rollback) }
        throw error
      }
    }

  private fun legacy(file: File): ByteArray {
    if (!Files.isRegularFile(file.toPath(), LinkOption.NOFOLLOW_LINKS)) invalid()
    return file.readBytes()
  }

  init {
    val sources = folder.listFiles()?.filter { it.extension == "json" || it.extension == "held" }
      ?: invalid()
    val validName = Regex("[a-zA-Z0-9_-]+")
    for ((id, copies) in sources.groupBy { it.nameWithoutExtension }) {
      if (!validName.matches(id)) invalid()
      if (RustCore.legacy(copies.size, 0, -1) != 1) blocked += id
    }
    transaction(opening = true) {
      when (RustCore.migrate(
        number(NativeSQL.version)!!.toInt(), if (archive.exists()) 1 else 0, number(NativeSQL.empty)!!.toInt(),
      )) {
        1 -> {
          execute(NativeSQL.createOwner)
          execute(NativeSQL.register, profile, device)
          execute(NativeSQL.createArchive)
          execute(NativeSQL.createSource)
          for (file in sources) {
            val id = file.nameWithoutExtension
            if (id in blocked) continue
            val bytes = legacy(file)
            val body = bytes.decodeToString(throwOnInvalidSequence = true)
            val zone = tupaJson.decodeFromString<Zone>(body)
            for (hash in zone.uploads) {
              if (!hash.matches(Regex("[0-9a-f]{64}")) || sha256(legacy(File(folder, "files/$id/$hash"))) != hash)
                invalid()
            }
            execute(NativeSQL.remember, file.name, sha256(bytes))
            execute(NativeSQL.stage, profile, id, if (file.extension == "held") "1" else "0", body)
          }
          NativeSQL.migration.forEach { execute(it) }
          // The real decoder must accept the staged copy before it can replace the source.
          query(NativeSQL.verify, profile) { tupaJson.decodeFromString<Zone>(it.getText(0)) }
          execute(NativeSQL.finish)
        }
        2 -> current()
        else -> invalid()
      }
      execute(NativeSQL.indexTypes)
    }
    // After a crash only retire byte-identical originals. Never choose between restored queues.
    if (!archive.isDirectory && !archive.mkdir()) invalid()
    // Finish an interrupted hold before loading records, including after SQLITE_FULL.
    for (marker in archive.listFiles() ?: invalid()) {
      if (marker.extension == "revoking") lock(marker.nameWithoutExtension)
    }
    if (!ready.exists()) ready.writeText("1")
    if (sources.isNotEmpty()) transaction {
      for (file in sources) {
        val id = file.nameWithoutExtension
        if (id in blocked) continue
        val destination = File(archive, file.name)
        var digest: String? = null
        query(NativeSQL.digest, file.name) { digest = it.getText(0) }
        val matches = digest != null && sha256(legacy(file)) == digest
        if (RustCore.legacy(1, if (destination.exists()) 1 else 0, if (matches) 1 else 0) != 2) blocked += id
        else Files.move(file.toPath(), destination.toPath(), StandardCopyOption.ATOMIC_MOVE)
      }
    }
  }

  // A snapshot can observe another writer without adopting its generation.
  // Read all outstanding intents once under the same lock as the active rows.
  fun load(
    directory: String? = null, detail: String? = null, expected: Long? = null,
  ): Map<String, Zone> = transaction(observing = true) {
    if (expected != null && expected != current()) invalid()
    val markers = if (detail != null) {
      if (fence(detail).exists()) invalid()
      emptySet()
    } else archive.list { _, name -> name.endsWith(".revoking") }?.toSet() ?: invalid()
    val (sql, args) = when {
      detail != null -> NativeSQL.detail to arrayOf(profile, detail)
      directory != null -> NativeSQL.catalog to arrayOf(directory, profile)
      else -> NativeSQL.active to arrayOf(profile)
    }
    val zones = mutableMapOf<String, Zone>()
    query(sql, *args) {
      val id = it.getText(0)
      val state = when {
        "$id.revoking" in markers -> 3
        id in blocked -> 2
        else -> 0
      }
      if (RustCore.storage(4, state, 1, 0) != 0) zones[id] = tupaJson.decodeFromString<Zone>(it.getText(1))
    }
    zones
  }

  private fun SQLiteConnection.state(id: String) =
    if (id in blocked) 2 else number(NativeSQL.state, profile, id)?.toInt() ?: -1

  fun isHeld(id: String) = transaction {
    if (generation != current()) invalid()
    RustCore.storage(4, if (fence(id).exists()) 3 else state(id), 1, 0) == 0
  }

  private fun SQLiteConnection.change(
    id: String, action: Int, body: String = "", approved: Boolean = false,
    delta: Int = 0, offset: Int = 0,
  ) {
    val live = generation == current() && generation in 0 until Long.MAX_VALUE
    val effects = RustCore.storage(action, state(id), if (live) 1 else 0, if (approved) 1 else 0)
    if (effects == 0) invalid()
    val marker = fence(id)
    if (marker.exists()) {
      if (action != 2) invalid()
    } else if (action == 2) {
      if (ready.exists()) Files.move(ready.toPath(), marker.toPath(), StandardCopyOption.ATOMIC_MOVE)
      else marker.writeText("1")
    }
    NativeSQL.apply(effects or delta, profile, id, body, offset.toString()) { sql, args -> execute(sql, *args) }
  }

  fun save(id: String, zone: Zone, changed: Map<String, Record>?, previous: Zone?) {
    val prior = previous?.queue.orEmpty()
    val prefix = zone.queue.size >= prior.size && zone.queue.subList(0, prior.size) == prior
    val plan = RustCore.delta(
      previous?.queue?.size?.toLong() ?: -1L, zone.queue.size.toLong(),
      if (prefix) 1 else 0, if (zone.uploads == previous?.uploads) 1 else 0,
    )
    val offset = if (plan and NativeSQL.replaceQueue == 0) prior.size else 0
    val delta = zone.copy(
      base = changed ?: zone.base,
      queue = zone.queue.subList(offset, zone.queue.size),
      uploads = if (plan and NativeSQL.replaceUploads == 0) emptyList() else zone.uploads,
    )
    val body = tupaJson.encodeToString(Zone.serializer(), delta)
    transaction { change(id, if (changed == null) 1 else 0, body, delta = plan, offset = offset) }
  }

  fun lock(id: String) {
    if (!id.matches(Regex("[a-zA-Z0-9_-]+"))) invalid()
    transaction { change(id, 2) }
    val marker = fence(id)
    if (ready.exists()) Files.delete(marker.toPath())
    else Files.move(marker.toPath(), ready.toPath(), StandardCopyOption.ATOMIC_MOVE)
  }

  fun resume(id: String, access: JoinedZone): Zone? = transaction {
    if (generation != current()) invalid()
    var next: Zone? = null
    query(NativeSQL.locked, profile, id) {
      next = tupaJson.decodeFromString<Zone>(it.getText(0)).copy(joined = access)
    }
    if (next != null) {
      change(id, 3, tupaJson.encodeToString(JoinedZone.serializer(), access), approved = true)
    }
    next
  }
}
