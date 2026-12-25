package one.tupa.messages

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import one.tupa.messages.Messages.Piece

class MessagesTest {
  // The texts in src/test/resources/try.
  private val en = Messages("en", "try")
  private val zh = Messages("zh-Hans", "try")
  private val fr = Messages("fr", "try")

  @Test
  fun readsTheSharedTexts() {
    assertEquals("Save", en("common.save"))
    assertEquals("保存", zh("common.save"))
    assertEquals("Save", Messages("pt")("common.save"))
    for (language in Messages.languages) assertTrue(Messages(language)("common.save") != "common.save")
  }

  @Test
  fun fillsInValuesAndPlurals() {
    assertEquals("Today", en("test.days", "days" to 0))
    assertEquals("Tomorrow", en("test.days", "days" to 1))
    assertEquals("In 38 days", en("test.days", "days" to 38))
    assertEquals("Day 2 of 7", en("test.of", "day" to 2, "of" to 7))
    assertEquals("1 item", en("test.one", "n" to 1))
    assertEquals("1,221 items", en("test.one", "n" to 1221))
    assertEquals("test.missing", en("test.missing"))
    assertEquals("1 项", zh("test.one", "n" to 1))
    assertEquals("0 heure", fr("test.one", "n" to 0))
    assertEquals("1.5 heure", fr("test.one", "n" to 1.5))
    assertEquals("2 heures", fr("test.one", "n" to 2.0))
  }

  @Test
  fun readsTagsAndChoices() {
    assertEquals(
      listOf(Piece("2 items", "b"), Piece(" today")),
      en.pieces("test.count", mapOf("n" to 2)),
    )
    assertEquals(
      listOf(Piece("It’s "), Piece("<b>9</b>", "b"), Piece(" with rain "), Piece("", "sky")),
      en.pieces("test.sky", mapOf("time" to "<b>9</b>", "sky" to "rain")),
    )
    assertEquals(Piece(" with calm "), en.pieces("test.sky", mapOf("sky" to "?"))[2])
  }

  @Test
  fun keepsMarksWithTheirWords() {
    val words = wordsOf(listOf(Piece("At "), Piece("2:00 PM", "b"), Piece(". "), Piece("", "sky")))
    assertEquals(listOf("At", "2:00", "PM", ".", ""), words.map { it.text })
    assertEquals(listOf(true, true, false, true, false), words.map { it.space })
    val chinese = wordsOf(listOf(Piece("你好，"), Piece("9:00", "b"), Piece("到")))
    assertEquals(listOf("你", "好", "，", "9:00", "到"), chinese.map { it.text })
    assertEquals(listOf(true, false, true, true, false), chinese.map { it.breaks })
    val japanese = wordsOf(listOf(Piece("ホットだ。")))
    assertEquals(listOf("ホ", "ッ", "ト", "だ", "。"), japanese.map { it.text })
    assertEquals(listOf(false, true, true, false, true), japanese.map { it.breaks })
    assertEquals(listOf("교토", "여행"), wordsOf(listOf(Piece("교토 여행"))).map { it.text })
  }

  @Test
  fun readsTheTextsOfTheAccount() {
    assertEquals("登录", AccountTexts("zh-Hans")("Sign in"))
    val key = "%@ keeps your data on a server you own."
    assertEquals("Trip keeps your data on a server you own.", AccountTexts("en")(key, "Trip"))
    for (language in Messages.languages) {
      val text = AccountTexts(language)(key, "A\$1")
      assertTrue("A\$1" in text, text)
      assertFalse('%' in text, text)
    }
  }

  @Test
  fun picksTheClosestLanguage() {
    val found = listOf("zh-Hant-HK", "zh-TW", "zh-CN", "zh", "fr-CA", "pt-BR").map(Messages::closest)
    assertEquals(listOf("zh-Hant", "zh-Hant", "zh-Hans", "zh-Hans", "fr", null), found)
  }
}
