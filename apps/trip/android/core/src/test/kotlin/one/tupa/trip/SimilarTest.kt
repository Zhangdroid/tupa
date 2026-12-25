package one.tupa.trip

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class SimilarTest {
  private val texts = listOf("hotel in kyoto", "dinner in pontocho", "清水寺")

  @Test
  fun putsOnlyTheWordsRightThatAreNowhere() {
    assertEquals("hotel kyoto", rightWords(texts, listOf("hotel", "koyto")))
    assertEquals("ponto dinner", rightWords(texts, listOf("ponto", "dinenr")))
    for ((typed, meant) in listOf("kyto" to "kyoto", "kyooto" to "kyoto", "kyots" to "kyoto"))
      assertEquals(meant, rightWords(texts, listOf(typed)))
    assertNull(rightWords(texts, listOf("hotel", "dinner")))
    assertNull(rightWords(texts, listOf("dinenr", "elephant")))
    assertNull(rightWords(texts, listOf("清水侍清水")))
  }
}
