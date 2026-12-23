package one.tupa.sample

import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import one.tupa.messages.Messages.Piece
import one.tupa.records.RecordStore
import one.tupa.records.fields
import one.tupa.records.text

/** The same cases as `src/core/core.test.ts`, so every app treats an item the same way. */
class CoreTest {
  private val store = RecordStore()
  private val items
    get() = Item.all(store.content.value.records)

  private fun add(title: String, day: String) = store.saveItem(ItemInput(title, LocalDate.parse(day)))

  @Test
  fun addsEditsDeletesAndBringsBack() {
    add(" Walk ", "2026-12-21")
    add("Read", "2026-12-22")
    assertEquals(
      listOf("2026-12-22", "2026-12-21").map(LocalDate::parse),
      Item.byDay(items).map { it.first },
    )

    val walk = items[1]
    assertEquals("Walk", walk.title)
    store.saveItem(ItemInput(walk).copy(title = "Long walk"), walk)
    store.removeItem(walk)
    assertEquals(listOf("Read"), items.map { it.title })
    store.restoreItem(walk)
    assertEquals(listOf("Read", "Long walk"), items.map { it.title })
    assertEquals(1, store.content.value.records.map { it.zoneId }.toSet().size)
  }

  @Test
  fun opensWithSamples() {
    for (language in listOf("en", "zh-Hans")) {
      val store = RecordStore()
      store.addSamples(language)
      val items = Item.all(store.content.value.records)
      assertEquals(List(4) { true }, items.map { it.isSample })
      assertEquals(2, Item.byDay(items).first().second.size)
      assertEquals(LocalDate.now(), items.first().day)
    }
  }

  @Test
  fun readsTextsAndTypes() {
    val pieces = messages("en").pieces("home.count", mapOf("count" to 2))
    assertEquals(listOf(Piece("2 items", "b"), Piece(" today.")), pieces)
    val types = recordTypes()
    assertTrue(directory in types)
    assertEquals("title", types[itemType].fields!!["title"].text)
  }
}
