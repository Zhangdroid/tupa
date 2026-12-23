package one.tupa.records

import java.io.File
import java.nio.file.Files
import java.util.zip.ZipFile
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

private const val ZONE = "01900000-0000-7000-8000-000000000001"
private const val EMPTY = "01900000-0000-7000-8000-000000000002"
private val hash = sha256("photo".toByteArray())

class AccountCopyTest {
  private val folder = Files.createTempDirectory("copy").toFile()
  private val target = File(folder, "copy.zip")

  private fun server(file: String = "photo", zone: String = ZONE) = RecordServer { path, _, id, _ ->
    fun entry(name: String, title: String) =
      """{"seq":1,"record":{"id":"$name","payload":{"title":"$title","price":0.1},"new":null}}"""
    when (path to id) {
      "zones" to null ->
        """{"items":[{"id":"$zone","name":"Trip","more":1},{"id":"$EMPTY","name":"Empty"}]}"""
      "sync?cursor=0&limit=50" to ZONE ->
        """{"items":[${entry("a", "Old")},${entry("b", "B")}],"cursor":2,"hasMore":true}"""
      "sync?cursor=2&limit=50" to ZONE ->
        """{"items":[${entry("a", "A/1")}],"cursor":3,"hasMore":false}"""
      "assets" to ZONE -> """{"items":[{"hash":"$hash","size":5}],"next":null}"""
      "assets/$hash" to ZONE -> file
      "assets" to EMPTY -> """{"items":[]}"""
      "sync?cursor=0&limit=50" to EMPTY -> """{"items":[],"cursor":0,"hasMore":false}"""
      else -> throw ServerFailure.Refused(404)
    }.toByteArray()
  }

  @Test
  fun `keeps the last of each record and every file`() = runTest {
    saveAccountCopy(server(), "tupa-copy", target)
    val files =
      ZipFile(target).use { zip ->
        zip.entries().asSequence().associate { it.name to zip.getInputStream(it).readBytes().decodeToString() }
      }
    val lines = files["tupa-copy/zones/$ZONE/records.ndjson"]!!
    assertEquals(
      """
      {"id":"a","payload":{"title":"A/1","price":0.1},"new":null}
      {"id":"b","payload":{"title":"B","price":0.1},"new":null}

      """
        .trimIndent(),
      lines,
    )
    assertEquals("photo", files["tupa-copy/zones/$ZONE/assets/$hash"])
    val manifest: JsonObject = tupaJson.decodeFromString(files["tupa-copy/zones/$ZONE/manifest.json"]!!)
    assertEquals("tupa.cloud.archive", manifest["format"]!!.jsonPrimitive.content)
    assertEquals("3", manifest["cursor"]!!.jsonPrimitive.content)
    val records = manifest["records"]!!.jsonObject
    assertEquals("2", records["count"]!!.jsonPrimitive.content)
    assertEquals(sha256(lines.toByteArray()), records["sha256"]!!.jsonPrimitive.content)
    assertContains(files["tupa-copy/zones.json"]!!, ZONE)
    assertContains(files["tupa-copy/README.txt"]!!, "everything that was in your Tupa account")
    assertFalse(files.keys.any { EMPTY in it })
  }

  @Test
  fun `refuses a damaged file and leaves nothing behind`() = runTest {
    assertFailsWith<ServerFailure.Invalid> { saveAccountCopy(server(file = "other"), "copy", target) }
    assertFalse(target.exists())
  }

  @Test
  fun `refuses a space whose name would leave the folder`() = runTest {
    assertFailsWith<ServerFailure.Invalid> { saveAccountCopy(server(zone = "../../up"), "copy", target) }
  }
}
