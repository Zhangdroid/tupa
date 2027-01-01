package one.tupa.understanding

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import one.tupa.records.tupaJson
import one.tupa.world.World

/**
 * What an app wants to know about a few words that a person wrote or said. The app describes the
 * answer, and any model can give it. The shape is that of `packages/typescript/schemas/src/understanding.ts`.
 */
@Serializable
data class Question(
  val text: String,
  val instructions: String,
  /** A JSON schema of an object. `required` names every property, in the order of the answer. */
  val schema: JsonObject,
  val examples: List<Example> = emptyList(),
) {
  @Serializable data class Example(val text: String, val value: JsonObject)
}

/**
 * Reads a line into a form with the model that the person chose in the settings, or else the one
 * that the server brings along. Without a [request] nobody reads, as for samples.
 */
class Understanding(private val request: World.Request? = null) {
  /** [host] receives the words. Without one they stay on the server. */
  @Serializable data class Reader(val by: String, val host: String? = null)

  @Serializable private class State(val reader: Reader? = null)

  @Serializable private class Answer(val value: JsonObject)

  private val known = MutableStateFlow<Reader?>(null)

  /** Who would read a line now. Null when nobody can. */
  val reader: StateFlow<Reader?> = known.asStateFlow()

  /** Asks the server what it has. Offline, the last answer stays. */
  suspend fun update() {
    ask<State>("GET", null)?.let { known.value = it.reader }
  }

  /** It takes a few seconds. Null when no model could read it. */
  suspend fun read(question: Question): JsonObject? {
    if (reader.value == null) return null
    return ask<Answer>("POST", tupaJson.encodeToString(question).toByteArray())?.value
  }

  private suspend inline fun <reified T> ask(method: String, body: ByteArray?): T? {
    if (request == null) return null
    return try {
      val answer = request.send("assistant/understanding", method, body)
      tupaJson.decodeFromString<T>(answer.decodeToString())
    } catch (stop: CancellationException) {
      throw stop
    } catch (_: Exception) {
      // What the app understood by itself stays.
      null
    }
  }
}
