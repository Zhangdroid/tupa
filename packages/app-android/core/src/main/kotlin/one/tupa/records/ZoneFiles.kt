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

  init {
    if (!folder.isDirectory && !folder.mkdirs()) throw java.io.IOException("no_folder")
    val name = File(folder, "device")
    device =
      name.takeIf { it.exists() }?.readText()?.ifEmpty { null }
        ?: uuid7().also { name.replaceWith(it.toByteArray()) }
  }

  fun load(): Map<String, Zone> =
    folder
      .listFiles { file -> file.extension == "json" }
      .orEmpty()
      .associate { it.nameWithoutExtension to tupaJson.decodeFromString<Zone>(it.readText()) }

  fun save(id: String, zone: Zone) =
    File(folder, "$id.json")
      .replaceWith(tupaJson.encodeToString(Zone.serializer(), zone).toByteArray())

  fun remove(id: String) {
    File(folder, "$id.json").delete()
    place(id).deleteRecursively()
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
