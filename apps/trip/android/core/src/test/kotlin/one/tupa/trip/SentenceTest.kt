package one.tupa.trip

import java.io.File
import java.time.LocalDate
import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive
import one.tupa.records.tupaJson
import one.tupa.trip.SentenceContext.Named

/** What the web app and the iPhone understand too. */
@Serializable
private class Given(
  val today: String,
  val startDay: String,
  val endDay: String,
  val currency: String,
  val people: List<String>,
  val cases: List<JsonArray>,
  val several: List<List<String>>,
  val trips: List<JsonArray>,
  val refunds: List<JsonArray>,
)

private fun day(text: String) = LocalDate.parse(text)

class SentenceTest {
  @Test
  fun readsWhatTheOthersRead() {
    val given =
      tupaJson.decodeFromString<Given>(File("../../shared/Tests/sentences.json").readText())
    val context =
      SentenceContext(
        day(given.today),
        day(given.startDay),
        day(given.endDay),
        given.currency,
        given.people.map { Named(it, it) },
        monthFirst = true,
      )
    val wrong =
      given.cases.mapNotNull { (text, wanted) ->
        val found = readSentence(text.jsonPrimitive.content, context)?.let(::fields)
        "$text\n  wanted $wanted\n  found  $found".takeIf { found != wanted }
      }
    assertTrue(given.cases.size > 50)
    assertEquals("", wrong.joinToString("\n"))
    for ((text, first, rest) in given.several) assertEquals(first to rest, firstOf(text, context))
    for ((text, wanted) in given.trips) {
      val found =
        readTrip(text.jsonPrimitive.content, context)?.let {
          JsonObject(
            mapOf(
              "place" to JsonPrimitive(it.place),
              "startDay" to JsonPrimitive(it.startDay.toString()),
              "endDay" to JsonPrimitive(it.endDay.toString()),
              "isNamed" to JsonPrimitive(it.isNamed),
            )
          )
        } ?: JsonNull
      assertEquals(wanted, found, text.toString())
    }
    for ((text, wanted) in given.refunds) assertEquals(wanted, JsonPrimitive(isRefund(text.jsonPrimitive.content)))
  }

  @Test
  fun needsNoCurrencyOnceThisIsAnExpense() {
    fun minor(text: String, spends: Boolean = true): Long? {
      val context =
        SentenceContext(day("2027-04-06"), currency = "USD", people = emptyList(), monthFirst = true, spends = spends)
      return when (val draft = readSentence(text, context)) {
        is Draft.Cost -> draft.expense.price.minor
        is Draft.Plan -> draft.stop.price?.minor
        is Draft.Idea -> draft.stop.price?.minor
        else -> null
      }
    }
    assertEquals(450, minor("coffee 4.50"))
    assertEquals(450, minor("4.50 coffee"))
    assertEquals(3200, minor("打车 32"))
    assertEquals(450, minor("coffee 4.50 yesterday"))
    assertEquals(3200, minor("taxi 32 with Theo"))
    assertEquals(3200, minor("taxi 32 yesterday"))
    for (text in listOf("dinner for 3", "museum 3/5")) assertNull(minor(text))
    assertNull(minor("coffee 4.50", spends = false))
  }

  @Test
  fun nothingInAnEmptyLine() {
    val context =
      SentenceContext(day("2027-04-06"), currency = "JPY", people = emptyList(), monthFirst = false)
    assertNull(readSentence("  ", context))
    assertEquals(day("2027-05-04"), assertIs<Draft.Plan>(readSentence("4/5 Museum", context)).stop.day)
  }
}

/** The draft with the names of the web app. */
internal fun fields(draft: Draft): JsonElement {
  fun plan(form: String, stop: StopDraft) =
    mapOf(
      "form" to text(form),
      "title" to text(stop.title),
      "kind" to text(stop.kind.id),
      "day" to text(stop.day),
      "time" to text(stop.time),
      "endTime" to text(stop.endTime),
      "nights" to stop.nights?.let(::JsonPrimitive),
      "place" to text(stop.place),
      "number" to text(stop.number),
      "code" to text(stop.code),
      "price" to stop.price?.let { json(it) },
      "people" to stop.people?.let { json(it) },
      "status" to text(stop.status?.id),
    )
  val found =
    when (draft) {
      is Draft.Plan -> plan("stop", draft.stop)
      is Draft.Idea -> plan("idea", draft.stop)
      is Draft.Task -> mapOf("form" to text("task"), "title" to text(draft.title))
      is Draft.Cost ->
        mapOf(
          "form" to text("expense"),
          "title" to text(draft.expense.title),
          "price" to json(draft.expense.price),
          "day" to text(draft.expense.day),
          "payer" to text(draft.expense.payer),
          "sharedBy" to draft.expense.sharedBy?.let { json(it) },
        )
    }
  return JsonObject(
    found.mapNotNull { (key, value) -> value?.takeIf { it != JsonNull }?.let { key to it } }.toMap()
  )
}

private fun text(value: Any?): JsonElement? = value?.let { JsonPrimitive(it.toString()) }

/** The same cases as `Tests/FillTests.swift`. */
class FillTest {
  private val context =
    SentenceContext(
      day("2027-04-06"),
      day("2027-04-05"),
      day("2027-04-11"),
      "JPY",
      listOf(Named("me", "Lin"), Named("mia", "Mia")),
      monthFirst = true,
    )

  private fun read(text: String, before: AddKind? = null) =
    Filled.of(readSentence(text, context), before)

  private val empty = Layers(StopValues("JPY"))

  @Test
  fun fillsBothForms() {
    val filled = read("Mia paid 2400 yen for the taxi")
    assertEquals(AddKind.Expense, filled.kind)
    val plan = empty.reading(filled.stop)
    assertEquals("2400", plan[StopValues.Cost])
    assertTrue(plan.isRead(StopValues.Cost) && !plan.isRead(StopValues.Day))
    assertEquals("mia", Layers(ExpenseValues("", "JPY", context.today, "me", setOf("me")))
      .reading(filled.expense)[ExpenseValues.Payer])
  }

  @Test
  fun keepsTheKindOnceItIsKnown() {
    assertNull(read("Kinkaku-ji", AddKind.Plan(StopKind.Stay)).kind)
    assertNull(read("Dinner", AddKind.Expense).kind)
    assertEquals(
      AddKind.Plan(StopKind.Meal),
      read("Dinner", AddKind.Plan(StopKind.Activity)).kind,
    )
    assertEquals(AddKind.Expense, read("Taxi 2400 yen", AddKind.Plan(StopKind.Activity)).kind)
  }

  @Test
  fun handsWinUntilSomeoneSpeaks() {
    var plan = empty.reading(read("Dinner tomorrow at 7").stop)
    plan = plan.with(StopValues.Time, LocalTime.of(20, 0))
    assertEquals(LocalTime.of(20, 0), plan[StopValues.Time])
    assertEquals(day("2027-04-07"), plan[StopValues.Day])
    plan = plan.settle().reading(read("Dinner").stop)
    assertEquals(day("2027-04-07"), plan[StopValues.Day])
    plan = plan.reading(read("Dinner at 9 PM").stop)
    assertTrue(!plan.isRead(StopValues.Time))
    assertEquals(LocalTime.of(21, 0), plan.giveWay()[StopValues.Time])
  }

  @Test
  fun forgetsTheSentenceBefore() {
    val plan =
      empty.reading(read("Dinner tomorrow at 7").stop).settle().reading(read("Dinner").stop)
    val values = plan.with(StopValues.Nights, 2).forget().values
    assertEquals(listOf(null, null, 2), listOf(values.day, values.time, values.nights))
  }

  @Test
  fun leavesTheDayOfAMaybeOpen() {
    val plan = Layers(StopValues("JPY", day = day("2027-04-08")))
    assertNull(plan.reading(read("Maybe visit Nara").stop)[StopValues.Day])
  }

  @Test
  fun writingBackTheSameIsNoChoice() {
    val plan = empty.reading(read("Dinner tomorrow").stop)
    assertTrue(plan.with(StopValues.Day, day("2027-04-07")).isRead(StopValues.Day))
  }
}
