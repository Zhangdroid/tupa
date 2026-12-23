package one.tupa.trip.app

import android.app.Application
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import one.tupa.app.AppFrame
import one.tupa.app.AppInfo
import one.tupa.app.AppSession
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
    setContent { AppFrame((application as TripApp).session, "trip/messages") { TripScreens(it) } }
  }
}
