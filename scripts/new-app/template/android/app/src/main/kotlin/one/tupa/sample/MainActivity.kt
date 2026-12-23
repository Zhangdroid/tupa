package one.tupa.sample.app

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
import one.tupa.sample.addSamples
import one.tupa.sample.directory
import one.tupa.sample.recordTypes

private val info =
  AppInfo("app.sample", "Sample", directory, recordTypes()) { store, language ->
    store.addSamples(language)
  }

class SampleApp : Application() {
  val session by lazy { AppSession(this, info) }
}

class MainActivity : ComponentActivity() {
  override fun onCreate(state: Bundle?) {
    val _ = installSplashScreen()
    super.onCreate(state)
    enableEdgeToEdge()
    window.isNavigationBarContrastEnforced = false
    val session = (application as SampleApp).session
    setContent { AppFrame(session, "sample/messages", { Welcome() }) { HomeScreen(it) } }
  }
}

@Composable
private fun Welcome() {
  val t = LocalSpeech.current.t
  Onboarding(
    listOf(
      IntroPage(t("intro.one.title"), t("intro.one.body"), "arch"),
      IntroPage(t("intro.two.title"), t("intro.two.body"), "coast"),
    ),
    app = t("home.title"),
  )
}
