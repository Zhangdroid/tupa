package one.tupa.trip

import java.io.File
import java.time.LocalDate
import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.encodeToJsonElement
import one.tupa.records.fields
import one.tupa.records.list
import one.tupa.records.text
import one.tupa.records.tupaJson
import one.tupa.trip.SentenceContext.Named
import one.tupa.understanding.Understanding
import one.tupa.world.World

/** What the web app asks a model, and what it makes of the answers. */
@Serializable
private class Asked(
  val today: String,
  val startDay: String,
  val endDay: String,
  val currency: String,
  val people: List<String>,
  val question: JsonElement,
  val cases: List<JsonArray>,
)

private val asked =
  tupaJson.decodeFromString<Asked>(File("../../shared/Tests/understand.json").readText())

private fun day(text: String) = LocalDate.parse(text)

private val context =
  SentenceContext(
    day(asked.today),
    day(asked.startDay),
    day(asked.endDay),
    asked.currency,
    asked.people.map { Named(it, it) },
    monthFirst = true,
  )

class UnderstandTest {
  @Test
  fun asksWhatTheWebAppAsks() {
    assertEquals(asked.question, tupaJson.encodeToJsonElement(question("Museum", context)))
  }

  /** The answers name a day by its date, so that they stay readable. */
  @Test
  fun makesTheSameOfTheAnswers() {
    val days = asked.question.fields!!["schema"].fields!!["properties"].fields!!["day"].fields!!["enum"]
    val wrong =
      asked.cases.mapNotNull { (line, answer, wanted) ->
        val date = answer.fields!!["day"].text
        val label = days.list!!.map { it.text!! }.find { date != null && it.endsWith(date) } ?: date
        val full = JsonObject(answer.fields!! + ("day" to JsonPrimitive(label)))
        val read = readSentence(line.text!!, context)
        val found = combine(line.text!!, context, full, read)?.let(::fields)
        "${line.text}\n  wanted $wanted\n  found  $found".takeIf { found != wanted }
      }
    assertTrue(asked.cases.size > 15)
    assertEquals("", wrong.joinToString("\n"))
  }

  @Test
  fun aTripWithoutDaysAndOneThatIsLong() {
    val open = SentenceContext(day("2027-04-04"), null, null, "USD", emptyList(), true)
    assertTrue("2027-04-06" in question("x", open).instructions)
    val long = open.copy(startDay = day("2027-04-06"), endDay = day("2028-04-10"))
    assertTrue(question("x", long).instructions.length < 12_000)
  }
}

/** What comes back from a model while someone is adding something. */
class AskedDraftTest {
  private val empty =
    AddDraft(
      context,
      Layers(StopValues("USD")),
      Layers(ExpenseValues("", "USD", context.today, "Lin", setOf("Lin"))),
    )
  private val line = "Dinner somewhere nice the evening we arrive"
  private val better =
    Draft.Plan(StopDraft("Dinner", StopKind.Meal, day = day("2027-04-06"), place = "somewhere nice"))

  @Test
  fun fillsWhileTheWordsStand() {
    val draft = empty.write(line)
    val next = draft.accept(better, draft.words!!)
    assertEquals(day("2027-04-06"), next.stop[StopValues.Day])
    assertEquals("Dinner" to line, next.name to next.text)
    // Another word makes it another line.
    assertNull(next.write("$line now").stop[StopValues.Place].takeIf { it == "somewhere nice" })
  }

  @Test
  fun fillsAfterTheWordsAreGone() {
    val draft = empty.write(line)
    val words = draft.words!!
    val settled = draft.settle()
    // It is the same question, so nobody asks again.
    assertEquals(words, settled.words)
    val next = settled.accept(better, words)
    assertEquals("Dinner", next.text)
    assertEquals(day("2027-04-06"), next.stop[StopValues.Day])
    assertEquals(words, next.words)
  }

  @Test
  fun handsWin() {
    val draft = empty.write(line)
    val words = draft.words!!
    val mine = draft.withStop(draft.stop.with(StopValues.Day, day("2027-04-09"))).naming("Our dinner")
    val next = mine.accept(better, words)
    assertEquals(day("2027-04-09"), next.stop[StopValues.Day])
    assertEquals("somewhere nice", next.stop[StopValues.Place])
    assertEquals("Our dinner", next.text)
  }

  @Test
  fun newerWordsAndToDosDropTheAnswer() {
    val words = empty.write(line).words!!
    val other = empty.write("Museum on Friday")
    assertNull(other.accept(better, words).stop[StopValues.Place].takeIf { it == "somewhere nice" })
    val task = empty.write(line).choose(AddKind.Task)
    assertNull(task.words)
    assertEquals(line, task.accept(better, words).name)
    assertNull(empty.write("Museum").words)
  }

  @Test
  fun asksTheModelOfTheServer() = runBlocking {
    val understanding =
      Understanding(
        World.Request { _, method, _ ->
          val answer =
            if (method == "GET") """{"reader":{"by":"server","model":"m"}}"""
            else """{"value":{"kind":"meal","time":"19:30","title":"Dinner"},"by":"server"}"""
          answer.toByteArray()
        }
      )
    val draft = empty.write("Dinner at half past seven")
    assertNull(draft.ask(draft.words!!, understanding))
    understanding.update()
    val found = draft.ask(draft.words!!, understanding)!!
    assertEquals(LocalTime.of(19, 30), draft.accept(found, draft.words!!).stop[StopValues.Time])
  }
}
