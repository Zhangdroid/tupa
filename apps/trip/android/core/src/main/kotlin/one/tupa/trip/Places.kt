package one.tupa.trip

import kotlinx.serialization.Serializable
import one.tupa.records.tupaJson

// The files are part of the app, so a failure is a mistake in the build.
internal inline fun <reified T> resource(name: String): T =
  tupaJson.decodeFromString(
    checkNotNull(Trip::class.java.classLoader?.getResourceAsStream("trip/$name.json")) { name }
      .use { it.reader().readText() }
  )

/** What a destination says about local time, money and the picture. */
data class PlaceGuess(val timeZone: String, val currency: String, val scene: SceneChoice) {
  @Serializable
  private class Entry(
    val timeZone: String,
    val currency: String,
    val scene: SceneChoice,
    val chinese: List<String>,
    val latin: String,
  ) {
    fun has(phrase: String) = " $phrase " in " $latin "
  }

  companion object {
    private val table by lazy { resource<List<Entry>>("places") }

    /** Words that are in several place names. */
    private val vague =
      setOf("united", "south", "york", "cape", "town", "states", "lake", "city", "kingdom")

    /** Works without a connection. */
    fun of(text: String): PlaceGuess? {
      val value = text.trim().lowercase()
      if (value.length < 2) return null
      // Compare whole phrases between commas, then single words of four letters or more.
      val parts = value.split(',', '，', '、', '·').map { it.trim() }.filter { it.length > 3 }
      val words = value.split(Regex("""\P{L}+""")).filter { it.length > 3 && it !in vague }
      val entry =
        table.find { it.chinese.any(value::contains) || parts.any(it::has) }
          ?: table.find { words.any(it::has) }
      return entry?.let { PlaceGuess(it.timeZone, it.currency, it.scene) }
    }
  }
}
