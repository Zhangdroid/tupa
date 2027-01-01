package one.tupa.understanding

import java.util.Locale

/** The languages of Tupa. Someone rarely speaks another one here. */
private val ours = listOf("zh", "en", "ja", "ko", "fr", "de", "es")

/** Recognizers call Mandarin `cmn`. */
private fun Locale.spoken() = if (language == "cmn") "zh" else language

/**
 * The languages to listen for, one tag for each and the likeliest first. [ready] is what the device
 * can recognize by itself, and [usual] what this person reads. What they spoke [last] is the best
 * guess for the next time. Empty when the device knows none of theirs.
 */
fun spokenTags(ready: List<String>, usual: List<Locale>, last: String?): List<String> {
  val known = ready.map { it to Locale.forLanguageTag(it) }.filter { it.second.spoken() in ours }
  fun tag(wanted: Locale): String? {
    val same = known.filter { it.second.spoken() == wanted.spoken() }
    return (same.find { it.second.country == wanted.country } ?: same.firstOrNull())?.first
  }
  val own = usual.mapNotNull(::tag)
  if (own.isEmpty()) return emptyList()
  return (listOfNotNull(last?.takeIf { it in ready }) + own + known.map { it.first }).distinctBy {
    Locale.forLanguageTag(it).spoken()
  }
}
