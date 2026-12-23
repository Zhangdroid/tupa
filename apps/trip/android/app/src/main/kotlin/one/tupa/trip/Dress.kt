package one.tupa.trip.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import one.tupa.app.LocalOpen
import one.tupa.records.RecordStore
import one.tupa.trip.Trip
import one.tupa.trip.dress
import one.tupa.world.widest

/**
 * A trip can come without a photo: an assistant wrote it, or the photos did not answer in time. It
 * gets one as soon as there is one, unless the person chose the drawing.
 */
@Composable
fun Dress(trips: List<Trip>, store: RecordStore) {
  val open = LocalOpen.current
  // Trips whose photo search came back empty. They wait until the app opens again.
  var tried by remember { mutableStateOf(emptySet<String>()) }
  val bare =
    if (open.isDemo) null
    else
      trips.firstOrNull {
        it.photo == null && it.assetId == null && !it.drawn && !it.readOnly &&
          it.destinations.isNotEmpty() && it.id !in tried
      }
  LaunchedEffect(bare?.id) {
    val trip = bare ?: return@LaunchedEffect
    val photo = open.world.photos(trip.destinations.first().searchName()).widest
    if (photo == null) {
      tried = tried + trip.id
      return@LaunchedEffect
    }
    store.dress(trip, photo)
    open.world.use(photo)
  }
}
