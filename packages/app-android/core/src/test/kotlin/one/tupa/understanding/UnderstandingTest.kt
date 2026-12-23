package one.tupa.understanding

import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.records.tupaJson
import one.tupa.world.World

class UnderstandingTest {
  private var reader = "null"
  private val sent = mutableListOf<Pair<String, String?>>()
  private val understanding =
    Understanding(
      World.Request { path, method, body ->
        assertEquals("assistant/understanding", path)
        sent += method to body?.decodeToString()
        if (reader.isEmpty()) throw IOException("offline")
        val answer = if (method == "GET") """{"reader":$reader}""" else """{"value":{"day":2},"by":"server"}"""
        answer.toByteArray()
      }
    )
  private val question =
    Question(
      "Dinner on day two",
      "Say which day.",
      JsonObject(mapOf("type" to JsonPrimitive("object"))),
      listOf(Question.Example("Dinner", JsonObject(mapOf("day" to JsonNull)))),
    )

  @Test
  fun asksWhoeverTheServerNames() = runBlocking {
    assertNull(understanding.read(question))
    understanding.update()
    assertNull(understanding.reader.value)
    assertNull(understanding.read(question))
    // Without a reader the words go nowhere.
    assertEquals(listOf("GET"), sent.map { it.first })
    reader = """{"by":"server","model":"m","host":"cloudflare.com"}"""
    understanding.update()
    assertEquals(Understanding.Reader("server", "cloudflare.com"), understanding.reader.value)
    assertEquals(JsonObject(mapOf("day" to JsonPrimitive(2))), understanding.read(question))
    // A field that is empty has to stay in an example.
    assertEquals(question, tupaJson.decodeFromString<Question>(sent.last().second!!))
  }

  @Test
  fun offlineTheLastAnswerStays() = runBlocking {
    reader = """{"by":"person","model":"m"}"""
    understanding.update()
    reader = ""
    understanding.update()
    assertEquals(Understanding.Reader("person"), understanding.reader.value)
    assertNull(understanding.read(question))
  }

  @Test
  fun nobodyReadsSamples() = runBlocking {
    val samples = Understanding()
    samples.update()
    assertNull(samples.read(question))
  }
}
