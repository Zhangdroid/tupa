package one.tupa.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalConfiguration
import java.time.LocalDate
import one.tupa.account.firstDay
import one.tupa.design.CalendarWords
import one.tupa.design.RangeCalendar
import one.tupa.design.TupaTokens
import one.tupa.design.ValueRow

/** A calendar in the language of the app, that begins its weeks where the person chose. */
@Composable
fun calendarWords(): CalendarWords {
  val speech = LocalSpeech.current
  val days = speech.days
  val first = speech.choices.firstDay(LocalConfiguration.current.locales[0])
  return remember(days, first) {
    CalendarWords(days.locale, first, { days.monthYear(it.atDay(1)) }, days::long)
  }
}

/** A day in a form. The calendar opens below it, and closes once a day is chosen. */
@Composable
fun DayRow(label: String, day: LocalDate, onChange: (LocalDate) -> Unit) {
  val days = LocalSpeech.current.days
  var open by rememberSaveable { mutableStateOf(false) }
  Column {
    ValueRow(label, days.relative(day) ?: days.short(day)) { open = !open }
    AnimatedVisibility(
      open,
      enter = expandVertically(TupaTokens.Motion.morph()) + fadeIn(),
      exit = shrinkVertically(TupaTokens.Motion.morph()) + fadeOut(),
    ) {
      RangeCalendar(day, null, calendarWords()) {
        onChange(it)
        open = false
      }
    }
  }
}
