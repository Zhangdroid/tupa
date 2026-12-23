package one.tupa.trip.app

import android.app.Application
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.Composable
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import one.tupa.app.AppFrame
import one.tupa.app.AppInfo
import one.tupa.app.AppSession
import one.tupa.app.IntroPage
import one.tupa.app.LocalSpeech
import one.tupa.app.Onboarding
import one.tupa.trip.addSamples

internal val trip =
  AppInfo("app.trip", "Trip", directory = "tupa.trip") { store, language ->
    store.addSamples(language)
  }

open class TripApp : Application() {
  open val session by lazy { AppSession(this, trip) }
}

class MainActivity : ComponentActivity() {
  override fun onCreate(state: Bundle?) {
    val _ = installSplashScreen()
    super.onCreate(state)
    enableEdgeToEdge()
    window.isNavigationBarContrastEnforced = false
    setContent {
      AppFrame((application as TripApp).session, "trip/messages", { Welcome() }) { TripScreens(it) }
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
