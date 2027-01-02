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

/** SQLite owns record state. Large attachment bodies remain in the profile folder. */
internal class ZoneFiles(private val folder: File, profile: String) {
  val device: String
  private val records: ZoneDatabase
  val conflicts get() = records.conflicts

  init {
    if (!folder.isDirectory && !folder.mkdirs()) throw java.io.IOException("no_folder")
    val name = File(folder, "device")
    device =
      name.takeIf { it.exists() }?.readText()?.ifEmpty { null }
        ?: uuid7().also { name.replaceWith(it.toByteArray()) }
    records = ZoneDatabase(folder, profile, device)
  }

  val generation get() = records.generation
  fun load(directory: String? = null, detail: String? = null, expected: Long? = null) =
    records.load(directory, detail, expected)

  fun save(id: String, zone: Zone, changed: Map<String, Record>, previous: Zone? = null) =
    records.save(id, zone, changed, previous)

  fun lock(id: String, zone: Zone) {
    records.lock(id)
    val keep = zone.uploads.toSet()
    place(id).listFiles()?.filter { it.name !in keep }?.forEach { it.delete() }
  }

  fun isHeld(id: String) = records.isHeld(id)

  fun resume(id: String, access: JoinedZone) = records.resume(id, access)

  /** Files of records stay on the device once they were seen, so a photo is there offline. */
  private fun place(zone: String) = File(folder, "files/$zone")

  fun file(hash: String, zone: String): ByteArray? =
    File(place(zone), hash).takeIf { it.exists() }?.readBytes()

  fun keep(file: ByteArray, hash: String, zone: String) {
    place(zone).mkdirs()
    File(place(zone), hash).replaceWith(file)
  }
}
