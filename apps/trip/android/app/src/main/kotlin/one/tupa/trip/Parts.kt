package one.tupa.trip.app

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.graphics.toColorInt
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import java.time.Instant
import java.time.LocalDate
import kotlin.time.Duration.Companion.minutes
import kotlinx.coroutines.delay
import one.tupa.app.LocalOpen
import one.tupa.app.PersonLook
import one.tupa.app.PhotoPicture
import one.tupa.app.recordPicture
import one.tupa.design.Icon
import one.tupa.design.SceneCover
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.trip.Person
import one.tupa.trip.Stop
import one.tupa.trip.StopKind
import one.tupa.trip.Trip
import one.tupa.trip.TripDestination
import one.tupa.trip.TripPlan
import one.tupa.trip.area
import one.tupa.trip.citiesOn
import one.tupa.trip.sampleDay
import one.tupa.trip.sampleWeather
import one.tupa.trip.whereabouts
import one.tupa.world.Point
import one.tupa.world.World
import one.tupa.world.WorldWeather
import one.tupa.world.WorldWeatherDays

/** An own picture, else a photo of the place, else the drawing. */
@Composable
fun TripPicture(trip: Trip, modifier: Modifier = Modifier, tall: Boolean = true) {
  val own = trip.assetId
  if (own == null) {
    return PhotoPicture(trip.photo, modifier) {
      SceneCover(trip.scene.id, Modifier.fillMaxSize(), tall)
    }
  }
  val picture = recordPicture(LocalOpen.current.store, own, trip.zoneId)
  val color = trip.cover?.let { runCatching { Color(it.color.toColorInt()) }.getOrNull() }
  Box(modifier.background(color ?: Tupa.colors.stone)) {
    picture?.let { Image(it, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
  }
}

/** The picture of a trip that moves between its card and its page, with the shade for the words. */
@Composable
fun MovingPicture(
  trip: Trip,
  journey: Journey,
  radius: Dp,
  modifier: Modifier = Modifier,
  tall: Boolean = true,
  shades: Pair<Shade, Shade> = Shade.Card to Shade.Page,
) {
  val color = Tupa.colors.shade
  Box(modifier.then(journey.photo(radius))) {
    TripPicture(trip, Modifier.fillMaxSize(), tall)
    with(journey) { Box(Modifier.fillMaxSize().shade(shades.first, shades.second, color)) }
  }
}

/** The weather where the trip goes, or at [here]. It stays fresh while the screen shows. */
@Composable
fun weatherOf(trip: Trip, here: TripDestination? = null): WorldWeather? {
  val open = LocalOpen.current
  val place = here ?: trip.destinations.firstOrNull()
  // Samples look nothing up. Their weather is made up, like the rest of them.
  if (open.isDemo) return sampleWeather(place?.country)
  val (latitude, longitude) = pointOf(trip, place) ?: return null
  Fresh(latitude, longitude) { updateWeather(latitude, longitude) }
  val known by open.world.known.collectAsStateWithLifecycle()
  return known.weather(latitude, longitude)
}

/** The weather of each day: the forecast, how it was, or what is usual when none reaches it. */
@Composable
fun dayWeatherOf(plan: TripPlan, now: Instant): Map<LocalDate, WorldWeatherDays.Day> {
  val open = LocalOpen.current
  val usual = plan.whereabouts(now) ?: plan.trip.destinations.firstOrNull()
  // Each day has the sky of its own city.
  val places = plan.days.associate { it.day to (plan.citiesOn(it.day).lastOrNull() ?: usual) }
  val days = plan.days.map { it.day }
  if (open.isDemo) {
    return days.mapNotNull { sampleDay(it, places[it]?.country, now) }.associateBy { it.day }
  }
  val known by open.world.known.collectAsStateWithLifecycle()
  val found = mutableMapOf<LocalDate, WorldWeatherDays.Day>()
  for (place in places.values.distinct()) {
    key(place) {
      pointOf(plan.trip, place)?.let { (latitude, longitude) ->
        Fresh(latitude, longitude, days) { updateWeather(days, latitude, longitude) }
        found += known.weather(days, latitude, longitude).filterKeys { places[it] == place }
      }
    }
  }
  return found
}

/** Where a place is. It is looked up by its name when nobody said so. */
@Composable
private fun pointOf(trip: Trip, place: TripDestination?): Point? {
  val world = LocalOpen.current.world
  val area = trip.area(place ?: return null)
  val language = LocalFormats.current.t.language
  val spots by world.spots.known.collectAsStateWithLifecycle()
  val point = spots.point(area)
  if (point == null) {
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(world, area) {
      owner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
        while (!world.spots.find(emptyList(), listOf(area), language)) delay(1.minutes)
      }
    }
  }
  return point
}

/** Asks again while the screen shows, and sooner when nobody could be asked. */
@Composable
private fun Fresh(vararg about: Any, ask: suspend World.() -> Boolean) {
  val world = LocalOpen.current.world
  val owner = LocalLifecycleOwner.current
  LaunchedEffect(world, *about) {
    owner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
      while (true) delay(if (world.ask()) 30.minutes else 1.minutes)
    }
  }
}

val Trip.looks
  get() = people.map(::look)

/** How a list shows someone. */
fun Trip.look(person: Person) = PersonLook(person.name, person.emoji, person.assetId, zoneId)

val StopKind.icon
  get() =
    when (this) {
      StopKind.Activity -> TupaIcon.Pin
      StopKind.Meal -> TupaIcon.Bowl
      StopKind.Stay -> TupaIcon.Bed
      StopKind.Flight -> TupaIcon.Plane
      StopKind.Train -> TupaIcon.Train
      StopKind.Transport -> TupaIcon.Car
    }

val Stop.hasPlace
  get() = place != null || details.address != null || details.latitude != null

/** What kind of plan it is. */
@Composable
fun KindMark(kind: StopKind, size: Dp = 40.dp) {
  Box(
    Modifier.size(size).background(Tupa.colors.ink.copy(alpha = 0.08f), CircleShape),
    Alignment.Center,
  ) {
    Icon(kind.icon, size = size * 0.58f, label = LocalFormats.current.t("kind." + kind.id))
  }
}
