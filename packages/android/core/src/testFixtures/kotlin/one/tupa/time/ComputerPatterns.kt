package one.tupa.time

import com.ibm.icu.number.Notation
import com.ibm.icu.number.NumberFormatter
import com.ibm.icu.number.Precision
import com.ibm.icu.text.DateIntervalFormat
import com.ibm.icu.text.DateTimePatternGenerator
import com.ibm.icu.util.Currency
import com.ibm.icu.util.DateInterval
import com.ibm.icu.util.TimeZone
import java.math.BigDecimal
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.Locale

/** `AndroidPatterns` with the library of a computer. */
object ComputerPatterns : Patterns {
  override fun best(skeleton: String, locale: Locale): String =
    DateTimePatternGenerator.getInstance(locale).getBestPattern(skeleton)

  override fun range(from: LocalDate, to: LocalDate, skeleton: String, locale: Locale): String {
    fun noon(day: LocalDate) = day.atTime(12, 0).toInstant(ZoneOffset.UTC).toEpochMilli()
    val style = DateIntervalFormat.getInstance(skeleton, locale)
    style.timeZone = TimeZone.GMT_ZONE
    return style.format(DateInterval(noon(from), noon(to)))
  }

  override fun money(
    amount: BigDecimal,
    currency: String,
    digits: Int,
    short: Boolean,
    locale: Locale,
  ): String {
    val style =
      NumberFormatter.withLocale(locale)
        .unit(Currency.getInstance(currency))
        .unitWidth(
          if (sharesSign(currency, locale)) NumberFormatter.UnitWidth.SHORT
          else NumberFormatter.UnitWidth.NARROW
        )
    return if (short) {
      style
        .notation(Notation.compactShort())
        .precision(Precision.minMaxSignificantDigits(1, 3))
        .format(amount)
        .toString()
    } else style.precision(Precision.fixedFraction(digits)).format(amount).toString()
  }
}
