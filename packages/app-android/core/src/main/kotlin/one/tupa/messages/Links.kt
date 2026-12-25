package one.tupa.messages

import java.net.URI

/** A part of a text, and the web address behind it. */
data class LinkedText(val text: String, val address: String? = null)

private val address = Regex("""https?://[^\s<>"“”「」《》，。；！？、（）]+""")

/**
 * What someone wrote, with every web address in it apart, without the full stop or the bracket after
 * it. A long one shows where it leads. The same as `Linked` in `packages/app-web/src/parts`.
 */
fun linked(text: String): List<LinkedText> = buildList {
  var from = 0
  for (match in address.findAll(text)) {
    val found = match.value.trimEnd('.', ',', ';', ':', '!', '?', ')', ']', '\'', '’')
    val uri = runCatching { URI(found) }.getOrNull()
    val host = uri?.host ?: continue
    if (match.range.first > from) add(LinkedText(text.substring(from, match.range.first)))
    val isShort = uri.rawPath.orEmpty() in listOf("", "/") && uri.rawQuery == null && uri.rawFragment == null
    add(LinkedText(host.removePrefix("www.") + if (isShort) "" else "/…", found))
    from = match.range.first + found.length
  }
  if (from < text.length) add(LinkedText(text.substring(from)))
}
