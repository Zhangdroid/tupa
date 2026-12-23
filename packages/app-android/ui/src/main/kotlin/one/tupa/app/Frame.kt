package one.tupa.app

import android.app.Activity
import android.text.format.DateFormat
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Instant
import kotlinx.coroutines.delay
import one.tupa.account.Preferences
import one.tupa.design.Notices
import one.tupa.design.Tupa
import one.tupa.design.TupaTheme
import one.tupa.messages.AccountTexts
import one.tupa.messages.Messages
import one.tupa.records.RecordStore
import one.tupa.time.Days

/** The words of an app and how this person reads days, times and temperatures. */
class Speech(
  val t: Messages,
  /** The texts about signing in and the account, by what they say in English. */
  val account: AccountTexts,
  val days: Days,
  val choices: Preferences.Choices,
)

val LocalSpeech = staticCompositionLocalOf<Speech> { error("Outside of AppFrame") }
val LocalSession = staticCompositionLocalOf<AppSession> { error("Outside of AppFrame") }

/** What has just happened, said at the bottom of the page. Every page shows it with a `NoticeBar`. */
val LocalNotices = staticCompositionLocalOf { Notices() }
val LocalOpen = staticCompositionLocalOf<AppSession.Open> { error("Outside of AppFrame") }

/**
 * The frame around all screens of an app: page color, languages, and the person's choices. It shows
 * [screens] once there are records, and [welcome] until then. [messages] is the folder with the
 * app's own texts.
 */
@Composable
fun AppFrame(
  session: AppSession,
  messages: String,
  welcome: @Composable () -> Unit = { SignIn() },
  /** Lies above everything, such as an invitation. Signing in replaces the screens, not this. */
  above: @Composable () -> Unit = {},
  screens: @Composable (RecordStore) -> Unit,
) {
  val context = LocalContext.current
  val locales = LocalConfiguration.current.locales
  val language =
    remember(locales) {
      (0 until locales.size()).firstNotNullOfOrNull { Messages.closest(locales[it].toLanguageTag()) }
        ?: Messages.languages.first()
    }
  val choices by session.preferences.choices.collectAsStateWithLifecycle()
  val t = remember(language) { Messages(language, messages) }
  val account = remember(language) { AccountTexts(language) }
  val halfDays = choices[Preferences.Key.Clock]?.let { it == "12" } ?: !DateFormat.is24HourFormat(context)
  val days = remember(t, halfDays) { Days(t, AndroidPatterns, halfDays) }
  val speech = remember(t, days, choices) { Speech(t, account, days, choices) }
  val open by session.open.collectAsStateWithLifecycle()

  LifecycleResumeEffect(session) {
    session.resume()
    onPauseOrDispose { session.pause() }
  }
  val dark =
    when (choices[Preferences.Key.Colors]) {
      "dark" -> true
      "light" -> false
      else -> null
    }
  TupaTheme(language, dark) {
    CompositionLocalProvider(
      LocalSpeech provides speech,
      LocalSession provides session,
      LocalNotices provides remember { Notices() },
    ) {
      Box(Modifier.fillMaxSize().background(Tupa.colors.page)) {
        AnimatedContent(
          open,
          transitionSpec = { fadeIn(tween(420)) togetherWith fadeOut(tween(260)) },
          contentKey = { it.store },
          label = "session",
        ) { now ->
          CompositionLocalProvider(LocalOpen provides now) {
            if (now.store == null) welcome() else screens(now.store)
          }
        }
        CompositionLocalProvider(LocalOpen provides open, content = above)
      }
    }
  }
}

/**
 * Pages reach under the bars of the system, which stay clear. `enableEdgeToEdge` of the activity
 * does this again at every change between day and night, and then forgets what `SystemBars` said.
 */
fun Activity.fillScreen() {
  WindowCompat.enableEdgeToEdge(window)
  window.isNavigationBarContrastEnforced = false
}

/** Dark or light signs in the bars of the system, so they can be read on what lies behind them. */
@Composable
fun SystemBars(light: Boolean) {
  val view = LocalView.current
  if (view.isInEditMode) return
  SideEffect {
    val window = (view.context as? Activity)?.window ?: return@SideEffect
    WindowCompat.getInsetsController(window, view).run {
      isAppearanceLightStatusBars = !light
      isAppearanceLightNavigationBars = !light
    }
  }
}

/** The time, told again at every full minute. */
@Composable
fun everyMinute(): State<Instant> =
  produceState(Instant.now()) {
    while (true) {
      delay(60_000 - System.currentTimeMillis() % 60_000 + 20)
      value = Instant.now()
    }
  }
