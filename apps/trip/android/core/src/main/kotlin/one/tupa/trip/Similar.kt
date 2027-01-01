package one.tupa.trip

/** Scripts with letters. In the others a slip gives another word. The same as `packages/typescript/schemas/src/similar.ts`. */
private val letters = Regex("""[\p{IsLatin}\p{IsCyrillic}\p{IsGreek}]{4,40}""")
private val word = Regex("""\p{L}+""")

/** Whether one letter too many, missing or wrong, or two that changed places, make the second word of the first. */
internal fun isSlip(typed: String, meant: String): Boolean {
  if (typed == meant || kotlin.math.abs(typed.length - meant.length) > 1) return false
  val from = typed.commonPrefixWith(meant).length
  fun same(i: Int, j: Int) = typed.drop(i) == meant.drop(j)
  return same(from + 1, from + 1) ||
    same(from + 1, from) ||
    same(from, from + 1) ||
    (from + 1 < typed.length &&
      from + 1 < meant.length &&
      typed[from] == meant[from + 1] &&
      typed[from + 1] == meant[from] &&
      same(from + 2, from + 2))
}

/**
 * What the words were meant to be, where these texts are everything there is. A word that is in one of
 * them stays. Nothing when no word changes, or when one of them is nowhere and like nothing.
 */
internal fun rightWords(texts: List<String>, words: List<String>): String? {
  val right =
    words.map { typed ->
      when {
        texts.any { typed in it } -> typed
        !letters.matches(typed) -> return null
        else ->
          texts
            .flatMap { text -> word.findAll(text).map { it.value }.filter { isSlip(typed, it) }.toSet() }
            .groupingBy { it }
            .eachCount()
            .entries
            .minWithOrNull(compareBy({ -it.value }, { it.key }))
            ?.key ?: return null
      }
    }
  return right.joinToString(" ").takeIf { right != words }
}
