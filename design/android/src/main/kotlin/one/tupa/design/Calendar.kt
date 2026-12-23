package one.tupa.design

import android.icu.text.RelativeDateTimeFormatter
import android.icu.text.RelativeDateTimeFormatter.AbsoluteUnit
import android.icu.text.RelativeDateTimeFormatter.Direction
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.TextStyle
import java.util.Locale

/** How a calendar writes what it shows. */
class CalendarWords(
  val locale: Locale,
  val weekStart: DayOfWeek,
  /** March 2027. */
  val month: (YearMonth) -> String,
  /** A whole day, for who listens. */
  val day: (LocalDate) -> String,
) {
  /** "Last month" or "next month", in the language of the page. */
  internal fun monthBeside(turn: Direction): String =
    RelativeDateTimeFormatter.getInstance(locale).format(turn, AbsoluteUnit.MONTH)
}

/** A month to choose the first and the last day in. A tap says only which day it was. */
@Composable
fun RangeCalendar(
  start: LocalDate?,
  end: LocalDate?,
  words: CalendarWords,
  modifier: Modifier = Modifier,
  onTap: (LocalDate) -> Unit,
) {
  var month by remember { mutableStateOf(YearMonth.from(start ?: LocalDate.now())) }
  Column(modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
    Row(verticalAlignment = Alignment.CenterVertically) {
      Text(
        words.month(month),
        Modifier.weight(1f).padding(start = 6.dp).semantics { heading() },
        style = tupaText(17, 600),
      )
      for ((icon, turn) in listOf(TupaIcon.Left to Direction.LAST, TupaIcon.Right to Direction.NEXT)) {
        Box(
          Modifier.pressable(depth = 0.9f) { month = month.plusMonths(if (turn == Direction.NEXT) 1 else -1) }.size(TupaTokens.Size.Touch),
          Alignment.Center,
        ) {
          Icon(icon, label = words.monthBeside(turn))
        }
      }
    }
    Row(Modifier.padding(vertical = 4.dp).clearAndSetSemantics {}) {
      for (index in 0L..6L) {
        Box(Modifier.weight(1f), Alignment.Center) {
          val name = words.weekStart.plus(index).getDisplayName(TextStyle.NARROW_STANDALONE, words.locale)
          Text(name, style = tupaText(13, 500, Tupa.colors.muted))
        }
      }
    }
    val calm = Tupa.reduceMotion
    AnimatedContent(
      month,
      transitionSpec = {
        val way = if (targetState > initialState) 1 else -1
        val enter = fadeIn(tween(240, 40))
        val moved = if (calm) enter else enter + slideInHorizontally(tween(300, easing = Smooth)) { it / 12 * way }
        // What lies below glides along when a month has a week more.
        (moved togetherWith fadeOut(tween(120))) using SizeTransform { _, _ -> tween(300, easing = Smooth) }
      },
      label = "month",
    ) { shown ->
      Month(shown, start, end ?: start, words, onTap)
    }
  }
}

@Composable
private fun Month(
  month: YearMonth,
  start: LocalDate?,
  end: LocalDate?,
  words: CalendarWords,
  onTap: (LocalDate) -> Unit,
) {
  val blank = (month.atDay(1).dayOfWeek.value - words.weekStart.value + 7) % 7
  val cells = List(blank) { null } + (1..month.lengthOfMonth()).map(month::atDay)
  Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
    for (week in cells.chunked(7)) {
      Row(Modifier.fillMaxWidth()) {
        for (day in week) {
          Box(Modifier.weight(1f).height(44.dp), Alignment.Center) {
            if (day != null) Day(day, start, end, words, onTap)
          }
        }
        repeat(7 - week.size) { Spacer(Modifier.weight(1f)) }
      }
    }
  }
}

@Composable
private fun Day(
  day: LocalDate,
  start: LocalDate?,
  end: LocalDate?,
  words: CalendarWords,
  onTap: (LocalDate) -> Unit,
) {
  val colors = Tupa.colors
  val today = LocalDate.now()
  val isEnd = day == start || day == end
  val within = start != null && end != null && day in start..end
  Box(
    Modifier.fillMaxWidth()
      .height(44.dp)
      .clickable(interactionSource = null, indication = null, role = Role.Button) { onTap(day) }
      .semantics {
        contentDescription = words.day(day)
        selected = within
      },
    Alignment.Center,
  ) {
    if (within && start != end) {
      val (left, right) = (if (day == start) 20.dp else 0.dp) to (if (day == end) 20.dp else 0.dp)
      Box(
        Modifier.fillMaxWidth()
          .height(40.dp)
          .background(colors.ink.copy(alpha = 0.1f), RoundedCornerShape(left, right, right, left))
      )
    }
    if (isEnd) Box(Modifier.size(40.dp).background(colors.ink, CircleShape))
    // Days that are over can still be chosen, for a trip that is written down later.
    val over = day < today && !within
    Text(
      "${day.dayOfMonth}",
      Modifier.alpha(if (over) 0.62f else 1f).clearAndSetSemantics {},
      style =
        tupaText(
          17,
          if (isEnd) 700 else 500,
          if (isEnd) colors.onInk else if (over) colors.muted else colors.ink,
          digits = true,
        ),
    )
    if (day == today) {
      Box(
        Modifier.offset(y = 14.dp)
          .size(4.dp)
          .background(if (isEnd) colors.onInk else colors.ink, CircleShape)
      )
    }
  }
}
