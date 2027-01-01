package one.tupa.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.DayOfWeek
import java.time.ZoneId
import java.time.format.TextStyle
import java.util.Currency
import java.util.Locale
import one.tupa.account.Preferences
import one.tupa.account.firstDay
import one.tupa.account.homeCurrency
import one.tupa.account.usesFahrenheit
import one.tupa.design.Card
import one.tupa.design.FittingText
import one.tupa.design.LongChoice
import one.tupa.design.Segments
import one.tupa.design.SettingRow
import one.tupa.design.SoftButton
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.time.clock

/** What a person chooses once for all of their apps and devices. */
@Composable
internal fun PreferencesCard() {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val words = speech.account
  val context = LocalContext.current
  val device = LocalConfiguration.current.locales[0]
  val signIn by session.account.signIn.collectAsStateWithLifecycle()
  val locale = speech.days.locale
  Card {
    CardTitle(
      words("Your preferences"),
      words(
        if (signIn == null) "Sign in to use them in every Tupa app."
        else "For every Tupa app, on all your devices."
      ),
    )
    Column(Modifier.padding(top = 12.dp), Arrangement.spacedBy(14.dp)) {
      Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        SettingRow(words("Colors"), icon = TupaIcon.Palette)
        Segments(
          listOf(null to words("Auto"), "light" to words("Light"), "dark" to words("Dark")),
          speech.choices[Preferences.Key.Colors],
        ) {
          session.preferences[Preferences.Key.Colors] = it
        }
      }
      Tiles(device)
      // Android keeps the language of each app in its own settings.
      SettingRow(words("Language"), icon = TupaIcon.Talk) {
        SoftButton(locale.getDisplayName(locale).replaceFirstChar { it.titlecase(locale) }) {
          context.openLanguages()
        }
      }
      CurrencyRow(speech.choices.homeCurrency(device), locale)
      AnimatedVisibility(byDevice.any { speech.choices[it] != null }) {
        SoftButton(words("Go by this device again"), Modifier.fillMaxWidth()) {
          for (key in byDevice) session.preferences[key] = null
        }
      }
    }
  }
}

/** These have no choice "Auto" of their own. */
private val byDevice =
  listOf(Preferences.Key.WeekStart, Preferences.Key.Clock, Preferences.Key.Temperature)

@Composable
private fun CurrencyRow(home: String, locale: Locale) {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val words = speech.account
  var open by remember { mutableStateOf(false) }
  fun name(code: String) = Currency.getInstance(code).getDisplayName(locale)
  SettingRow(words("Currency"), icon = TupaIcon.Coin) {
    SoftButton(name(home)) { open = true }
  }
  if (open) {
    LongChoice(
      words("Currency"),
      speech.t("common.close"),
      listOf<Pair<String?, String>>(null to words("Auto")) +
        Preferences.currencies.map { it to name(it) },
      speech.choices[Preferences.Key.HomeCurrency],
      onClosed = { open = false },
    ) {
      session.preferences[Preferences.Key.HomeCurrency] = it
    }
  }
}

private fun Context.openLanguages() {
  val app = Uri.fromParts("package", packageName, null)
  try {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      return startActivity(Intent(Settings.ACTION_APP_LOCALE_SETTINGS, app))
    }
  } catch (_: ActivityNotFoundException) {
    // Some makers leave this page out.
  }
  startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app))
}

/**
 * How this person reads a week, a time and a temperature. A tap on one writes it the other way, so
 * what they see is the choice.
 */
@Composable
private fun Tiles(device: Locale) {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val words = speech.account
  val now by everyMinute()
  val halfDays = speech.days.halfDays
  val fahrenheit = speech.choices.usesFahrenheit(device)
  Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    Week(speech.choices.firstDay(device))
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
      Tile(
        words("Time"),
        speech.days.clock(now.clock(ZoneId.systemDefault())),
        listOf(words("12 h"), words("24 h")),
        if (halfDays) 0 else 1,
        Modifier.weight(1f),
      ) {
        session.preferences[Preferences.Key.Clock] = if (halfDays) "24" else "12"
      }
      Tile(
        words("Temperature"),
        if (fahrenheit) "70°" else "21°",
        listOf("°F", "°C"),
        if (fahrenheit) 0 else 1,
        Modifier.weight(1f),
      ) {
        session.preferences[Preferences.Key.Temperature] =
          if (fahrenheit) "celsius" else "fahrenheit"
      }
    }
  }
}

/** The days that a week starts on somewhere, in the order in which a tap goes through them. */
private val starts = listOf(DayOfWeek.SUNDAY, DayOfWeek.MONDAY, DayOfWeek.SATURDAY)

@Composable
private fun Week(first: DayOfWeek) {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val words = speech.account
  val locale = speech.days.locale
  val label = words("Week starts on")
  val name =
    if (first in starts) words(first.name.lowercase().replaceFirstChar(Char::uppercase))
    else first.getDisplayName(TextStyle.FULL_STANDALONE, locale)
  // The circle marks the choice, so it stays in the first place and the days move under it.
  var start by remember { mutableStateOf(first.ordinal) }
  // The short way round.
  val way = Math.floorMod(first.ordinal - start + 3, 7) - 3
  if (way != 0) start += way
  TileButton(label, name, onClick = {
    val next = starts[(starts.indexOf(first) + 1) % starts.size]
    session.preferences[Preferences.Key.WeekStart] = next.name.lowercase()
  }) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
      Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
        Text(label, Modifier.alignByBaseline(), style = tupaText(14, color = Tupa.colors.muted))
        Turning(name, Modifier.alignByBaseline()) { Text(it, style = tupaText(17, 700)) }
      }
      BoxWithConstraints(Modifier.fillMaxWidth().clipToBounds()) {
        val width = maxWidth / 7
        val at by animateDpAsState(width * start, TupaTokens.Motion.morph(), label = "week")
        Box(Modifier.width(width), Alignment.Center) {
          Box(Modifier.size(32.dp).background(Tupa.colors.ink, CircleShape))
        }
        for (place in start - 7..start + 13) {
          val x = width * place - at
          if (x <= -width || x >= maxWidth) continue
          val day = DayOfWeek.entries[Math.floorMod(place, 7)]
          Box(Modifier.offset(x = x).width(width).size(width, 32.dp), Alignment.Center) {
            val on = place == start
            Text(
              day.getDisplayName(TextStyle.NARROW_STANDALONE, locale),
              textAlign = TextAlign.Center,
              style = tupaText(14, 600, if (on) Tupa.colors.onInk else Tupa.colors.muted),
            )
          }
        }
      }
    }
  }
}

@Composable
private fun Tile(
  label: String,
  value: String,
  ways: List<String>,
  chosen: Int,
  modifier: Modifier,
  onClick: () -> Unit,
) {
  TileButton(label, ways[chosen], modifier, onClick) {
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(1.dp)) {
      FittingText(label, tupaText(14, color = Tupa.colors.muted))
      Turning(value) { FittingText(it, tupaText(24, 700, digits = true)) }
      val (ink, muted) = Tupa.colors.ink to Tupa.colors.muted
      val both = buildAnnotatedString {
        ways.forEachIndexed { index, way ->
          if (index > 0) append("\u2002")
          val on = index == chosen
          withStyle(SpanStyle(if (on) ink else muted, fontWeight = FontWeight(if (on) 700 else 500))) { append(way) }
        }
      }
      FittingText(both, tupaText(14), least = 10.sp)
    }
  }
}

/** The new words push the old ones up. */
@Composable
private fun Turning(value: String, modifier: Modifier = Modifier, content: @Composable (String) -> Unit) {
  val calm = Tupa.reduceMotion
  AnimatedContent(
    value,
    modifier,
    {
      val come = if (calm) fadeIn() else fadeIn() + slideInVertically { it / 2 }
      val go = if (calm) fadeOut() else fadeOut() + slideOutVertically { -it / 2 }
      (come togetherWith go).using(SizeTransform(clip = false))
    },
    label = "turning",
  ) {
    content(it)
  }
}

@Composable
private fun TileButton(
  label: String,
  value: String,
  modifier: Modifier = Modifier,
  onClick: () -> Unit,
  content: @Composable () -> Unit,
) {
  val haptics = LocalHapticFeedback.current
  val act = {
    haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
    onClick()
  }
  Box(
    modifier
      .pressable(onClick = act)
      .clearAndSetSemantics {
        contentDescription = label
        stateDescription = value
        role = Role.Button
        onClick {
          act()
          true
        }
      }
      .background(Tupa.colors.field, RoundedCornerShape(TupaTokens.Radius.Field))
      .padding(horizontal = 16.dp, vertical = 12.dp)
  ) {
    content()
  }
}
