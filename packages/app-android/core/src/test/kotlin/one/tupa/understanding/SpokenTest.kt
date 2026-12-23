package one.tupa.understanding

import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertEquals

class SpokenTest {
  private val ready = listOf("en-GB", "en-US", "cmn-Hant-TW", "cmn-Hans-CN", "it-IT", "ja-JP")
  private fun locales(vararg tags: String) = tags.map(Locale::forLanguageTag)

  @Test
  fun theLanguagesOfThePersonComeFirst() {
    assertEquals(
      listOf("cmn-Hans-CN", "en-US", "ja-JP"),
      spokenTags(ready, locales("zh-Hans-CN", "en-US"), last = null),
    )
    // Without the same country any other does.
    assertEquals("en-GB", spokenTags(ready, locales("en-AU"), last = null).first())
  }

  @Test
  fun whatSomeoneSpokeLastIsTheBestGuess() {
    val tags = spokenTags(ready, locales("en-US", "zh-Hans-CN"), last = "cmn-Hans-CN")
    assertEquals(listOf("cmn-Hans-CN", "en-US", "ja-JP"), tags)
    // The device may have lost it since.
    assertEquals("en-US", spokenTags(ready, locales("en-US"), last = "ko-KR").first())
  }

  @Test
  fun nothingWithoutALanguageOfTheirs() {
    assertEquals(emptyList(), spokenTags(ready, locales("de-DE"), last = "en-US"))
  }
}
