package one.tupa.testing

import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.compose.ui.text.TextLayoutResult
import org.junit.Assert.assertEquals
import org.junit.rules.Verifier

/** Looks at every page a test opens, and fails at its end with all that it found. */
class WordsFit(private val rule: ComposeTestRule) : Verifier() {
  private val broken = mutableSetOf<String>()

  fun look(page: String, written: String = "") {
    broken += rule.brokenWords(written).map { "$page: $it" }
  }

  override fun verify() = assertEquals("Words that do not fit", "", broken.joinToString("\n"))
}

private val roles = setOf(Role.Button, Role.Tab, Role.RadioButton, Role.Checkbox)

/**
 * Words that a person would see broken on the page or a sheet, as screen-rules.mjs finds them on the web:
 * a short button on two lines, a word that comes apart, and words that are cut off.
 * [written] holds what people wrote themselves, such as the title of a plan, which may take two lines.
 * With the very large text sizes words need a second line, so there it only looks for what is cut off.
 */
fun ComposeTestRule.brokenWords(written: String = ""): List<String> =
  onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult), useUnmergedTree = true)
    .fetchSemanticsNodes(atLeastOneRootRequired = false)
    .filterNot { hasSetTextAction().matches(it) }
    .mapNotNull { node -> node.layout()?.let { node to it } }
    .let { all ->
      // The bar repeats the name of a page, and may end it early while the page says it in full.
      val whole = all.filterNot { (_, layout) -> isCut(layout) }.map { (_, layout) -> layout.layoutInput.text.text }.toSet()
      all.flatMap { (node, layout) -> problems(node, layout, written, whole) }
    }
    .distinct()

private fun SemanticsNode.layout(): TextLayoutResult? {
  val results = mutableListOf<TextLayoutResult>()
  config[SemanticsActions.GetTextLayoutResult].action?.invoke(results)
  return results.firstOrNull()?.takeIf { it.layoutInput.text.text.isNotBlank() }
}

/** `hasVisualOverflow` is also true for words that miss a part of a pixel. */
private fun isCut(layout: TextLayoutResult) =
  (0..<layout.lineCount).any(layout::isLineEllipsized) ||
    layout.getLineEnd(layout.lineCount - 1) < layout.layoutInput.text.text.trimEnd().length

private fun problems(node: SemanticsNode, layout: TextLayoutResult, written: String, whole: Set<String>): List<String> {
  val text = layout.layoutInput.text.text
  val isLarge = layout.layoutInput.density.fontScale > 1.3f
  val lines = List(layout.lineCount) { layout.getLineStart(it) to layout.getLineEnd(it) }
  val parents = generateSequence(node) { it.parent }.toList()
  val button = parents.firstOrNull { it.config.getOrNull(SemanticsProperties.Role) in roles }
  return buildList {
    // “TU 219 · Seat 21A” is a row of facts.
    val isShort = lengthOf(text) < 20 && '\n' !in text && " · " !in text
    if (!isLarge && button != null && isShort && text !in written && lines.size > 1) add("A short button on ${lines.size} lines: “$text”")
    val apart =
      lines.dropLast(1).any { (_, end) ->
        end in 1..<text.length && isPartOfWord(text[end - 1]) && isPartOfWord(text[end])
      }
    if (!isLarge && apart) add("A word comes apart: “$text”")
    // A long text opens in full with a tap, and a map has room for few words.
    if (isCut(layout) && text !in whole && text.length <= 80) add("Cut off: “$text”")
  }
}

/** Signs of Chinese, Japanese and Korean are twice as wide. */
private val WIDE = '\u1100'..'\uD7FF'
private fun lengthOf(text: String) = text.length + text.count { it in WIDE }

/** Chinese and Japanese may break between any two characters. */
private fun isPartOfWord(sign: Char) =
  sign.isLetter() && Character.UnicodeScript.of(sign.code) in
    setOf(Character.UnicodeScript.LATIN, Character.UnicodeScript.HANGUL)
