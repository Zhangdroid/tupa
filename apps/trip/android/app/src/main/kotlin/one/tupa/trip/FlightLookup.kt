package one.tupa.trip.app

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.LocalTime
import kotlinx.coroutines.launch
import one.tupa.app.LocalOpen
import one.tupa.design.QuietButton
import one.tupa.design.Tupa
import one.tupa.design.tupaText
import one.tupa.world.WorldFlight
import one.tupa.world.WorldFlights

/** Fills in a flight from its number. One leg is taken at once, and of several someone picks one. */
@Composable
fun FlightLookup(number: String, day: LocalDate, onPick: (WorldFlight) -> Unit) {
  val world = LocalOpen.current.world
  var able by remember { mutableStateOf(false) }
  LaunchedEffect(world) { able = world.offersFlights() }
  // An answer about another flight, or another day, says nothing.
  if (able) key(number, day) { Lookup(number, day, onPick) }
}

@Composable
private fun Lookup(number: String, day: LocalDate, onPick: (WorldFlight) -> Unit) {
  val world = LocalOpen.current.world
  val formats = LocalFormats.current
  val t = formats.t
  val links = LocalUriHandler.current
  val scope = rememberCoroutineScope()
  // The form may change while the server looks.
  val pick by rememberUpdatedState(onPick)
  var busy by remember { mutableStateOf(false) }
  var failed by remember { mutableStateOf(false) }
  var found by remember { mutableStateOf<WorldFlights?>(null) }
  fun name(end: WorldFlight.End) =
    (end.code ?: end.city ?: end.airport) + " " + formats.days.clock(LocalTime.parse(end.time))

  val flights = found
  if (flights == null) {
    val label = if (busy) t("form.lookingUp") else t("form.lookUp", "number" to number)
    QuietButton(label, Modifier.fillMaxWidth(), enabled = !busy) {
      busy = true
      failed = false
      scope.launch {
        val answer = world.flights(number, day)
        busy = false
        failed = answer == null
        found = answer
        answer?.items?.singleOrNull()?.let { pick(it) }
      }
    }
    if (failed) Note(t("form.flightFailed"))
  } else if (flights.items.isEmpty()) {
    Note(t("form.flightMissing", "number" to number))
  } else if (flights.items.size == 1) {
    Note(
      t("form.flightFound", "source" to flights.source),
      Modifier.clickable { links.openUri(flights.sourceUrl) },
    )
  } else {
    for (flight in flights.items) {
      QuietButton(name(flight.from) + " → " + name(flight.to), Modifier.fillMaxWidth()) {
        pick(flight)
        found = flights.copy(items = listOf(flight))
      }
    }
  }
}

@Composable
private fun Note(text: String, modifier: Modifier = Modifier) =
  Text(
    text,
    modifier
      .fillMaxWidth()
      .padding(horizontal = 20.dp, vertical = 10.dp)
      .semantics { liveRegion = LiveRegionMode.Polite },
    style = tupaText(14, color = Tupa.colors.muted),
  )
