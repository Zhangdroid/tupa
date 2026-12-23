package one.tupa.messages

/**
 * The smallest part of a sentence that stays together on a line. A screen that shows something
 * living inside a sentence lays out these, because one text cannot hold a moving view.
 */
data class Word(
  val text: String,
  /** The tag that it stands in, or that shows something in its place when [text] is empty. */
  val tag: String?,
  /** A space follows, unless the line ends here. */
  val space: Boolean = false,
  /** A line may end after it. */
  val breaks: Boolean = false,
)

fun wordsOf(pieces: List<Messages.Piece>): List<Word> {
  val words = mutableListOf<Word>()
  fun mark(space: Boolean) {
    val last = words.lastOrNull() ?: return
    words[words.lastIndex] = last.copy(space = last.space || space, breaks = true)
  }
  for ((text, tag) in pieces) {
    if (text.isEmpty()) {
      words += Word("", tag)
      continue
    }
    val run = StringBuilder()
    fun end() {
      if (run.isNotEmpty()) words += Word(run.toString(), tag)
      run.clear()
    }
    for (sign in text) {
      if (sign == ' ' || sign == '\n') {
        end()
        mark(space = true)
      } else if (isWideMark(sign)) {
        end()
        words += Word(sign.toString(), tag, breaks = sign !in "（《「『【")
      } else if (sign in '\u3400'..'\u9FFF' || sign in '\u3041'..'\u30FF') {
        end()
        // Chinese and Japanese have no spaces. A line can end anywhere but before a mark.
        if (words.lastOrNull()?.space == false) mark(space = false)
        words += Word(sign.toString(), tag)
      } else {
        run.append(sign)
      }
    }
    end()
  }
  return words
}

/**
 * A mark that is as wide as a Chinese character, such as `，`. A line does not begin with it, and not
 * with a small kana either.
 */
private fun isWideMark(sign: Char) =
  sign in "ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶー・" ||
    sign in '\u3001'..'\u303F' ||
    sign in '\uFF01'..'\uFF20'
