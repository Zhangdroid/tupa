package one.tupa.records

import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/** An edit that waits for the server. */
@Serializable
internal data class Edit(
  val op: String,
  val id: String,
  val type: String? = null,
  val patch: Payload = JsonObject(emptyMap()),
  val unset: List<String> = emptyList(),
  val deleted: Boolean? = null,
  val clock: String,
  /** Previous revision for a guarded change to a shared fact. */
  val expected: String? = null,
) {
  fun stamp(clocks: MutableMap<String, String>) {
    for (key in patch.keys) clocks["p:$key"] = clock
    for (key in unset) clocks["p:$key"] = clock
    if (deleted != null) clocks["deleted"] = clock
  }
}

sealed class RecordProblem(message: String) : Exception(message) {
  class InvalidPatch : RecordProblem("invalid_patch")

  class NotFound : RecordProblem("not_found")

  /** A payment is history. Record a reversal instead of changing it. */
  class Immutable : RecordProblem("immutable")
}

/**
 * Everything this device knows about one zone: what the server confirmed, and the edits on top. SQLite commits each
 * set of edits with its clock, cursor and upload references.
 */
@Serializable
internal data class Zone(
  val base: Map<String, Record> = emptyMap(),
  val queue: List<Edit> = emptyList(),
  /** The name of a zone that the server does not have yet. */
  val name: String? = null,
  val cursor: Long = 0,
  val checkpoint: String? = null,
  val clock: String = "",
  /** Set in a zone of someone else. */
  val joined: JoinedZone? = null,
  /** Sources retained until the feed confirms the edits, by their SHA-256. */
  val uploads: List<String> = emptyList(),
  val paused: Set<String>? = null,
) {
  /** Called only with the ordered edits of one record. */
  fun revisionConflict(edits: List<Edit>, confirmed: String?): Boolean {
    val expected = edits.firstOrNull()?.expected
    return RustCore.conflict(
      if (expected == null) 0 else 1,
      if (expected == confirmed) 1 else 0,
      if (edits.any { it.clock == confirmed }) 1 else 0,
    ) == 1
  }

  /** Live records, with the waiting edits applied. */
  fun records(zoneId: String, account: String): MutableMap<String, Record> {
    val result = base.toMutableMap()
    for (edit in queue) apply(edit, result, zoneId, account)
    return result
  }

  /** The zone with these writes in its queue, and the ids of the records they create. */
  fun append(
    writes: List<Write>,
    zoneId: String,
    account: String,
    device: String,
  ): Pair<Zone, List<String>> {
    val view = records(zoneId, account)
    val created = mutableListOf<String>()
    var last = clock
    val edits =
      writes.map { write ->
        last = tick(last, device)
        val edit =
          when (write) {
            is Write.Create ->
              Edit(
                uuid7(),
                write.id ?: uuid7(),
                write.type,
                write.payload,
                clock = last,
              ).also { created += it.id }
            is Write.Update ->
              Edit(uuid7(), write.id, patch = write.patch, unset = write.unset, clock = last)
            is Write.Remove -> Edit(uuid7(), write.id, deleted = true, clock = last)
            is Write.Restore -> Edit(uuid7(), write.id, deleted = false, clock = last)
          }
        val checked = check(edit, view[edit.id])
        apply(checked, view, zoneId, account)
        checked
      }
    return copy(queue = queue + edits, clock = last) to created
  }

  private fun check(edit: Edit, current: Record?): Edit {
    val overlap = edit.unset.any { it in edit.patch }
    if (RustCore.patch(edit.patch.size, edit.unset.size, if (overlap) 1 else 0) == 0) {
      throw RecordProblem.InvalidPatch()
    }
    if (current == null) {
      if (edit.type == null) throw RecordProblem.NotFound()
      return edit
    }
    val selected = !current.type.startsWith("tupa.") &&
      ("personalSelectionV1" in current.payload || "personalSelectionV1" in edit.patch)
    return when (revision(current.type, selected)) {
      1 -> edit.copy(expected = current.updatedAt)
      2 -> throw RecordProblem.Immutable()
      else -> edit
    }
  }

  /** A review uses the last pending write per key. Confirmation checks each edit separately. */
  fun fieldEvidence(edits: List<Edit>, confirmed: Record?, lost: ((String) -> Unit)? = null): Int {
    val clocks = mutableMapOf<String, String>()
    for (edit in edits) edit.stamp(clocks)
    var result = 0
    for (chunk in clocks.entries.chunked(15)) {
      var orders = 0
      for ((index, field) in chunk.withIndex()) {
        val remote = confirmed?.clocks?.get(field.key).orEmpty()
        val order = remote.compareTo(field.value).coerceIn(-1, 1) + 1
        orders = orders or (order shl (2 * index))
      }
      val mask = RustCore.fields(orders, chunk.size)
      result = result or mask
      if (lost != null) {
        for ((index, field) in chunk.withIndex()) {
          if (mask and (1 shl index) != 0) lost(field.key)
        }
      }
    }
    return result
  }

  fun confirmation(batch: List<Edit>): Int {
    val pending = queue.mapTo(mutableSetOf()) { it.op }
    return batch.foldIndexed(0) { slot, mask, edit ->
      val record = base[edit.id]
      RustCore.confirm(
        mask, slot, if (pending.remove(edit.op)) 1 else 0,
        record?.updatedAt.orEmpty().compareTo(edit.clock).coerceIn(-1, 1),
        fieldEvidence(listOf(edit), record),
      )
    }
  }

  companion object {
    private val stamp =
      DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)

    private fun apply(
      edit: Edit,
      records: MutableMap<String, Record>,
      zoneId: String,
      account: String,
    ) {
      val record =
        records[edit.id]
          ?: Record(
            id = edit.id,
            zoneId = zoneId,
            type = edit.type ?: "",
            createdAt = stamp.format(Instant.ofEpochMilli(edit.clock.take(13).toLong())),
            updatedAt = edit.clock,
            updatedBy = account,
            payload = JsonObject(emptyMap()),
          )
      val clocks = record.clocks.toMutableMap()
      edit.stamp(clocks)
      val plan =
        RustCore.overlay(
          if (record.deleted) 1 else 0,
          edit.deleted?.let { if (it) 1 else 0 } ?: -1,
          edit.clock.compareTo(record.updatedAt).coerceIn(-1, 1),
        )
      val newest = plan and 4 != 0
      records[edit.id] =
        record.copy(
          payload = JsonObject(record.payload + edit.patch - edit.unset.toSet()),
          clocks = clocks,
          deleted = plan and 1 != 0,
          updatedAt = if (newest) edit.clock else record.updatedAt,
          updatedBy = if (newest) account else record.updatedBy,
        )
    }

    /** A clock that never runs backwards: milliseconds, a counter and the device. */
    fun tick(previous: String, device: String): String {
      val last = previous.take(13).toLongOrNull() ?: 0
      val counter = previous.drop(14).take(6).toIntOrNull() ?: 0
      val next = RustCore.tick(last, counter, System.currentTimeMillis())
      val padded = (next and 0xfffffL).toString().padStart(6, '0')
      return "${next ushr 20}-$padded-$device"
    }
  }
}
