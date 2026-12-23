package one.tupa.records

import java.io.File
import java.io.OutputStream
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.UUID
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive

private val about =
  """
  This is everything that was in your Tupa account.

  zones.json names your spaces. Each folder in zones is one of them:

    records.ndjson  one record on each line, as JSON. Deleted ones are marked.
    assets          your original files, named by their SHA-256.
    manifest.json   the number of records and the checksums.

  Each folder is a Tupa archive. It can be checked and restored to another server
  with the archive command: https://github.com/Zhangdroid/tupa/blob/main/docs/operate/cloud-archive.md

  The files are not encrypted, so keep them in a private place.

  """
    .trimIndent()

@Serializable private class Space(val id: String, val name: String)

@Serializable private class Spaces(val items: List<Space>)

@Serializable private class Asset(val hash: String, val size: Int)

@Serializable private class Assets(val items: List<Asset>, val next: String? = null)

@Serializable private class Change(val record: JsonObject)

@Serializable private class Changes(val items: List<Change>, val cursor: Long, val hasMore: Boolean)

@Serializable private class Records(val count: Int, val sha256: String)

@Serializable
private class Manifest(
  val format: String = "tupa.cloud.archive",
  val version: Int = 1,
  val exportedAt: String,
  val zoneId: String,
  val cursor: Long,
  val records: Records,
  val assets: List<Asset>,
)

/**
 * Saves everything in an account as one ZIP file. It is the same copy that the web makes, with a
 * folder in the archive format for each space. `scripts/ops/archive.mjs` checks and restores such a
 * folder. A copy that fails leaves nothing behind.
 */
suspend fun saveAccountCopy(server: RecordServer, name: String, to: File) =
  withContext(Dispatchers.IO) {
    try {
      to.parentFile?.mkdirs()
      to.outputStream().use { writeAccount(server, name, it) }
    } catch (error: Throwable) {
      to.delete()
      throw error
    }
  }

internal suspend fun writeAccount(
  server: RecordServer,
  name: String,
  to: OutputStream,
  now: Instant = Instant.now(),
) {
  suspend fun get(path: String, zone: String? = null) = server.send(path, "GET", zone, null)
  val zip = ZipOutputStream(to)
  fun put(path: String, bytes: ByteArray) {
    zip.putNextEntry(ZipEntry("$name/$path"))
    zip.write(bytes)
    zip.closeEntry()
  }

  val spaces: Spaces = known(get("zones"))
  put("README.txt", about.toByteArray())
  put("zones.json", tupaJson.encodeToString(spaces.items).toByteArray())

  for (id in spaces.items.map { it.id }) {
    // The id becomes a folder name.
    if (runCatching { UUID.fromString(id).toString() }.getOrNull() != id.lowercase()) {
      throw ServerFailure.Invalid()
    }
    // The feed tells a record again for every change, and the last one counts. JSON keeps the
    // fields that this version does not know.
    val records = LinkedHashMap<String, JsonObject>()
    var cursor = 0L
    do {
      val page: Changes = known(get("sync?cursor=$cursor&limit=50", id))
      if (page.hasMore && page.cursor <= cursor) throw ServerFailure.Invalid()
      for (change in page.items) {
        val key = change.record["id"] ?: throw ServerFailure.Invalid()
        records[key.jsonPrimitive.content] = change.record
      }
      cursor = page.cursor
    } while (page.hasMore)

    val assets = mutableListOf<Asset>()
    var after: String? = null
    do {
      val page: Assets = known(get(if (after == null) "assets" else "assets?after=$after", id))
      assets += page.items
      if (page.next != null && page.next == after) throw ServerFailure.Invalid()
      after = page.next
    } while (after != null)
    if (records.isEmpty() && assets.isEmpty()) continue

    val lines = records.values.joinToString("") { "$it\n" }.toByteArray()
    put("zones/$id/records.ndjson", lines)
    for (asset in assets) {
      val bytes = get("assets/" + asset.hash, id)
      // The name is safe once it is the checksum of what it names.
      if (bytes.size != asset.size || sha256(bytes) != asset.hash) throw ServerFailure.Invalid()
      put("zones/$id/assets/${asset.hash}", bytes)
    }
    val manifest =
      Manifest(
        exportedAt = now.truncatedTo(ChronoUnit.MILLIS).toString(),
        zoneId = id,
        cursor = cursor,
        records = Records(records.size, sha256(lines)),
        assets = assets,
      )
    put("zones/$id/manifest.json", tupaJson.encodeToString(manifest).toByteArray())
  }
  zip.finish()
}

private inline fun <reified T> known(bytes: ByteArray): T =
  try {
    tupaJson.decodeFromString(bytes.decodeToString())
  } catch (_: SerializationException) {
    throw ServerFailure.Invalid()
  }
