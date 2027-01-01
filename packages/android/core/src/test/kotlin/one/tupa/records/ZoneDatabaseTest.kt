package one.tupa.records

import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertTrue

class ZoneDatabaseTest {
  private val folder = Files.createTempDirectory("sqlite-records").toFile()
  private val ticket = "ticket".toByteArray()
  private val hash = sha256(ticket)
  private val source = zoneFixture.replace("a".repeat(64), hash).toByteArray()
  private val active = File(folder, "trip.json")
  private val attachment = File(folder, "files/trip/$hash")
  private fun open() = ZoneFiles(folder, "me/tupa.trip")
  private fun seed() {
    attachment.parentFile!!.mkdirs()
    attachment.writeBytes(ticket)
    active.writeBytes(source)
  }

  @AfterTest fun clean() { folder.deleteRecursively() }

  @Test fun migratesOnceAndRollsBackEveryPartOfABadWrite() {
    seed()
    val files = open()
    val original = files.load().getValue("trip")
    assertEquals(tupaJson.decodeFromString<Zone>(source.decodeToString()), original)
    assertTrue(!active.exists())
    val archived = File(folder, "legacy-v1/trip.json")
    assertContentEquals(source, archived.readBytes())
    val stale = open()
    val changed = original.copy(
      clock = "later", paused = setOf("ticket"),
      queue = original.queue + original.queue.first().copy(op = "three", expected = original.clock),
    )
    files.save("trip", changed, emptyMap())
    assertFails { stale.save("trip", original, emptyMap()) }
    val broken = original.copy(queue = original.queue + original.queue.first())
    assertFails { files.save("trip", broken, emptyMap()) }
    assertEquals(changed, open().load().getValue("trip"))
    assertContentEquals(ticket, attachment.readBytes())
    assertFails { ZoneFiles(folder, "other/tupa.trip") }
    // Simulate termination after the commit but before moving the original.
    Files.move(archived.toPath(), active.toPath())
    assertEquals(changed, open().load().getValue("trip"))
    assertContentEquals(source, archived.readBytes())
    assertTrue(File(folder, "records.sqlite").delete())
    assertFails { open() }
    assertContentEquals(source, archived.readBytes())
  }

  @Test fun importsAHeldQueueWithoutItsOldRoleOrBase() {
    seed()
    Files.move(active.toPath(), File(folder, "trip.held").toPath())
    val files = open()
    assertTrue(files.load().isEmpty())
    assertTrue(files.isHeld("trip"))
    assertFails { files.save("trip", Zone(), emptyMap()) }
    val access = JoinedZone(JoinedZone.Role.View, JoinedZone.Owner("New"))
    val next = files.resume("trip", access)!!
    assertEquals(listOf("one", "two"), next.queue.map { it.op })
    assertEquals(0L, next.cursor)
    assertEquals(access, next.joined)
    assertTrue(next.base.isEmpty())
    assertEquals(next, open().load().getValue("trip"))
    assertContentEquals(ticket, attachment.readBytes())
  }

  @Test fun retriesAnInterruptedImportOnlyWithReadableDataAndFiles() {
    seed()
    attachment.writeText("bad")
    assertFails { open() }
    attachment.writeBytes(ticket)
    active.writeText(source.decodeToString().replace("\"op\":\"two\"", "\"op\":\"one\""))
    assertFails { open() }
    assertTrue(!File(folder, "legacy-v1").exists())
    active.writeBytes(source)
    assertEquals(51L, open().load().getValue("trip").cursor)
  }

  @Test fun finishesInterruptedRevocationBeforeLoadingAnyRecords() {
    seed()
    val files = open()
    val original = files.load().getValue("trip")
    val ready = File(folder, "legacy-v1/ready")
    val marker = File(folder, "legacy-v1/trip.revoking")
    Files.move(ready.toPath(), marker.toPath())
    assertFails { files.save("trip", original, emptyMap()) }
    val reopened = open()
    assertTrue(reopened.load().isEmpty() && reopened.isHeld("trip"))
    assertTrue(ready.exists())
    assertFails { files.save("trip", original, emptyMap()) }
    assertContentEquals(ticket, attachment.readBytes())
  }

  @Test fun neverReimportsEditsFromADowngradedClient() {
    seed()
    open()
    val restored = source.decodeToString().replace("Gate 2", "Gate 3")
    active.writeText(restored)
    val reopened = open()
    assertTrue(reopened.load().isEmpty() && "trip" in reopened.conflicts)
    assertFails { reopened.save("trip", Zone(), emptyMap()) }
    assertEquals(restored, active.readText())
  }
}
