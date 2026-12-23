package one.tupa.sample

import java.time.LocalDate
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.records.RecordStore
import one.tupa.records.Write

data class ItemInput(
  val title: String = "",
  val day: LocalDate = LocalDate.now(),
  val notes: String = "",
) {
  constructor(item: Item) : this(item.title, item.day ?: LocalDate.now(), item.notes)
}

internal fun payload(vararg values: Pair<String, JsonElement>) = JsonObject(mapOf(*values))

fun RecordStore.saveItem(input: ItemInput, before: Item? = null) {
  val payload =
    payload(
      "title" to JsonPrimitive(input.title.trim()),
      "day" to JsonPrimitive(input.day.toString()),
      "notes" to JsonPrimitive(input.notes.trim()),
    )
  if (before == null) write(homeZone(directory), listOf(Write.Create(itemType, payload)))
  else write(before.zoneId, listOf(Write.Update(before.id, payload)))
}

fun RecordStore.removeItem(item: Item) = write(item.zoneId, listOf(Write.Remove(item.id)))

fun RecordStore.restoreItem(item: Item) = write(item.zoneId, listOf(Write.Restore(item.id)))
