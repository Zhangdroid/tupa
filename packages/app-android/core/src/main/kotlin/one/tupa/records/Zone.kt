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
  /** The version this edit was made on. The server requires it for money. */
  val expected: String? = null,
)

sealed class RecordProblem(message: String) : Exception(message) {
  class NotFound : RecordProblem("not_found")

  /** A payment is history. Record a reversal instead of changing it. */
  class Immutable : RecordProblem("immutable")
}

/**
 * Everything this device knows about one zone: what the server confirmed, and the edits on top. It
 * is stored as one file, so a set of edits is saved completely or not at all.
 */
@Serializable
internal data class Zone(
  val base: Map<String, Record> = emptyMap(),
  val queue: List<Edit> = emptyList(),
  /** The name of a zone that the server does not have yet. */
  val name: String? = null,
  val cursor: Long = 0,
  val clock: String = "",
  /** Set in a zone of someone else. */
  val joined: JoinedZone? = null,
  /** Files that the server does not have yet, by their SHA-256. */
  val uploads: List<String> = emptyList(),
) {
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
        val checked = if (edit.type == null) check(edit, view[edit.id]) else edit
        apply(checked, view, zoneId, account)
        checked
      }
    return copy(queue = queue + edits, clock = last) to created
  }

  private fun check(edit: Edit, current: Record?): Edit =
    when (current?.type) {
      null -> throw RecordProblem.NotFound()
      "tupa.repayment",
      "tupa.repaymentReversal" -> throw RecordProblem.Immutable()
      "tupa.purchase" -> edit.copy(expected = current.updatedAt)
      else -> edit
    }

  /** Whether the server's copy already includes this edit, or a newer one of the same fields. */
  fun confirms(edit: Edit): Boolean {
    val record = base[edit.id]
    if (record == null || record.updatedAt < edit.clock) return false
    val keys =
      (edit.patch.keys + edit.unset).map { "p:$it" } +
        if (edit.deleted == null) emptyList() else listOf("deleted")
    return keys.all { (record.clocks[it] ?: "") >= edit.clock }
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
      val changed = (edit.patch.keys + edit.unset).map { "p:$it" to edit.clock }
      val gone = if (edit.deleted == null) emptyList() else listOf("deleted" to edit.clock)
      records[edit.id] =
        record.copy(
          payload = JsonObject(record.payload + edit.patch - edit.unset.toSet()),
          clocks = record.clocks + changed + gone,
          deleted = edit.deleted ?: record.deleted,
          updatedAt = maxOf(record.updatedAt, edit.clock),
          updatedBy = account,
        )
    }

    /** A clock that never runs backwards: milliseconds, a counter and the device. */
    fun tick(previous: String, device: String): String {
      val last = previous.take(13).toLongOrNull() ?: 0
      val now = maxOf(last, System.currentTimeMillis())
      val count = if (now == last) (previous.drop(14).take(6).toLongOrNull() ?: 0) + 1 else 0
      val padded = (count % 1_000_000).toString().padStart(6, '0')
      return "${now + count / 1_000_000}-$padded-$device"
    }
  }
}
