package one.tupa.messages

import java.text.NumberFormat
import java.util.Locale
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import one.tupa.records.fields
import one.tupa.records.text
import one.tupa.records.tupaJson

internal fun resource(path: String): String? =
  Messages::class.java.classLoader?.getResourceAsStream(path)?.use { it.reader().readText() }

/**
 * The texts of an app in one language. The web and the iPhone read the same files, so a text is
 * written and translated once. A text can hold `{name}`, `{count, plural, =1 {…} one {…} other
 * {…}}` and `{word, select, rain {…} other {…}}`. [pieces] also reads tags, such as `<b>…</b>`.
 *
 * [app] is the folder with the app's own messages, inside the resources of the app. They add to the
 * shared ones.
 */
class Messages(language: String, app: String? = null) {
  val language = if (language in languages) language else languages.first()
  private val locale = Locale.forLanguageTag(this.language)
  private val texts = mutableMapOf<String, String>()

  init {
    for (folder in listOfNotNull("tupa/messages", app)) {
      // The files are part of the app, so a missing one is a mistake in the build.
      val file = checkNotNull(resource("$folder/${this.language}.json")) { "No texts in $folder" }
      add(tupaJson.parseToJsonElement(file), "")
    }
  }

  private fun add(tree: JsonElement, key: String) {
    if (tree is JsonObject) {
      for ((name, child) in tree) add(child, if (key.isEmpty()) name else "$key.$name")
    } else {
      texts[key] = tree.jsonPrimitive.content
    }
  }

  /** A missing text shows its key, so it is noticed. */
  operator fun invoke(key: String, vararg values: Pair<String, Any>): String {
    val text = texts[key] ?: return key
    return if ('{' in text) format(text, values.toMap(), null) else text
  }

  /** A part of a text. [tag] says what to show there, and may hold words of its own. */
  data class Piece(val text: String, val tag: String? = null)

  /** The same text with its tags. Only the text itself has tags, never the values in it. */
  fun pieces(key: String, values: Map<String, Any> = emptyMap()): List<Piece> {
    // Values are filled in first, because a tag can stand inside a choice. Until the tags are read,
    // a sign that no text uses stands in for a "<" from outside.
    val safe = values.mapValues { it.value.toString().replace('<', '\uE000') }
    fun shown(text: String) = text.replace('\uE000', '<')
    var rest = format(texts[key] ?: key, safe, null)
    val result = mutableListOf<Piece>()
    while (true) {
      val tag = Regex("<([^>]*)>").find(rest) ?: break
      val name = tag.groupValues[1]
      val close = rest.indexOf("</$name>", tag.range.last)
      if (close < 0) break
      if (tag.range.first > 0) result += Piece(shown(rest.substring(0, tag.range.first)))
      result += Piece(shown(rest.substring(tag.range.last + 1, close)), name)
      rest = rest.substring(close + name.length + 3)
    }
    if (rest.isNotEmpty()) result += Piece(shown(rest))
    return result
  }

  private fun format(text: String, values: Map<String, Any>, number: String?): String =
    buildString {
      var at = 0
      while (at < text.length) {
        val next = text[at]
        val end = if (next == '{') close(text, at) else -1
        if (next == '#' && number != null) {
          append(number)
        } else if (end >= 0) {
          val parts = text.substring(at + 1, end).split(",", limit = 3).map { it.trim() }
          val value = values[parts[0]]
          if (parts.size == 3 && parts[1] == "plural") {
            val count = value.toString().toDoubleOrNull() ?: 0.0
            // Half an hour between two clocks is not a whole number.
            val written = if (count % 1 == 0.0) count.toLong().toString() else count.toString()
            // A large number is written the way the language does, such as 1,221.
            val shown =
              if (count % 1 == 0.0) NumberFormat.getIntegerInstance(locale).format(count) else written
            append(format(choose(parts[2], written), values, shown))
          } else if (parts.size == 3 && parts[1] == "select") {
            val options = options(parts[2])
            append(format(options[value?.toString()] ?: options["other"] ?: "", values, number))
          } else {
            append(value ?: "{${parts[0]}}")
          }
          at = end
        } else {
          append(next)
        }
        at++
      }
    }

  private fun choose(options: String, count: String): String {
    val found = options(options)
    val one =
      when (language) {
        "en",
        "de",
        "es" -> count == "1"
        // In French, one and a half is still one.
        "fr" -> count.toDouble() < 2
        // Chinese, Japanese and Korean have a single form. Add the rule of a new language here.
        else -> false
      }
    return found["=$count"] ?: found[if (one) "one" else "other"] ?: found["other"] ?: ""
  }

  companion object {
    val languages = listOf("en", "zh-Hans", "zh-Hant", "ja", "ko", "fr", "de", "es")

    /** The one of our languages that fits a language of the phone, such as `zh-TW` or `fr-CA`. */
    fun closest(tag: String): String? {
      val parts = tag.split("-", "_")
      if (parts[0] != "zh") return languages.find { it == parts[0] }
      val traditional =
        "Hant" in parts || "Hans" !in parts && parts.any { it in listOf("TW", "HK", "MO") }
      return if (traditional) "zh-Hant" else "zh-Hans"
    }

    /** The brace that closes the one at [start]. */
    private fun close(text: String, start: Int): Int {
      var depth = 0
      for (at in start until text.length) {
        if (text[at] == '{') depth++
        if (text[at] == '}') depth--
        if (depth == 0) return at
      }
      return -1
    }

    private fun options(text: String): Map<String, String> {
      val found = mutableMapOf<String, String>()
      var at = 0
      while (true) {
        val start = text.indexOf('{', at)
        val end = if (start < 0) -1 else close(text, start)
        if (end < 0) return found
        found[text.substring(at, start).trim()] = text.substring(start + 1, end)
        at = end + 1
      }
    }
  }
}

/**
 * The texts around the account. The iPhone keeps them in a string catalog, whose keys are the
 * English texts, and this reads the same file. `%@` and `%lld` stand for a value.
 */
class AccountTexts(language: String) {
  private val texts: Map<String, String> =
    tupaJson
      .parseToJsonElement(checkNotNull(resource("tupa/account.json")))
      .fields!!["strings"]!!
      .fields!!
      .mapNotNull { (key, entry) ->
        entry.fields!!["localizations"]
          .fields
          ?.get(language)
          .fields
          ?.get("stringUnit")
          .fields
          ?.get("value")
          .text
          ?.let { key to it }
      }
      .toMap()

  operator fun invoke(key: String, vararg values: Any): String {
    var next = 0
    // A translation may take the values in another order, such as `%2$@`.
    return Regex("%(?:(\\d)\\$)?(?:@|lld)").replace(texts[key] ?: key) {
      val place = it.groupValues[1].toIntOrNull()?.minus(1) ?: next++
      values.getOrNull(place)?.toString() ?: ""
    }
  }
}
