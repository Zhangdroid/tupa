package one.tupa.time

import java.math.BigDecimal
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import one.tupa.messages.Messages

/** How the region of a language writes dates and money. Android and Java know it in two places. */
interface Patterns {
  /** The pattern for a skeleton such as `MMMd` or `Hm`. */
  fun best(skeleton: String, locale: Locale): String

  /** Two days as one, such as "Apr 5 – 7". */
  fun range(from: LocalDate, to: LocalDate, skeleton: String, locale: Locale): String

  /** With the short sign of the currency. [short] rounds a long amount, such as ¥308K. */
  fun money(
    amount: BigDecimal,
    currency: String,
    digits: Int,
    short: Boolean,
    locale: Locale,
  ): String
}

/** Dollars, and yen and yuan, share a sign. */
private val shared = setOf("JPY", "CNY", "AUD", "CAD", "HKD", "MXN", "NZD", "SGD", "TWD")

/**
 * Whether a currency needs more than its bare sign: JP¥ beside ¥ in Chinese, and CN¥ beside ¥ in
 * English, so that nobody takes yen for yuan. A plain $ is the US dollar, except in Traditional
 * Chinese, where it is the one of Taiwan.
 */
fun sharesSign(currency: String, locale: Locale): Boolean =
  currency in shared || (currency == "USD" && locale.toLanguageTag().startsWith("zh-Hant"))

/** Days and times written the way one language writes them, with the clock that a person chose. */
class Days(
  val t: Messages,
  val patterns: Patterns,
  /** With AM and PM, which takes more room. */
  val halfDays: Boolean,
) {
  val locale: Locale = Locale.forLanguageTag(t.language)
  private val isChinese = t.language.startsWith("zh")

  /** The short month in Chinese is a bare number, which reads like a fraction. */
  private val month = if (isChinese) "MMMM" else "MMM"
  private val known = mutableMapOf<String, DateTimeFormatter>()

  private fun style(skeleton: String) =
    synchronized(known) {
      known.getOrPut(skeleton) {
        DateTimeFormatter.ofPattern(patterns.best(skeleton, locale), locale)
      }
    }

  /** Dec 21 */
  fun short(day: LocalDate): String = style(month + "d").format(day)

  /** Monday, December 21 */
  fun long(day: LocalDate): String = style("MMMMEEEEd").format(day)

  fun month(day: LocalDate): String = style("LLLL").format(day)

  /** A month with its year, as at the top of a calendar. */
  fun monthYear(day: LocalDate): String = style("yMMMM").format(day)

  fun weekday(day: LocalDate): String = style("EEE").format(day)

  fun weekdayLong(day: LocalDate): String = style("EEEE").format(day)

  /** Hours and minutes the way this person reads them. */
  fun clock(time: LocalTime): String = style(if (halfDays) "hm" else "Hm").format(time)

  /** Leaves the year out while it is this one. */
  fun range(from: LocalDate, to: LocalDate, today: LocalDate = LocalDate.now()): String {
    val year = from.year != today.year || to.year != today.year
    val first = style((if (year) "y" else "") + month + "d")
    if (from == to) return first.format(from)
    // Both would come out as 04/06–04/07.
    if (isChinese || t.language == "ja") {
      // Within one month, naming the month once is enough.
      val same = from.year == to.year && from.month == to.month
      val end = style(if (same) "d" else (if (from.year == to.year) "" else "y") + month + "d")
      return first.format(from) + (if (isChinese) "–" else "～") + end.format(to)
    }
    return patterns.range(from, to, (if (year) "y" else "") + month + "d", locale)
  }

  /** Today, tomorrow or yesterday. Null for any other day. */
  fun relative(day: LocalDate, today: LocalDate = LocalDate.now()): String? =
    when (day) {
      today -> t("common.today")
      today.plusDays(1) -> t("common.tomorrow")
      today.minusDays(1) -> t("common.yesterday")
      else -> null
    }
}
