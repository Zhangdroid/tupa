package one.tupa.sample

import java.time.LocalDate
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.records.RecordStore
import one.tupa.records.Write
import one.tupa.records.tupaJson

/** Marks an example, so that it can be told from what the person made. */
internal const val sampleMark = "sample"

@Serializable
private class Example(
  val title: String,
  /** Counts from today. */
  val day: Long,
  val notes: String = "",
)

/** Adds examples around today. */
fun RecordStore.addSamples(language: String) {
  val file = if (language == "zh-Hans") "samples.zh-Hans.json" else "samples.en.json"
  val examples: List<Example> = tupaJson.decodeFromString(contents(file))
  val today = LocalDate.now()
  write(
    homeZone(directory),
    examples.map {
      Write.Create(
        itemType,
        payload(
          "title" to JsonPrimitive(it.title),
          "day" to JsonPrimitive(today.plusDays(it.day).toString()),
          "notes" to JsonPrimitive(it.notes),
          sampleMark to JsonPrimitive(true),
        ),
      )
    },
  )
}
