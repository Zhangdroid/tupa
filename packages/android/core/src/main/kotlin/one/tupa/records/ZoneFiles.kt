package one.tupa.records

import java.io.File
import java.io.FileOutputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/** Replaces a file completely or not at all, also when the phone loses its power. */
internal fun File.replaceWith(bytes: ByteArray) {
  val next = File(parentFile, "$name.${uuid7()}.new")
  try {
    FileOutputStream(next).use {
      it.write(bytes)
      it.fd.sync()
    }
    Files.move(
      next.toPath(),
      toPath(),
      StandardCopyOption.ATOMIC_MOVE,
      StandardCopyOption.REPLACE_EXISTING,
    )
  } finally {
    next.delete()
  }
}

/** One file for each zone, in a folder for each person and server. */
internal class ZoneFiles(private val folder: File) {
  val device: String
  val conflicts: Set<String>

  init {
    if (!folder.isDirectory && !folder.mkdirs()) throw java.io.IOException("no_folder")
    val names = folder.list()?.toSet() ?: throw java.io.IOException("unreadable_folder")
    conflicts = names.filter { it.endsWith(".held") }.map { it.dropLast(5) }
      .filter { "$it.json" in names }.toSet()
    val name = File(folder, "device")
    device =
      name.takeIf { it.exists() }?.readText()?.ifEmpty { null }
        ?: uuid7().also { name.replaceWith(it.toByteArray()) }
  }

  fun load(): Map<String, Zone> =
    folder
      .listFiles { file -> file.extension == "json" && file.nameWithoutExtension !in conflicts }
      .orEmpty()
      .associate { it.nameWithoutExtension to tupaJson.decodeFromString<Zone>(it.readText()) }

  fun save(id: String, zone: Zone) {
    if (isHeld(id)) throw java.io.IOException("held_zone")
    File(folder, "$id.json")
      .replaceWith(tupaJson.encodeToString(Zone.serializer(), zone).toByteArray())
  }

  /** Keep unacknowledged writes outside the startup scan, even through a crash. */
  fun lock(id: String, zone: Zone) {
    val held = File(folder, "$id.held")
    if (held.exists()) throw java.io.IOException("held_zone")
    Files.move(File(folder, "$id.json").toPath(), held.toPath(), StandardCopyOption.ATOMIC_MOVE)
    val keep = zone.uploads.toSet()
    if (zone.queue.isEmpty() && keep.isEmpty()) {
      held.delete()
    } else {
      val pending = Zone(queue = zone.queue, clock = zone.clock, uploads = zone.uploads, paused = zone.paused)
      // A failed compaction still leaves the original queue locked.
      val _ = runCatching { held.replaceWith(tupaJson.encodeToString(Zone.serializer(), pending).toByteArray()) }
    }
    place(id).listFiles()?.filter { it.name !in keep }?.forEach { it.delete() }
  }

  fun isHeld(id: String) = File(folder, "$id.held").exists()

  /** Restore only pending work after membership is verified. Fetch a fresh base. */
  fun resume(id: String, access: JoinedZone): Zone? {
    val held = File(folder, "$id.held")
    if (!held.exists()) return null
    if (File(folder, "$id.json").exists()) throw java.io.IOException("active_zone")
    val saved = tupaJson.decodeFromString<Zone>(held.readText())
    val next =
      Zone(queue = saved.queue, clock = saved.clock, joined = access, uploads = saved.uploads, paused = saved.paused)
    held.replaceWith(tupaJson.encodeToString(Zone.serializer(), next).toByteArray())
    Files.move(held.toPath(), File(folder, "$id.json").toPath(), StandardCopyOption.ATOMIC_MOVE)
    return next
  }

  /** Files of records stay on the device once they were seen, so a photo is there offline. */
  private fun place(zone: String) = File(folder, "files/$zone")

  fun file(hash: String, zone: String): ByteArray? =
    File(place(zone), hash).takeIf { it.exists() }?.readBytes()

  fun keep(file: ByteArray, hash: String, zone: String) {
    place(zone).mkdirs()
    File(place(zone), hash).replaceWith(file)
  }
}
