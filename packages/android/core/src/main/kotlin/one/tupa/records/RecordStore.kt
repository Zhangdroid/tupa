package one.tupa.records

import java.io.File
import java.security.MessageDigest
import java.util.UUID
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** [Blocked] means the server refused an edit. The edit stays on the device. */
enum class SyncState(val id: String, internal val wire: Int) {
  Synced("synced", 0),
  Syncing("syncing", 1),
  Offline("offline", 2),
  Blocked("blocked", 3),
  SignedOut("signed-out", 4),

  /** Samples in memory, without a server. */
  Demo("demo", 5),
}

class SyncDisplay internal constructor(state: SyncState, history: Boolean) {
  private val flags = RustCore.syncDisplay(state.wire, if (history) 1 else 0)
  val allowsEmpty get() = flags and 1 != 0
  val showsNotice get() = flags and 2 != 0
  val offersRetry get() = flags and 4 != 0
  val allowsSync get() = flags and 8 != 0
  val waiting get() = flags and 16 != 0
}

/** Why a request had no answer that can be used. */
sealed class ServerFailure(message: String) : Exception(message) {
  class Unreachable : ServerFailure("unreachable")

  class SignedOut : ServerFailure("signed_out")

  class Refused(val status: Int) : ServerFailure("refused_$status")

  class MissingAttachment : ServerFailure("missing_attachment")

  class Invalid : ServerFailure("invalid")
}

/** Sends requests as the signed-in person. `path` starts after `/v1/`. */
fun interface RecordServer {
  suspend fun send(path: String, method: String, zone: String?, body: ByteArray?): ByteArray
}

fun sha256(bytes: ByteArray): String =
  MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

/** A record that starts a zone, or comes with it. */
class NewRecord(
  val type: String,
  val payload: Payload,
  val id: String? = null,
  val file: ByteArray? = null,
)

/**
 * What a screen needs from storage. Reads and writes the device's own copy, and syncs with the
 * server whenever it can. Call it from any thread.
 */
class RecordStore
private constructor(
  private val files: ZoneFiles?,
  private val server: RecordServer?,
  /** Whose records these are. */
  val account: String,
  private val directory: String,
  private val history: SyncHistory?,
) {
  enum class Blocker(val id: String) {
    Behind("behind"),
    Attachment("attachment"),
    ViewOnly("viewOnly"),
  }

  data class Content(
    val blockedBy: Blocker? = null,
    val lastSync: Long? = null,
    /** The first screen only needs headers and participants. */
    val directoryRecords: List<Record> = emptyList(),
    val pending: Int = 0,
    val sync: SyncState,
    /** Zones of other people that this person joined. Their own have no entry. */
    val joined: Map<String, JoinedZone> = emptyMap(),
    private val read: ((String?) -> List<Record>)? = null,
  ) {
    /** Explicit whole-library reads remain available to single-list consumers. */
    val display = SyncDisplay(sync, lastSync != null)
    val records by lazy { read?.invoke(null) ?: directoryRecords }
    fun recordsIn(zone: String) = read?.invoke(zone) ?: records.filter { it.zoneId == zone }
  }

  private val device = files?.device ?: uuid7()
  private val zones = files?.load(directory, expected = files.generation)?.toMutableMap() ?: mutableMapOf()
  private val deferred = zones.keys.toMutableSet()

  /** Zones that this person left while the app was open. */
  private val left = mutableSetOf<String>()

  /** A new invitation to the same zone must not accept an earlier download. */
  private val downloads = mutableMapOf<String, Any>()

  /** Zones already shown, so an edit does not work out every other trip again. */
  private val views = mutableMapOf<String, List<Record>>()

  /** Files of samples, by their SHA-256. */
  private val memory = mutableMapOf<String, ByteArray>()
  private val shown =
    MutableStateFlow(
      Content(
        sync = if (server == null) SyncState.Demo else SyncState.Syncing,
        lastSync = history?.read(),
      )
    )
  val content: StateFlow<Content> = shown.asStateFlow()

  /** Called when someone took away the access to a joined zone, with the records it had. */
  @Volatile var onLost: ((List<Record>) -> Unit)? = null

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val lock = Any()
  private var running: Job? = null
  /** Zones whose last sync did not get through. */
  private val troubled = mutableSetOf<String>()
  private var again = false
  private var polling: Job? = null
  private var retrySeconds = 0

  /**
   * [folder] belongs to one person on one server. [directory] is the record type of a zone header,
   * such as `tupa.trip`. It finds the zones of this app.
   */
  constructor(
    folder: File,
    account: String,
    directory: String,
    server: RecordServer,
    database: LocalSQL? = null,
  ) : this(
    ZoneFiles(folder, "$account/$directory"), server, account, directory,
    database?.let { SyncHistory(it, "$account/$directory") },
  )

  /** Keeps records in memory, for samples, previews and tests. */
  constructor() : this(null, null, "demo", "", null)

  init {
    refresh(zones.keys)
  }

  /** Starts a private zone whose first record is [header]. Returns once it is on the device. */
  fun createZone(
    label: String,
    header: NewRecord,
    more: List<NewRecord> = emptyList(),
  ): Created {
    val zoneId = uuid7()
    // The server requires a unique name. Apps show the title of the header.
    val zone = Zone(name = "$label · ${zoneId.takeLast(10)}")
    val writes = (listOf(header) + more).map { Write.Create(it.type, it.payload, it.id, it.file) }
    val created = synchronized(lock) { commit(zone, zoneId, writes) }
    edited()
    return Created(zoneId, created.first())
  }

  data class Created(val zoneId: String, val id: String)

  data class PendingRecord(
    val id: String,
    val operations: List<String>,
    val paused: Boolean,
    val revisionConflict: Boolean = false,
    val supersededFields: Int = 0,
    val deletionSuperseded: Boolean = false,
  )

  enum class Recovery { Export, Pause, Retry }

  @Serializable private data class PendingCopy(val operations: List<Edit>, val version: Int = 1)

  fun pendingRecords(zoneId: String): List<PendingRecord> = synchronized(lock) {
    if (!scope.isActive) return emptyList()
    val zone = zones[zoneId] ?: return emptyList()
    if (zone.joined?.role == JoinedZone.Role.View) return emptyList()
    try {
      if (files?.isHeld(zoneId) == true) return emptyList()
    } catch (_: java.io.IOException) {
      return emptyList()
    }
    zone.queue.groupBy { it.id }.map { (id, edits) ->
      var fields = 0
      var deletion = false
      zone.fieldEvidence(edits, zone.base[id]) { key ->
        if (key == "deleted") deletion = true else fields++
      }
      PendingRecord(
        id, edits.map { it.op }, id in zone.paused.orEmpty(),
        zone.revisionConflict(edits, zone.base[id]?.updatedAt), fields, deletion,
      )
    }.sortedBy { it.id }
  }

  /** A private copy contains only the reviewed changes. Files and server snapshots stay here. */
  fun recover(action: Recovery, review: PendingRecord, zoneId: String): ByteArray? {
    synchronized(lock) {
      if (!scope.isActive || files?.isHeld(zoneId) == true) throw RecordProblem.NotFound()
      val zone = zones[zoneId] ?: throw RecordProblem.NotFound()
      val edits = zone.queue.filter { it.id == review.id }
      val same = edits.isNotEmpty() && edits.map { it.op } == review.operations
      val writable = if (zone.joined?.role == JoinedZone.Role.View) 0 else 1
      val paused = zone.paused.orEmpty()
      when (RustCore.recovery(action.ordinal, writable, if (same) 1 else 0, if (running == null) 0 else 1)) {
        1 -> {
          val copy = PendingCopy(edits.map { it.copy(expected = null) })
          return tupaJson.encodeToString(PendingCopy.serializer(), copy).toByteArray()
        }
        2 -> save(zoneId, zone.copy(paused = paused + review.id))
        3 -> save(zoneId, zone.copy(paused = paused - review.id))
        else -> throw RecordProblem.NotFound()
      }
    }
    edited()
    return null
  }

  /** Applies all writes, or none. Returns the ids of the created records. */
  fun write(zoneId: String, writes: List<Write>): List<String> {
    val created =
      synchronized(lock) {
        val zone = zones[zoneId] ?: throw RecordProblem.NotFound()
        val complete = if (zoneId in deferred && files != null) {
          files.load(detail = zoneId, expected = files.generation)[zoneId] ?: throw RecordProblem.NotFound()
        } else zone
        commit(complete, zoneId, writes)
      }
    edited()
    return created
  }

  private fun commit(zone: Zone, id: String, writes: List<Write>): List<String> {
    val viewer = zone.joined?.role == JoinedZone.Role.View
    if (RustCore.writable(if (viewer) 1 else 0, 1, 1, 0) != 1) throw RecordProblem.NotFound()
    val uploads = mutableListOf<String>()
    // Files are put away first. The records then only name them.
    val named = writes.map { shelve(it, id, uploads) }
    val (next, created) = zone.append(named, id, account, device)
    save(id, next.copy(uploads = next.uploads.filter { it !in uploads } + uploads))
    return created
  }

  private fun shelve(write: Write, zone: String, uploads: MutableList<String>): Write {
    val file =
      when (write) {
        is Write.Create -> write.file
        is Write.Update -> write.file
        else -> null
      } ?: return write
    val hash = sha256(file)
    if (files == null) {
      memory[hash] = file
    } else {
      files.keep(file, hash, zone)
      uploads += hash
    }
    fun naming(payload: Payload) = JsonObject(payload + ("assetId" to JsonPrimitive(hash)))
    return when (write) {
      is Write.Create -> Write.Create(write.type, naming(write.payload), write.id)
      is Write.Update -> Write.Update(write.id, naming(write.patch), write.unset - "assetId")
      else -> write
    }
  }

  /** The file that a record of this zone names in `assetId`. Null when it cannot be reached. */
  suspend fun file(hash: String, zone: String): ByteArray? =
    withContext(Dispatchers.IO) {
      if (!hash.matches(Regex("[0-9a-f]{64}"))) return@withContext null
      val (access, sample) = synchronized(lock) {
        if (!scope.isActive || zone !in zones) return@withContext null
        downloads.getOrPut(zone) { Any() } to memory[hash]
      }
      val known = sample ?: files?.file(hash, zone)
      val valid = known != null && sha256(known) == hash
      synchronized(lock) {
        if (!scope.isActive || downloads[zone] !== access) return@withContext null
        if (valid) return@withContext known
      }
      if (server == null) return@withContext null
      try {
        val file = server.send("assets/$hash", "GET", zone, null)
        if (sha256(file) != hash) return@withContext null
        synchronized(lock) {
          if (!scope.isActive || downloads[zone] !== access) return@withContext null
          val _ = runCatching { files?.keep(file, hash, zone) }
          file
        }
      } catch (_: ServerFailure) {
        null
      }
    }

  private fun save(id: String, zone: Zone, changed: Map<String, Record> = emptyMap()) {
    files?.save(id, zone, changed, zones[id])
    zones[id] = zone
    refresh(listOf(id))
  }

  private fun refresh(ids: Collection<String>) {
    for (id in ids) {
      views[id] =
        zones.getValue(id).records(id, account).values.filter { !it.deleted }.sortedBy { it.id }
    }
    val snapshot = views.toSortedMap()
    val cold = deferred.toSet()
    val disk = files
    val expected = disk?.generation
    val lifetime = scope
    val person = account
    val content =
      Content(
        directoryRecords = snapshot.values.flatMap { rows ->
          rows.filter { it.type == directory || it.type == "tupa.participant" || server == null }
        },
        read = read@{ id ->
          if (!lifetime.isActive) return@read emptyList()
          // A previously published snapshot must never fetch another generation's records.
          try {
            val full = if (disk != null && (if (id == null) cold.isNotEmpty() else id in cold)) {
              disk.load(detail = id, expected = expected)
            } else emptyMap()
            val keys = if (id == null) snapshot.keys else listOf(id)
            keys.flatMap { key ->
              if (key in cold) {
                full[key]?.records(key, person)?.values?.filter { !it.deleted }?.sortedBy { it.id }.orEmpty()
              } else snapshot[key].orEmpty()
            }
          } catch (_: java.io.IOException) {
            emptyList()
          }
        },
        pending = if (server == null) 0 else zones.values.sumOf { it.queue.size },
        sync = shown.value.sync,
        joined = zones.mapNotNull { (id, zone) -> zone.joined?.let { id to it } }.toMap(),
      )
    shown.update { content.copy(sync = it.sync, blockedBy = it.blockedBy, lastSync = it.lastSync) }
  }

  private fun edited() {
    if (server == null) return
    shown.update { if (it.sync == SyncState.Synced) it.copy(sync = SyncState.Syncing) else it }
    if (synchronized(lock) { polling } != null) scope.launch { sync() }
  }

  // Sync

  /** Sync now and schedule the next poll after the last pass, including manual attempts. */
  fun resume() {
    if (server == null) return
    synchronized(lock) {
      if (polling == null) schedule(0)
    }
  }

  /** Called under lock. A sleeping poll never queues another pass behind a manual sync. */
  private fun schedule(seconds: Int) {
    polling?.cancel()
    polling = scope.launch {
      delay(seconds.seconds)
      synchronized(lock) {
        if (isActive && running == null) running = scope.launch { passes() }
      }
    }
  }

  fun pause() =
    synchronized(lock) {
      polling?.cancel()
      polling = null
    }

  /** Stops everything. The store cannot sync any more afterwards. */
  fun close() {
    pause()
    synchronized(lock) { downloads.clear() }
    scope.cancel()
  }

  /** Uploads waiting edits and fetches what changed elsewhere. */
  suspend fun sync() {
    if (server == null) return
    val job =
      synchronized(lock) {
        running?.also { again = true } ?: scope.launch { passes() }.also { running = it }
      }
    job.join()
  }

  private suspend fun passes() {
    do {
      synchronized(lock) { again = false }
      pass()
      val done = synchronized(lock) {
        if (!again) {
          running = null
          if (polling != null) schedule(if (retrySeconds > 0) retrySeconds else 30)
        }
        !again
      }
    } while (!done)
  }

  private suspend fun pass() {
    var result = if (files?.conflicts?.isNotEmpty() == true) SyncState.Blocked else SyncState.Synced
    var reason: Blocker? = null
    try {
      for ((id, plan) in discover()) {
        try {
          troubled += id
          when (plan) {
            SyncPlan.Behind -> {
              result = SyncState.Blocked
              reason = Blocker.Behind
              continue
            }
            SyncPlan.ViewOnly, SyncPlan.Unverified -> {
              pull(id)
              result = SyncState.Blocked
              if (plan == SyncPlan.ViewOnly && reason == null) reason = Blocker.ViewOnly
            }
            SyncPlan.Pull -> pull(id)
            SyncPlan.Reconcile -> reconcile(id)
            SyncPlan.Idle, SyncPlan.Revoke -> continue
          }
          troubled -= id
        } catch (error: ServerFailure) {
          if (reason == null && error is ServerFailure.MissingAttachment) reason = Blocker.Attachment
          result = explain(error)
          // One refused zone must not stop the others. No connection or no session stops them all.
          if (result != SyncState.Blocked) break
        }
      }
    } catch (error: ServerFailure) {
      result = explain(error)
    } catch (_: java.io.IOException) {
      // The device could not store what came. The next pass asks again.
      result = SyncState.Offline
    }
    if (result != SyncState.Offline) retrySeconds = 0
    val success =
      RustCore.success(
        if (result == SyncState.Synced) 1 else 0, shown.value.pending, System.currentTimeMillis()
      ).takeIf { it > 0 }
    shown.update {
      it.copy(
        sync = result,
        blockedBy = if (result == SyncState.Blocked) reason else null,
        lastSync = success ?: it.lastSync,
      )
    }
    if (success != null) history?.save(success)
  }

  private fun explain(error: ServerFailure): SyncState {
    val status = when (error) {
      is ServerFailure.MissingAttachment -> -1
      is ServerFailure.Invalid -> -2
      is ServerFailure.SignedOut -> 401
      is ServerFailure.Refused -> error.status
      else -> 0
    }
    return when (RustCore.failure(status)) {
      1 -> SyncState.SignedOut
      2 -> {
        retrySeconds = RustCore.retryDelay(status, shown.value.pending, retrySeconds)
        SyncState.Offline
      }
      else -> SyncState.Blocked
    }
  }

  @Serializable
  private class Page(
    val zoneId: String,
    val cursor: Long,
    val checkpoint: String? = null,
    val hasMore: Boolean,
    val items: List<Entry>,
  ) {
    @Serializable class Entry(val seq: Long, val record: Record)
  }

  @Serializable
  private class Listing(
    val items: List<Item>,
    val next: String? = null,
    /** Older servers do not have it. */
    val zones: Map<String, JoinedZone>? = null,
    /** The last change of each zone. Older servers do not have it, so every zone is asked. */
    val latest: Map<String, Long> = emptyMap(),
    val checkpoints: Map<String, String> = emptyMap(),
  ) {
    @Serializable class Item(val zoneId: String, val id: String? = null)
  }

  @Serializable private class Receipt(val id: String)

  @Serializable private class Receipts(val items: List<Record>)

  @Serializable private class Operations(val operations: List<Edit>, val checkpoint: String? = null)

  @Serializable private class Name(val name: String)

  private suspend inline fun <reified T> request(
    path: String,
    method: String = "GET",
    zone: String? = null,
    body: String? = null,
  ): T {
    val answer = server!!.send(path, method, zone, body?.toByteArray())
    try {
      return tupaJson.decodeFromString(answer.decodeToString())
    } catch (_: SerializationException) {
      throw ServerFailure.Invalid()
    } catch (_: IllegalArgumentException) {
      throw ServerFailure.Invalid()
    }
  }

  /** The zone as it is now. Null once the access to it was taken away. */
  private fun zone(id: String) =
    synchronized(lock) { zones[id] } ?: throw ServerFailure.Refused(404)

  /** Changes a zone as it is now, because an edit may have been made while waiting. */
  private fun change(id: String, changed: Map<String, Record> = emptyMap(), change: (Zone) -> Zone) =
    synchronized(lock) {
      val zone = zone(id)
      val next = change(zone)
      if (next != zone) save(id, next, changed)
    }

  /**
   * Finds zones made on other devices, and those of other people that this person joined. Says where
   * the server has got to in each.
   */
  private suspend fun discover(): List<Pair<String, SyncPlan>> {
    val latest = mutableMapOf<String, Long>()
    val marks = mutableMapOf<String, String>()
    val known = mutableMapOf<String, JoinedZone>()
    val found = mutableSetOf<String>()
    var complete = 1
    var after: String? = null
    do {
      val start = after?.let { "&after=$it" } ?: ""
      val page: Listing = request("me/records?type=$directory&limit=30&shared=1$start")
      val last = page.items.lastOrNull()
      val matches = last?.id != null && page.next == "${last.zoneId}.${last.id}" &&
        runCatching { UUID.fromString(last.id) }.isSuccess
      complete = RustCore.directory(
        page.items.size, 30, if (page.next == null) 0 else 1,
        if (page.next.orEmpty() > after.orEmpty()) 1 else 0, if (matches) 1 else 0,
        complete, if (page.zones == null) 0 else 1,
      )
      if (complete < 0) throw ServerFailure.Invalid()
      latest += page.latest
      marks += page.checkpoints
      known += page.zones.orEmpty()
      for (item in page.items) {
        try {
          UUID.fromString(item.zoneId)
        } catch (_: IllegalArgumentException) {
          throw ServerFailure.Invalid()
        }
        found += item.zoneId
      }
      after = page.next
    } while (after != null)
    synchronized(lock) {
      for (id in found) {
        if (id in zones) continue
        val held = when {
          files?.conflicts?.contains(id) == true -> 2
          files?.isHeld(id) == true -> 1
          else -> 0
        }
        if (RustCore.admit(held, if (id in known) 1 else 0) == 1) zones[id] = Zone()
      }
    }
    for ((id, access) in known) {
      synchronized(lock) {
        val current = zones[id] ?: continue
        if (current.joined != access) {
          val resumed = files?.resume(id, access)
          if (resumed == null) save(id, current.copy(joined = access))
          else {
            zones[id] = resumed
            refresh(listOf(id))
          }
        }
      }
    }
    val plans =
      synchronized(lock) {
        zones.toSortedMap().map { (id, zone) ->
          id to syncPlan(
            shared = zone.joined != null,
            listed = id in known,
            complete = complete == 1,
            viewer = zone.joined?.role == JoinedZone.Role.View,
            pending = zone.queue.isNotEmpty() || zone.name != null || zone.uploads.isNotEmpty(),
            retry = id in troubled,
            cursor = zone.cursor,
            latest = latest[id],
            checkpoint = zone.checkpoint,
            remoteMark = marks[id],
          )
        }
      }
    for ((id, plan) in plans) if (plan == SyncPlan.Revoke) lose(id)
    return plans.filter { it.second != SyncPlan.Revoke && it.second != SyncPlan.Idle }
  }

  /** This person left a zone. It goes at once, and [onLost] is not told. */
  fun left(id: String) {
    synchronized(lock) { left += id }
    lose(id)
  }

  /** The owner took the access away, or this person left. */
  private fun lose(id: String) {
    val had =
      synchronized(lock) {
        val previous = zones.remove(id) ?: return
        downloads.remove(id)
        deferred.remove(id)
        val records = views.remove(id).orEmpty()
        // Publish the surviving zones against the generation committed by the hold.
        try {
          files?.lock(id, previous)
        } finally {
          refresh(emptyList())
        }
        records
      }
    if (synchronized(lock) { id !in left }) onLost?.invoke(had)
  }

  private suspend fun pull(id: String) {
    while (true) {
      val saved = zone(id)
      val cursor = saved.cursor
      val proof = saved.checkpoint?.let { "$cursor.$it" } ?: "1"
      val page: Page = request("sync?cursor=$cursor&limit=30&checkpoint=$proof", zone = id)
      if (page.zoneId != id) throw ServerFailure.Invalid()
      val changed = page.items.associate { it.record.id to it.record }
      change(id, changed) { zone ->
        var next = zone.cursor
        var clock = zone.clock
        for (entry in page.items) {
          val valid = entry.record.clocks.values.all { it <= entry.record.updatedAt }
          if (entry.record.zoneId != id ||
            RustCore.entry(next, entry.seq, cursor, if (valid) 1 else 0, 1, 0) != 1
          ) throw ServerFailure.Invalid()
          next = entry.seq
          clock = maxOf(clock, entry.record.updatedAt)
        }
        if (RustCore.page(next, page.cursor, cursor, page.items.size, 30, if (page.hasMore) 1 else 0) != 1)
          throw ServerFailure.Invalid()
        val mark = page.checkpoint
        if (mark != null && (mark.length != 32 || mark.any { it !in '0'..'9' && it !in 'a'..'f' }))
          throw ServerFailure.Invalid()
        val decision = RustCore.checkpoint(
          cursor, next, if (saved.checkpoint == null) 0 else 1, if (mark == null) 0 else 1,
          if (mark == saved.checkpoint) 1 else 0,
        )
        if (decision < 0) throw ServerFailure.Refused(409)
        zone.copy(
          checkpoint = if (decision == 1) mark else zone.checkpoint,
          base = zone.base + changed,
          cursor = next,
          clock = clock,
        )
      }
      if (!page.hasMore) return
    }
  }

  // A second store can pause an operation or revoke access while a request
  // is in flight. Validate the persisted generation before each outbound write.
  private fun checkDispatch(id: String) {
    if (!scope.isActive || files?.isHeld(id) == true) throw ServerFailure.Invalid()
  }

  private suspend fun reconcile(id: String) {
    zone(id).name?.let { name ->
      val body = tupaJson.encodeToString(Name.serializer(), Name(name))
      checkDispatch(id)
      val receipt: Receipt = request("zones/$id", "PUT", body = body)
      if (receipt.id != id) throw ServerFailure.Invalid()
      change(id) { it.copy(name = null) }
    }
    pull(id)
    // Edits made from now on wait for the next pass, so a busy editor cannot keep this one going.
    val start = zone(id)
    val ready = start.queue.filterNot { it.id in start.paused.orEmpty() }
    var offset = 0
    val sent = mutableSetOf<String>()
    while (offset < ready.size) {
      val current = zone(id)
      val batch = batch(ready.subList(offset, ready.size))
      if (batch.isEmpty()) throw ServerFailure.Invalid()
      val sources = batch.mapNotNull { it.patch["assetId"].text }.intersect(current.uploads.toSet())
      for (hash in sources) {
        if (!sent.add(hash)) continue
        val data = files?.file(hash, id)
        if (data == null || sha256(data) != hash) throw ServerFailure.MissingAttachment()
        checkDispatch(id)
        server!!.send("assets/$hash", "PUT", id, data)
      }
      val proof = current.checkpoint?.let { "${current.cursor}.$it" }
      val body = tupaJson.encodeToString(Operations.serializer(), Operations(batch, proof))
      checkDispatch(id)
      val receipts: Receipts = request("sync", "POST", id, body)
      var ids = 0
      var zonesMatched = 0
      for (i in 0 until minOf(batch.size, receipts.items.size)) {
        if (receipts.items[i].id == batch[i].id) ids = ids or (1 shl i)
        if (receipts.items[i].zoneId == id) zonesMatched = zonesMatched or (1 shl i)
      }
      if (RustCore.receipts(batch.size, receipts.items.size, ids, zonesMatched) != 1) {
        throw ServerFailure.Invalid()
      }
      // A receipt can predate edits from another device. Wait for the feed before letting go.
      pull(id)
      change(id) { zone ->
        val confirmed = zone.confirmation(batch)
        if (RustCore.settle(batch.size, confirmed, 0) != 2) throw ServerFailure.Invalid()
        val retired = batch.mapTo(mutableSetOf()) { it.op }
        val remaining = zone.queue.filterNot { it.op in retired }
        // Include edits made during the request. Save both lists atomically.
        val needed = remaining.mapNotNull { it.patch["assetId"].text }.toSet()
        val retained = zone.uploads.filter {
          it !in sources || RustCore.settle(batch.size, confirmed, if (it in needed) 1 else 0) != 2
        }
        zone.copy(queue = remaining, uploads = retained)
      }
      offset += batch.size
    }
    if (ready.size < start.queue.size) throw ServerFailure.Refused(403)
  }

  private fun batch(queue: List<Edit>): List<Edit> {
    var size = 0
    var count = 0
    return queue.takeWhile {
      size += tupaJson.encodeToString(Edit.serializer(), it).toByteArray().size
      RustCore.fits(++count, size) == 1
    }
  }

  /**
   * The zone for an app with one list for each person, such as books or habits. The first edit makes
   * it. Two devices that start without a connection each make one, so read the records of all zones
   * and write new ones here. Every device then picks the same zone.
   */
  fun homeZone(directory: String): String =
    // Ids begin with the time, so this is the oldest.
    (if (directory == this.directory) content.value.directoryRecords else content.value.records)
      .filter { it.type == directory }.minOfOrNull { it.zoneId }
      ?: createZone(directory, NewRecord(directory, JsonObject(emptyMap()))).zoneId
}
