package one.tupa.sample

import java.time.LocalDate
import kotlinx.serialization.json.JsonObject
import one.tupa.messages.Messages
import one.tupa.records.Record
import one.tupa.records.flag
import one.tupa.records.text
import one.tupa.records.tupaJson
import one.tupa.time.dayOf

/** The first record of the zone that holds everything of this app. */
const val directory = "app.sample.list"
internal const val itemType = "app.sample.item"

internal fun contents(file: String): String =
  checkNotNull(Item::class.java.classLoader?.getResourceAsStream("sample/$file")) { file }
    .use { it.reader().readText() }

/** Which fields mean something to search and to an assistant. The web app reads the same file. */
fun recordTypes(): JsonObject = tupaJson.decodeFromString(contents("types.json"))

fun messages(language: String) = Messages(language, "sample/messages")

data class Item(
  val id: String,
  internal val zoneId: String,
  val title: String,
  /** Null when a newer version wrote it differently. */
  val day: LocalDate?,
  val notes: String,
  internal val isSample: Boolean,
) {
  companion object {
    private fun of(record: Record): Item? {
      if (record.type != itemType) return null
      val fields = record.payload
      return Item(
        record.id,
        record.zoneId,
        fields["title"].text.orEmpty(),
        dayOf(fields["day"].text),
        fields["notes"].text.orEmpty(),
        fields[sampleMark].flag == true,
      )
    }

    /** The newest day first. */
    fun all(records: List<Record>): List<Item> =
      // Ids begin with the time they were made.
      records
        .mapNotNull(::of)
        .sortedWith(compareByDescending<Item> { it.day ?: LocalDate.MIN }.thenByDescending { it.id })

    fun byDay(items: List<Item>): List<Pair<LocalDate?, List<Item>>> =
      items.groupBy { it.day }.toList()
  }
}
