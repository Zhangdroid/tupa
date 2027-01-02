package one.tupa.records

import java.io.File
import java.nio.file.Files
import java.util.UUID
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/** Follows the server's protocol closely enough for two devices to meet. */
private class FakeServer : RecordServer {
  private val zones = mutableMapOf<String, MutableList<Record>>()
  var omitReceiptZone = false
  var rejectPost = false
  fun loseUploadedBytes() = assets.clear()
  var checkpoint: String? = null
  val directoryPages = mutableListOf<Record>()
  var omitRoles = false
  val joined = mutableMapOf<String, JoinedZone>()
  private val assets = mutableMapOf<String, ByteArray>()
  var failure: ServerFailure? = null
  val asked = mutableListOf<String>()

  fun returnZone(id: String, log: MutableList<Record>) { zones[id] = log }

  fun take(zone: String) = zones.remove(zone)

  var delayNextFile: (suspend () -> Unit)? = null

  override suspend fun send(path: String, method: String, zone: String?, body: ByteArray?) =
    synchronized(this) { answer(path, method, zone, body) }.also {
      if (method == "GET" && path.startsWith("assets/")) {
        val delay = delayNextFile
        delayNextFile = null
        delay?.invoke()
      }
    }

  private fun answer(path: String, method: String, zone: String?, body: ByteArray?): ByteArray {
    asked += "$method ${path.substringBefore('?')}"
    failure?.let { throw it }
    if (path.startsWith("me/records")) {
      if (directoryPages.isNotEmpty()) {
        val last = directoryPages.removeAt(0)
        return buildJsonObject {
          put("items", tupaJson.encodeToJsonElement(listOf(last)))
          put("next", "${last.zoneId}.${last.id}")
          put("zones", tupaJson.encodeToJsonElement(joined.toMap()))
        }.bytes
      }
      return buildJsonObject {
          putJsonArray("items") {
            for ((id, log) in zones) {
              if (log.any { it.type == "tupa.trip" }) add(buildJsonObject { put("zoneId", id) })
            }
          }
          if (!omitRoles) put("zones", tupaJson.encodeToJsonElement(joined.toMap()))
          put("latest", tupaJson.encodeToJsonElement(zones.mapValues { it.value.size }))
          checkpoint?.let { mark -> put("checkpoints", tupaJson.encodeToJsonElement(zones.mapValues { mark })) }
        }
        .bytes
    }
    if (path.startsWith("zones/")) {
      val id = path.removePrefix("zones/")
      val _ = zones.getOrPut(id) { mutableListOf() }
      return buildJsonObject { put("id", id) }.bytes
    }
    if (path.startsWith("assets/")) {
      val hash = path.removePrefix("assets/")
      if (method == "PUT") assets[hash] = body!!
      return assets[hash] ?: throw ServerFailure.Refused(404)
    }
    val log = zones[zone] ?: throw ServerFailure.Refused(404)
    if (method == "POST" && rejectPost) {
      rejectPost = false
      throw ServerFailure.Refused(503)
    }
    if (method == "GET") {
      val cursor = path.substringAfter("cursor=").substringBefore("&").toInt()
      val items = log.drop(cursor).take(3)
      return buildJsonObject {
          put("zoneId", zone)
          put("cursor", cursor + items.size)
          checkpoint?.let { put("checkpoint", it) }
          put("hasMore", cursor + items.size < log.size)
          putJsonArray("items") {
            items.forEachIndexed { index, record ->
              add(
                buildJsonObject {
                  put("seq", cursor + index + 1)
                  put("record", tupaJson.encodeToJsonElement(record))
                }
              )
            }
          }
        }
        .bytes
    }
    val sent =
      tupaJson.parseToJsonElement(body!!.decodeToString()).fields!!["operations"].list!!.map {
        it.decoded<Edit>()!!
      }
    for (edit in sent) {
      edit.patch["assetId"].text?.let { if (it !in assets) throw ServerFailure.Refused(409) }
      val state = Zone(base = log.associateBy { it.id }, queue = listOf(edit))
      log += state.records(zone!!, "a").getValue(edit.id)
    }
    return buildJsonObject {
        if (omitReceiptZone) {
          omitReceiptZone = false
          put("items", JsonArray(sent.map { buildJsonObject { put("id", it.id) } }))
        } else {
          put("items", tupaJson.encodeToJsonElement(log.takeLast(sent.size)))
        }
      }
      .bytes
  }

  private val JsonObject.bytes
    get() = toString().toByteArray()
}

private fun fields(vararg values: Pair<String, String>) =
  JsonObject(values.associate { (key, value) -> key to JsonPrimitive(value) })

private val header = NewRecord("tupa.trip", fields("title" to "Kyoto"))

class RecordStoreTest {
  private val server = FakeServer()
  private val folder: File = Files.createTempDirectory("records").toFile()

  private fun open(device: String = "phone") =
    RecordStore(File(folder, device), "a", "tupa.trip", server)

  private val RecordStore.records
    get() = content.value.records

  private val RecordStore.titles
    get() = records.mapNotNull { it.payload["title"].text }.sorted()

  @AfterTest fun clean() = folder.deleteRecursively().let {}

  @Test
  fun editsInMemory() {
    val store = RecordStore()
    val (zone, id) =
      store.createZone("Trip", header, listOf(NewRecord("tupa.participant", fields("name" to "Lin"))))
    val task =
      store
        .write(
          zone,
          listOf(
            Write.Create("tupa.task", fields("title" to "Pack")),
            Write.Update(id, fields("title" to "Kyoto in spring")),
          ),
        )
        .single()
    assertEquals(listOf("Kyoto in spring", "Pack"), store.titles)
    store.write(zone, listOf(Write.Remove(task)))
    assertEquals(listOf("Kyoto in spring"), store.titles)
    store.write(zone, listOf(Write.Restore(task)))
    assertTrue("Pack" in store.titles)
  }

  @Test
  fun keepsOneListForEachPerson() {
    val store = RecordStore()
    val first = store.homeZone("app.reading.list")
    // Another device made one as well before they met.
    store.createZone("Second", NewRecord("app.reading.list", fields()))
    assertEquals(first, store.homeZone("app.reading.list"))
    assertTrue(store.homeZone("app.notes.list") != first)
  }

  @Test
  fun queuesTheVersionJustBeforeEachGuardedEdit() {
    for (type in listOf("tupa.visit", "tupa.highlight", "tupa.purchase", "tupa.note", "app.books.quote")) {
      val data = buildJsonObject {
        if (type.startsWith("app.")) put("personalSelectionV1", fields())
      }
      val (zone, _) = Zone().append(
        listOf(Write.Create(type, data, id = "one"), Write.Remove("one"), Write.Restore("one")),
        "trip", "me", "phone",
      )
      val edits = tupaJson.decodeFromString(Zone.serializer(), tupaJson.encodeToString(Zone.serializer(), zone)).queue
      assertEquals(null, edits[0].expected)
      val pending = edits.drop(1)
      for (edit in edits) assertEquals(false, zone.revisionConflict(pending, edit.clock))
      assertEquals(type != "tupa.note", zone.revisionConflict(pending, "elsewhere"))
      for (i in 1..2) assertEquals(if (type == "tupa.note") null else edits[i - 1].clock, edits[i].expected)
    }
    for (type in listOf("tupa.repayment", "tupa.repaymentReversal")) {
      assertFailsWith<RecordProblem.Immutable> {
        Zone().append(listOf(Write.Create(type, fields(), id = "one"), Write.Remove("one")), "trip", "me", "phone")
      }
    }
  }

  @Test
  fun opensOnlyTheDirectoryAndReadsOneZoneWithItsPendingEdits() = runBlocking {
    val first = open()
    val (trip, headerID) = first.createZone("Trip", header, listOf(NewRecord("tupa.participant", fields("name" to "Lin"))))
    val (other, _) = first.createZone("Other", header)
    val ids = first.write(trip, listOf(
      Write.Create("tupa.task", fields("title" to "Pack")),
      Write.Create("tupa.note", fields("title" to "Ticket")),
    ))
    first.sync()
    assertEquals(0, first.content.value.pending)
    val disk = ZoneFiles(File(folder, "phone"), "a/tupa.trip")
    val compact = disk.load("tupa.trip").getValue(trip)
    assertTrue(compact.base.size == 2 && headerID in compact.base)
    val second = open()
    val content = second.content.value
    assertEquals(3, content.directoryRecords.size)
    assertEquals(4, content.recordsIn(trip).size)
    assertEquals(1, content.recordsIn(other).size)
    second.write(trip, listOf(Write.Update(ids[0], fields("title" to "Done"))))
    val review = second.pendingRecords(trip).single()
    val restarted = open()
    val next = restarted.content.value
    assertEquals(1, next.pending)
    assertEquals(3, next.directoryRecords.size)
    assertEquals(review.operations, restarted.pendingRecords(trip).single().operations)
    assertTrue(next.recordsIn(trip).any { it.id == ids[0] && it.payload["title"].text == "Done" })
    val pending = disk.load("tupa.trip").getValue(trip)
    assertTrue(ids[0] in pending.base && ids[1] !in pending.base)
    restarted.write(trip, listOf(Write.Remove(ids[1])))
    assertTrue(second.content.value.recordsIn(trip).isEmpty())
    restarted.sync()
    val latest = open()
    val final = latest.content.value
    assertEquals(0, final.pending)
    assertEquals(3, final.recordsIn(trip).size)
    assertEquals(4, final.records.size)
    assertTrue(final.records.any { it.id == ids[0] && it.payload["title"].text == "Done" })
    latest.left(other)
    assertEquals(3, latest.content.value.recordsIn(trip).size)
    latest.close()
    assertTrue(latest.content.value.recordsIn(trip).isEmpty())
  }

  @Test
  fun appliesAllWritesOrNone() {
    val store = RecordStore()
    val (zone, id) = store.createZone("Trip", header)
    assertFailsWith<RecordProblem.NotFound> {
      store.write(zone, listOf(Write.Update(id, fields("title" to "Nara")), Write.Remove("missing")))
    }
    val large = buildJsonObject { for (n in 0..256) put("key$n", "draft") }
    val invalid = listOf(
      Write.Update(id, fields("title" to "B"), listOf("title")),
      Write.Update(id, large),
      Write.Update(id, fields(), (0..128).map { "key$it" }),
    )
    for (edit in invalid) {
      assertFailsWith<RecordProblem.InvalidPatch> {
        store.write(zone, listOf(Write.Update(id, fields("title" to "Nara")), edit))
      }
    }
    assertEquals(listOf("Kyoto"), store.titles)
  }

  @Test
  fun aPaymentStaysAsItIs() {
    val store = RecordStore()
    val (zone) = store.createZone("Trip", header)
    val payment = store.write(zone, listOf(Write.Create("tupa.repayment", fields()))).single()
    assertFailsWith<RecordProblem.Immutable> { store.write(zone, listOf(Write.Remove(payment))) }
  }

  @Test
  fun asksOnceWhenNothingIsNew() = runBlocking {
    val phone = open()
    val laptop = open("laptop")
    val (kyoto) = phone.createZone("Kyoto", header)
    phone.createZone("Nara", header)
    phone.sync()
    laptop.sync()
    server.asked.clear()
    phone.sync()
    assertEquals(listOf("GET me/records"), server.asked)

    laptop.write(kyoto, listOf(Write.Create("tupa.task", fields("title" to "Pack"))))
    laptop.sync()
    server.asked.clear()
    phone.sync()
    // Only the zone with news.
    assertEquals(listOf("GET me/records", "GET sync"), server.asked)
    assertTrue("Pack" in phone.titles)
  }

  @Test
  fun temporaryFailuresKeepEditsUntilRecovery() = runBlocking {
    val phone = open()
    phone.createZone("Trip", header)
    for (status in listOf(408, 429, 503, 403, 409)) {
      server.failure = ServerFailure.Refused(status)
      phone.sync()
      val expected = if (status in listOf(403, 409)) SyncState.Blocked else SyncState.Offline
      assertEquals(expected to 1, phone.content.value.let { it.sync to it.pending })
      val display = phone.content.value.display
      assertEquals(true, display.showsNotice && !display.allowsEmpty)
      assertEquals(expected == SyncState.Offline, display.offersRetry)
      assertEquals(null, phone.content.value.lastSync)
    }
    server.failure = null
    phone.sync()
    assertEquals(SyncState.Synced to 0, phone.content.value.let { it.sync to it.pending })
  }

  @Test
  fun keepsOfflineEditsAndDeliversThem() = runBlocking {
    val phone = open()
    val laptop = open("laptop")
    server.failure = ServerFailure.Unreachable()
    val (zone, id) = phone.createZone("Trip", header)
    phone.sync()
    assertEquals(SyncState.Offline to 1, phone.content.value.let { it.sync to it.pending })

    // A restart keeps the edit.
    val reopened = open()
    assertEquals(listOf("Kyoto"), reopened.titles)
    server.failure = null
    reopened.sync()
    assertEquals(SyncState.Synced to 0, reopened.content.value.let { it.sync to it.pending })
    laptop.sync()
    assertEquals(listOf("Kyoto"), laptop.titles)

    // Two devices change different fields of one record.
    laptop.write(zone, listOf(Write.Update(id, fields("title" to "Nara"))))
    reopened.write(zone, listOf(Write.Update(id, fields("scene" to "tower"))))
    reopened.write(zone, (1..12).map { Write.Create("tupa.task", fields("title" to "t$it")) })
    for (store in listOf(laptop, reopened, laptop)) store.sync()
    for (store in listOf(laptop, reopened)) {
      val trip = store.records.single { it.id == id }.payload
      assertEquals("Nara" to "tower", trip["title"].text to trip["scene"].text)
      assertEquals(13, store.records.size)
    }
  }

  @Test
  fun remembersOnlyCompletedSyncs() = runBlocking {
    val values = mutableMapOf<String, Long>()
    val db = object : LocalSQL {
      override fun execute(sql: String, vararg arguments: Any) {
        if (sql == HistorySQL.create) return
        check(sql == HistorySQL.save)
        values[arguments[0] as String] = arguments[1] as Long
      }
      override fun integer(sql: String, key: String): Long? {
        check(sql == HistorySQL.read)
        return values[key]
      }
    }
    fun device() = RecordStore(File(folder, "phone"), "a", "tupa.trip", server, db)
    val phone = device()
    assertEquals(null, phone.content.value.lastSync)
    phone.sync()
    val saved = checkNotNull(phone.content.value.lastSync)
    phone.createZone("Trip", header)
    server.failure = ServerFailure.SignedOut()
    phone.sync()
    phone.close()
    val again = device().content.value
    assertEquals(saved, again.lastSync)
    assertEquals(1, again.pending)
    assertEquals(null, SyncHistory(db, "other/tupa.trip").read())
    assertEquals(null, SyncHistory(db, "a/tupa.note").read())
  }

  @Test
  fun pendingEditsKeepTheWriterOfTheNewestRevision() {
    val original = tupaJson.decodeFromString<Zone>(zoneFixture)
    val remote = original.base.getValue("ticket").copy(updatedAt = "1700000000000-000003-phone", updatedBy = "other")
    val zone = original.copy(base = mapOf("ticket" to remote))
    val pending = zone.records("trip", "local").getValue("ticket")
    assertTrue(pending.deleted && pending.updatedBy == "other" && pending.updatedAt == remote.updatedAt)
    val (restored, _) = zone.append(listOf(Write.Restore("ticket")), "trip", "local", "phone")
    val next = restored.records("trip", "local").getValue("ticket")
    assertTrue(!next.deleted && next.updatedBy == "local" && next.updatedAt == restored.clock)
  }

  @Test
  fun reviewsSupersededFieldsAcrossChunks() = runBlocking {
    val phone = open()
    val (zone, id) = phone.createZone("Trip", header)
    phone.sync()
    val patch = buildJsonObject { for (n in 0 until 31) put("key$n", "draft") }
    phone.write(zone, listOf(Write.Update(id, patch, listOf("title")), Write.Remove(id)))
    val original = phone.pendingRecords(zone).single()
    phone.recover(RecordStore.Recovery.Pause, original, zone)
    val log = checkNotNull(server.take(zone))
    val other = log.last()
    val files = ZoneFiles(File(folder, "phone"), "a/tupa.trip")
    val clock = Zone.tick(files.load().getValue(zone).clock, uuid7())
    val changes = listOf("p:title", "p:key0", "p:key30", "deleted").associateWith { clock }
    log += other.copy(updatedAt = clock, clocks = other.clocks + changes)
    server.returnZone(zone, log)
    phone.sync()
    val again = open()
    val review = again.pendingRecords(zone).single()
    assertEquals(3, review.supersededFields)
    assertTrue(review.deletionSuperseded && review.paused)
    assertEquals(original.operations, review.operations)
    again.write(zone, listOf(Write.Restore(id), Write.Update(id, fields("key0" to "new"))))
    val updated = again.pendingRecords(zone).single()
    assertEquals(2, updated.supersededFields)
    assertTrue(!updated.deletionSuperseded)
  }

  @Test
  fun syncRequiresZoneOnEveryReceipt() = runBlocking {
    val phone = open()
    val (zone) = phone.createZone("Trip", header)
    val review = phone.pendingRecords(zone).single()
    server.omitReceiptZone = true
    phone.sync()
    assertEquals(SyncState.Blocked, phone.content.value.sync)
    val again = open()
    assertEquals(listOf(review), again.pendingRecords(zone))
    again.sync()
    assertEquals(0, again.content.value.pending)
  }

  @Test
  fun aSecondStoreCanStopAnOlderUpload() = runBlocking {
    val writer = open()
    val (zone) = writer.createZone("Trip", header)
    writer.sync()
    writer.write(zone, listOf(Write.Create("tupa.file", fields("title" to "Private"), file = "pass".toByteArray())))
    val review = writer.pendingRecords(zone).single()
    val current = open()
    current.recover(RecordStore.Recovery.Pause, review, zone)
    assertTrue(writer.pendingRecords(zone).isEmpty())
    server.asked.clear()
    writer.sync()
    assertTrue(server.asked.all { it.startsWith("GET ") })
    assertFailsWith<java.io.IOException> { writer.recover(RecordStore.Recovery.Export, review, zone) }
    assertTrue(open().pendingRecords(zone).single().paused)
    current.recover(RecordStore.Recovery.Retry, review, zone)
    current.sync()
    assertEquals(0, current.content.value.pending)
  }

  @Test
  fun reviewsOneRecordAtATime() = runBlocking {
    val store = open()
    val (zone, id) = store.createZone("Trip", header)
    store.sync()
    store.write(zone, listOf(Write.Update(id, fields("title" to "Private"))))
    val stale = store.pendingRecords(zone).single()
    store.write(zone, listOf(Write.Update(id, fields("title" to "Later"))))
    assertFailsWith<RecordProblem.NotFound> { store.recover(RecordStore.Recovery.Export, stale, zone) }
    val review = store.pendingRecords(zone).single()
    store.recover(RecordStore.Recovery.Pause, review, zone)
    store.close()
    assertTrue(store.pendingRecords(zone).isEmpty())
    assertFailsWith<RecordProblem.NotFound> {
      store.recover(RecordStore.Recovery.Export, review, zone)
    }
    val copy = open()
    copy.write(zone, listOf(Write.Create("tupa.task", fields("title" to "Pack"))))
    copy.sync()
    assertEquals(SyncState.Blocked to 2, copy.content.value.let { it.sync to it.pending })
    assertTrue(copy.pendingRecords(zone).single().paused)
    val text = copy.recover(RecordStore.Recovery.Export, review, zone)!!.decodeToString()
    assertTrue("Private" in text && "Later" in text)
    assertTrue("Kyoto" !in text && "Pack" !in text)
    assertTrue(review.operations.all { it in text })
    copy.recover(RecordStore.Recovery.Retry, review, zone)
    copy.sync()
    assertEquals(SyncState.Synced to 0, copy.content.value.let { it.sync to it.pending })
  }

  @Test
  fun keepsARefusedEdit() = runBlocking {
    val store = open()
    val (zone) = store.createZone("Trip", header)
    store.sync()
    store.write(zone, listOf(Write.Create("tupa.task", fields("title" to "Pack"))))
    server.failure = ServerFailure.Refused(409)
    store.sync()
    assertEquals(SyncState.Blocked to 1, store.content.value.let { it.sync to it.pending })
    assertEquals(listOf("Kyoto", "Pack"), store.titles)
  }

  @Test
  fun keepsTheFileOfARecord() = runBlocking {
    val phone = open()
    val laptop = open("laptop")
    val photo = "a photo".toByteArray()
    val (zone, id) = phone.createZone("Trip", header)
    phone.write(zone, listOf(Write.Update(id, fields(), listOf("photo", "assetId"), photo)))
    val hash = phone.records.single().payload["assetId"].text!!
    // It is there before the server has it, and after a restart.
    assertContentEquals(photo, phone.file(hash, zone))
    assertContentEquals(photo, open().file(hash, zone))
    phone.sync()
    assertEquals(SyncState.Synced, phone.content.value.sync)
    laptop.sync()
    assertContentEquals(photo, laptop.file(hash, zone))
    // Once seen, it needs no connection.
    server.failure = ServerFailure.Unreachable()
    assertContentEquals(photo, laptop.file(hash, zone))
  }

  @Test
  fun followsTheZonesOfOthers() = runBlocking {
    val owner = open()
    val guest = open("guest")
    val (zone) = owner.createZone("Trip", header)
    owner.sync()
    val access = JoinedZone(JoinedZone.Role.Edit, JoinedZone.Owner("Zoe"))
    server.joined[zone] = access
    guest.sync()
    assertEquals(mapOf(zone to access), guest.content.value.joined)
    assertEquals(mapOf(zone to access), open("guest").content.value.joined)
    var lost = emptyList<Record>()
    guest.onLost = { lost = it }
    server.joined -= zone
    server.take(zone)
    guest.sync()
    assertTrue(guest.records.isEmpty() && guest.content.value.joined.isEmpty())
    assertEquals(listOf("tupa.trip"), lost.map { it.type })
    assertTrue(open("guest").records.isEmpty())
  }

  @Test
  fun leavingAZoneIsNoNews() = runBlocking {
    val owner = open()
    val guest = open("guest")
    val (zone) = owner.createZone("Trip", header)
    owner.sync()
    server.joined[zone] = JoinedZone(JoinedZone.Role.Edit, JoinedZone.Owner("Zoe"))
    guest.sync()
    guest.onLost = { error("Nobody took it away") }
    server.joined -= zone
    server.take(zone)
    guest.left(zone)
    assertTrue(guest.records.isEmpty())
    guest.sync()
    assertTrue(open("guest").records.isEmpty())
  }

  @Test
  fun neverChoosesBetweenTwoRestoredQueues() = runBlocking {
    val phone = open("source")
    fun snapshot(id: String) = tupaJson.encodeToString(
      Zone.serializer(), ZoneFiles(File(folder, "source"), "a/tupa.trip").load().getValue(id),
    ).toByteArray()
    val (zone, id) = phone.createZone("Trip", header)
    phone.sync()
    val current = File(folder, "phone/$zone.json")
    val held = File(folder, "phone/$zone.held")
    current.parentFile!!.mkdirs()
    val original = snapshot(zone)
    phone.write(zone, listOf(Write.Update(id, fields("title" to "Private edit"))))
    phone.close()
    val pending = snapshot(zone)
    held.writeBytes(pending)
    current.writeBytes(original)
    server.joined[zone] = JoinedZone(JoinedZone.Role.Edit, JoinedZone.Owner("Zoe"))
    val reopened = open()
    assertTrue(reopened.records.isEmpty())
    reopened.createZone("Another", NewRecord("tupa.trip", fields("title" to "Visible")))
    reopened.sync()
    assertEquals(SyncState.Blocked, reopened.content.value.sync)
    assertEquals(0, reopened.content.value.pending)
    assertEquals(listOf("Visible"), reopened.titles)
    assertContentEquals(original, current.readBytes())
    assertContentEquals(pending, held.readBytes())
    reopened.close()
  }

  @Test
  fun oldDownloadCannotCrossARejoin() = runBlocking {
    val owner = open()
    val guest = open("guest")
    val (zone) = owner.createZone("Trip", header)
    val bytes = "ticket".toByteArray()
    val hash = sha256(bytes)
    owner.write(zone, listOf(Write.Create("tupa.file", fields("title" to "Ticket"), file = bytes)))
    owner.sync()
    val editor = JoinedZone(JoinedZone.Role.Edit, JoinedZone.Owner("Zoe"))
    server.joined[zone] = editor
    guest.sync()
    server.delayNextFile = {
      server.joined -= zone
      val log = server.take(zone)!!
      guest.sync()
      server.returnZone(zone, log)
      server.joined[zone] = editor
      guest.sync()
    }
    assertEquals(null, guest.file(hash, zone))
    assertTrue(!File(folder, "guest/files/$zone/$hash").exists())
    assertContentEquals(bytes, guest.file(hash, zone))
    guest.close()
    assertEquals(null, guest.file(hash, zone))
    owner.close()
  }

  @Test
  fun rejectsBackwardDirectoryBeforeOpeningZones() = runBlocking {
    val owner = open()
    val (zone) = owner.createZone("Trip", header)
    owner.sync()
    val first = owner.records.single()
    server.joined[zone] = JoinedZone(JoinedZone.Role.Edit, JoinedZone.Owner("Zoe"))
    server.directoryPages += listOf(first, first.copy(id = uuid7()), first)
    server.asked.clear()
    val guest = open("guest")
    guest.sync()
    assertEquals(List(3) { "GET me/records" }, server.asked)
    assertEquals(SyncState.Blocked, guest.content.value.sync)
    assertTrue(guest.records.isEmpty() && guest.content.value.joined.isEmpty())
    guest.sync()
    assertEquals(JoinedZone.Role.Edit, guest.content.value.joined[zone]?.role)
    assertEquals(1, guest.records.size)
  }

  @Test
  fun recoversAfterAccessLoss() = runBlocking {
    val owner = open()
    val guest = open("guest")
    val (zone) = owner.createZone("Trip", header)
    owner.sync()
    val editor = JoinedZone(JoinedZone.Role.Edit, JoinedZone.Owner("Zoe"))
    server.joined[zone] = editor
    guest.sync()
    val bytes = "ticket".toByteArray()
    guest.write(zone, listOf(Write.Create("tupa.file", fields("title" to "Ticket"), file = bytes)))
    server.omitRoles = true
    server.asked.clear()
    guest.sync()
    assertEquals(SyncState.Blocked to 1, guest.content.value.let { it.sync to it.pending })
    assertTrue(server.asked.all { it.startsWith("GET ") })
    server.omitRoles = false
    server.rejectPost = true
    guest.sync()
    assertEquals(1, guest.content.value.pending)
    assertTrue(server.asked.contains("PUT assets/" + sha256(bytes)))
    val review = guest.pendingRecords(zone).single()
    server.loseUploadedBytes()
    server.joined -= zone
    val log = server.take(zone)!!
    guest.sync()
    val again = open("guest")
    assertTrue(again.records.isEmpty())
    assertEquals(null, again.file(sha256(bytes), zone))
    assertTrue(again.pendingRecords(zone).isEmpty())
    assertFailsWith<RecordProblem.NotFound> {
      again.recover(RecordStore.Recovery.Export, review, zone)
    }
    server.returnZone(zone, log)
    server.joined[zone] = editor.copy(role = JoinedZone.Role.View)
    server.omitRoles = true
    server.asked.clear()
    again.sync()
    assertTrue(again.records.isEmpty())
    server.omitRoles = false
    again.sync()
    assertEquals(SyncState.Blocked to 1, again.content.value.let { it.sync to it.pending })
    assertTrue(again.pendingRecords(zone).isEmpty())
    assertFailsWith<RecordProblem.NotFound> {
      again.recover(RecordStore.Recovery.Export, review, zone)
    }
    assertFailsWith<RecordProblem.NotFound> {
      again.write(zone, listOf(Write.Create("tupa.task", fields("title" to "No"))))
    }
    assertTrue(server.asked.all { it.startsWith("GET ") })
    server.joined[zone] = editor
    again.sync()
    owner.sync()
    assertEquals(0, again.content.value.pending)
    assertEquals(listOf("Kyoto", "Ticket"), owner.titles)
    assertContentEquals(bytes, owner.file(sha256(bytes), zone))
  }

  @Test
  fun retriesMissingAttachment() = runBlocking {
    val phone = open()
    val (zone, id) = phone.createZone("Trip", header)
    phone.sync()
    val bytes = "ticket".toByteArray()
    phone.write(zone, listOf(Write.Update(id, fields(), file = bytes)))
    val path = File(folder, "phone/files/$zone/" + sha256(bytes))
    assertTrue(path.delete())
    server.asked.clear()
    phone.sync()
    assertEquals(SyncState.Blocked to 1, phone.content.value.let { it.sync to it.pending })
    path.writeText("bad")
    phone.sync()
    assertTrue(server.asked.all { it.startsWith("GET ") })
    path.writeBytes(bytes)
    val again = open()
    again.sync()
    assertEquals(SyncState.Synced to 0, again.content.value.let { it.sync to it.pending })
    val laptop = open("laptop")
    laptop.sync()
    assertContentEquals(bytes, laptop.file(sha256(bytes), zone))
  }

  @Test
  fun holdsEditsAcrossAReusedCursor() = runBlocking {
    server.checkpoint = "a".repeat(32)
    val phone = open()
    val (zone) = phone.createZone("Trip", header)
    phone.sync()
    phone.write(zone, listOf(Write.Create("tupa.task", fields("title" to "Waiting"))))
    val review = phone.pendingRecords(zone).single()
    val again = open()
    server.asked.clear()
    server.checkpoint = "b".repeat(32)
    again.sync()
    assertEquals(RecordStore.Blocker.Behind, again.content.value.blockedBy)
    assertEquals(review, again.pendingRecords(zone).single())
    assertTrue(server.asked.all { it.startsWith("GET ") })
    server.checkpoint = "a".repeat(32)
    again.sync()
    assertEquals(0, again.content.value.pending)
  }

  @Test
  fun pausesAfterServerRollback() = runBlocking {
    val phone = open()
    val (zone) = phone.createZone("Trip", header)
    phone.sync()
    phone.write(zone, listOf(Write.Create("tupa.task", fields("title" to "Saved"))))
    phone.sync()
    phone.write(zone, listOf(Write.Create("tupa.task", fields("title" to "Waiting"))))
    val log = server.take(zone)!!
    server.returnZone(zone, log.take(1).toMutableList())
    val again = open()
    again.sync()
    assertEquals(RecordStore.Blocker.Behind, again.content.value.blockedBy)
    assertEquals(1, again.content.value.pending)
    assertEquals(listOf("Kyoto", "Saved", "Waiting"), again.titles)
    server.returnZone(zone, log)
    again.sync()
    assertEquals(0, again.content.value.pending)
    assertEquals(null, again.content.value.blockedBy)
  }

  @Test
  fun makesIdsInOrder() {
    val ids = List(5000) { uuid7() }
    assertEquals(ids.sorted(), ids)
    assertEquals(ids.size, ids.toSet().size)
    assertEquals(7 to 2, UUID.fromString(ids.first()).let { it.version() to it.variant() })
  }

  @Test
  fun neverTurnsTheClockBack() {
    val future = "9999999999998-999999-device"
    assertTrue(Zone.tick(future, "device") > future)
  }
}
