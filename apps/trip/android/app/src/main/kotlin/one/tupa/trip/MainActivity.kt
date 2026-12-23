package one.tupa.trip.app

import android.app.Application
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import one.tupa.account.AccountProblem
import one.tupa.account.JoinLink
import one.tupa.app.AppFrame
import one.tupa.app.AppInfo
import one.tupa.app.AppSession
import one.tupa.app.IntroPage
import one.tupa.app.JoinSheet
import one.tupa.app.LocalSpeech
import one.tupa.app.Onboarding
import one.tupa.app.fillScreen
import one.tupa.trip.LinkContent
import one.tupa.trip.addSamples

internal val trip =
  AppInfo("app.trip", "Trip", directory = "tupa.trip") { store, language ->
    store.addSamples(language)
  }

open class TripApp : Application() {
  open val session by lazy { AppSession(this, trip) }
}

class MainActivity : ComponentActivity() {
  /** The invitation that opened the app. */
  private var joining by mutableStateOf<JoinLink?>(null)

  /** Holds a trip or a part of one, and opened the app. */
  private var link by mutableStateOf<String?>(null)

  private fun open(intent: Intent?) {
    val address = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.dataString ?: return
    if (LinkContent.isLink(address)) {
      link = address
      return
    }
    try {
      joining = JoinLink.read(address)
    } catch (_: AccountProblem) {
      // Any page can open any address. This one leads nowhere.
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    open(intent)
  }

  override fun onCreate(state: Bundle?) {
    val _ = installSplashScreen()
    super.onCreate(state)
    fillScreen()
    // The app may only have been away for a while.
    if (state == null) open(intent)
    val session = (application as TripApp).session
    setContent {
      // Someone who has just joined goes on in the trip.
      var entered by remember { mutableStateOf<Pair<String, String>?>(null) }
      AppFrame(
        session,
        "trip/messages",
        { Welcome() },
        above = {
          joining?.let { link ->
            JoinSheet(link, { joining = null }) { zone, label -> entered = zone to label }
          }
        },
      ) {
        TripScreens(it, entered, { entered = null }, link) { link = null }
      }
    }
  }
}

@Composable
private fun Welcome() {
  val t = LocalSpeech.current.t
  Onboarding(
    listOf(
      IntroPage(t("intro.one.title"), t("intro.one.body"), "arch"),
      IntroPage(t("intro.two.title"), t("intro.two.body"), "bridge"),
      IntroPage(t("intro.three.title"), t("intro.three.body"), "mountain") { DinnerExample() },
    )
  )
}
