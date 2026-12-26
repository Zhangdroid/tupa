package one.tupa.trip

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.records.Record
import one.tupa.records.RecordStore
import one.tupa.records.Write
import one.tupa.records.text

/** A ticket or a booking that belongs to a plan. The same as `src/core/papers.ts`. */
data class Paper(
  val id: String,
  val plan: String,
  val title: String,
  val mime: String,
  val assetId: String,
) {
  companion object {
    /** What a person would show at a gate or a desk. A browser and every phone can open these. */
    val types = listOf("application/pdf", "image/jpeg", "image/png", "image/webp")

    /** The largest file that one request carries. */
    const val BYTES = 32 * 1024 * 1024

    internal fun of(record: Record): Paper? {
      if (record.type != "tupa.file") return null
      return Paper(
        record.id,
        record.payload["planId"].text ?: return null,
        record.payload["title"].text.orEmpty(),
        record.payload["mime"].text.orEmpty(),
        record.payload["assetId"].text ?: return null,
      )
    }
  }
}

fun TripPlan.papersOf(plan: String): List<Paper> = papers.filter { it.plan == plan }

/** A file that someone chose, before it is kept. */
class PickedPaper(val name: String, val mime: String, val file: ByteArray)

/** Keeps tickets with a plan. Each is an ordinary file, so the main app shows them too. */
fun RecordStore.addPapers(trip: Trip, plan: String, files: List<PickedPaper>) {
  val writes =
    files.map {
      // "Boarding pass.pdf" is a boarding pass. The picture beside it says what kind of file it is.
      val title = it.name.replace(Regex("""\.\w{1,5}$"""), "").trim().ifEmpty { it.name }
      Write.Create(
        "tupa.file",
        JsonObject(
          mapOf(
            "title" to JsonPrimitive(title),
            "mime" to JsonPrimitive(it.mime),
            "planId" to JsonPrimitive(plan),
          )
        ),
        file = it.file,
      )
    }
  write(trip.zoneId, writes)
}

/** Takes out a plan, an idea or an expense. Its papers go and come back with it. */
fun RecordStore.removeWithPapers(plan: TripPlan, id: String): Undo {
  val ids = listOf(id) + plan.papersOf(id).map { it.id }
  write(plan.trip.zoneId, ids.map { Write.Remove(it) })
  return { write(plan.trip.zoneId, ids.map { Write.Restore(it) }) }
}

/** A plan that becomes an idea, or the other way round, is another record. Its papers go along. */
internal fun RecordStore.handOver(trip: Trip, from: String, to: String) {
  val papers =
    content.value.records.filter { it.zoneId == trip.zoneId }.mapNotNull(Paper::of).filter { it.plan == from }
  if (papers.isEmpty()) return
  write(
    trip.zoneId,
    papers.map { Write.Update(it.id, JsonObject(mapOf("planId" to JsonPrimitive(to)))) },
  )
}
