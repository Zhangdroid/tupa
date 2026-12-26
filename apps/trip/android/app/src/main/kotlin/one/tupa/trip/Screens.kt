package one.tupa.trip.app

import android.os.Handler
import android.os.Looper
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation3.runtime.NavKey
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.ui.LocalNavAnimatedContentScope
import androidx.navigation3.ui.NavDisplay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.mapNotNull
import kotlinx.coroutines.withTimeoutOrNull
import one.tupa.app.LocalNotices
import one.tupa.app.LocalSession
import one.tupa.app.LocalSpeech
import one.tupa.app.SettingsSheet
import one.tupa.design.Smooth
import one.tupa.design.Tupa
import one.tupa.records.RecordStore
import one.tupa.records.text
import one.tupa.trip.Formats
import one.tupa.trip.Phase
import one.tupa.trip.Trip
import one.tupa.trip.TripDraft
import one.tupa.trip.TripPlan
import one.tupa.trip.Viewer

private data object HomeKey : NavKey

private data class TripKey(val id: String) : NavKey

private data class MapKey(val id: String) : NavKey

private data class PartKey(val id: String, val part: TripPart) : NavKey

val LocalFormats = staticCompositionLocalOf<Formats> { error("Outside of TripScreens") }

@OptIn(ExperimentalSharedTransitionApi::class)
private val LocalShared = staticCompositionLocalOf<SharedTransitionScope?> { null }

/** How long a trip takes to grow out of its card. */
private const val GROW = 460

/**
 * All pages of the app over the records of one person. [entered] is the zone that they have just
 * joined, and its name. [link] holds a trip or a part of one, and opened the app.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun TripScreens(
  store: RecordStore,
  entered: Pair<String, String>? = null,
  onEntered: () -> Unit = {},
  link: String? = null,
  onLinkDone: () -> Unit = {},
) {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val content by store.content.collectAsStateWithLifecycle()
  val signIn by session.account.signIn.collectAsStateWithLifecycle()
  val now by one.tupa.app.everyMinute()
  val viewer = remember(signIn, content.joined) { Viewer(signIn?.user?.id, content.joined) }
  val trips = remember(content.records, viewer, now) { Trip.all(content.records, now, viewer) }
  Dress(trips, store)
  FollowLook(trips, store)
  // Only the names of the open pages are kept while the system stops the app.
  var open by rememberSaveable { mutableStateOf<String?>(null) }
  var part by rememberSaveable { mutableStateOf<TripPart?>(null) }
  var map by rememberSaveable { mutableStateOf(false) }
  val pages = buildList {
    add(HomeKey)
    open?.let { trip ->
      add(TripKey(trip))
      part?.let { add(PartKey(trip, it)) }
      if (map) add(MapKey(trip))
    }
  }
  val notices = LocalNotices.current
  LaunchedEffect(entered, store) {
    val (zone, label) = entered ?: return@LaunchedEffect
    store.sync()
    // The trip arrives a moment later.
    val joined =
      withTimeoutOrNull(20_000) {
        store.content.mapNotNull { all -> all.records.find { it.zoneId == zone && it.type == trip.directory } }.first()
      }
    notices.show(speech.t("join.welcome", "label" to label))
    if (joined != null) {
      map = false
      part = null
      open = joined.id
    }
    onEntered()
  }
  DisposableEffect(store) {
    // It comes from the thread that syncs.
    val screen = Handler(Looper.getMainLooper())
    store.onLost = { records ->
      records.find { it.type == trip.directory }?.let { header ->
        screen.post {
          if (open == header.id) {
            map = false
            part = null
            open = null
          }
          notices.show(speech.t("trip.gone", "title" to header.payload["title"].text.orEmpty()))
        }
      }
    }
    onDispose { store.onLost = null }
  }
  // The trip under way, while something is added to it from the first page.
  var adding by remember { mutableStateOf<String?>(null) }
  var starting by remember { mutableStateOf(false) }
  // What was in either form when it was closed by mistake.
  var again by remember { mutableStateOf<TripSheet?>(null) }
  var begun by remember { mutableStateOf<TripDraft?>(null) }
  var pasted by remember { mutableStateOf<String?>(null) }
  var settings by rememberSaveable { mutableStateOf(false) }
  val home = homeCurrency()
  val calm = Tupa.reduceMotion
  val length = if (calm) 120 else GROW
  val change = fadeIn(tween(length * 2 / 3, easing = Smooth)) togetherWith fadeOut(tween(length, easing = Smooth))

  CompositionLocalProvider(
    LocalFormats provides remember(speech) { Formats(speech.days) },
    LocalOpenLink provides { pasted = it },
  ) {
    SharedTransitionLayout {
      CompositionLocalProvider(LocalShared provides this.takeUnless { calm }) {
        NavDisplay(
          backStack = pages,
          onBack = { if (map) map = false else if (part != null) part = null else open = null },
          transitionSpec = { change },
          popTransitionSpec = { change },
          predictivePopTransitionSpec = { change },
          entryProvider =
            entryProvider {
              entry<HomeKey> {
                Home(
                  trips,
                  plan = { TripPlan.of(it.id, content.records, now, viewer) },
                  sync = content.sync,
                  now = now,
                  onSettings = { settings = true },
                  onOpen = { open = it.id },
                  onAdd = {
                    adding = trips.find { it.phase is Phase.Now && !it.readOnly }?.id
                    starting = adding == null
                  },
                )
                adding?.let { id ->
                  val plan = TripPlan.of(id, content.records, now, viewer)
                  TripSheets(
                    plan ?: return@let,
                    store,
                    again ?: TripSheet.Add(plan.openingDay(now), isHome = true),
                    onNewTrip = { said ->
                      begun =
                        said?.let {
                          TripDraft(home = home, query = it.place, start = it.startDay, end = it.endDay)
                        }
                      starting = true
                    },
                    others =
                      OtherTrips(trips) { trip, sheet ->
                        again = sheet
                        adding = trip.id
                      },
                  ) {
                    again = it
                    adding = if (it == null) null else id
                  }
                }
                if (starting) {
                  TripForm(
                    null,
                    store,
                    onClosed = { left ->
                      starting = false
                      begun = null
                      if (left != null) {
                        notices.show(speech.t("common.unsaved"), speech.t("common.undo")) {
                          begun = left
                          starting = true
                        }
                      }
                    },
                    left = begun,
                    onMade = { open = it },
                  )
                }
              }
              entry<TripKey> { key ->
                val plan =
                  remember(content.records, viewer, now) {
                    TripPlan.of(key.id, content.records, now, viewer)
                  }
                // Someone may delete it on another device.
                if (plan == null) MissingTrip { open = null }
                else TripPage(plan, store, content.sync, now, { open = null }, { part = it }, { open = it }) { map = true }
              }
              entry<MapKey> { (id) ->
                val plan =
                  remember(content.records, viewer, now) {
                    TripPlan.of(id, content.records, now, viewer)
                  }
                if (plan != null) MapPage(plan, store, now) { map = false }
                else
                  MissingTrip {
                    map = false
                    open = null
                  }
              }
              entry<PartKey> { (id, page) ->
                val plan =
                  remember(content.records, viewer, now) {
                    TripPlan.of(id, content.records, now, viewer)
                  }
                if (plan == null) {
                  MissingTrip {
                    part = null
                    open = null
                  }
                } else PartPage(plan, page, store, content.sync, now) { part = null }
              }
            },
        )
      }
    }
    (link ?: pasted)?.let { address ->
      ImportSheet(
        address,
        trips,
        store,
        {
          pasted = null
          onLinkDone()
        },
      ) { id, page ->
        map = false
        part = page
        open = id
      }
    }
    if (settings) SettingsSheet(more = { SightsCard() }, readsSentences = true) { settings = false }
  }
}

/**
 * The way of a photo between a card and the page it opens. Both draw the same photo, so one grows out
 * of the other, and its shade changes on the way instead of all at once.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
class Journey
internal constructor(
  private val shared: SharedTransitionScope?,
  private val screen: AnimatedVisibilityScope,
  private val photo: SharedTransitionScope.SharedContentState?,
  /** 1 while this side stands still, 0 where the other side has the photo. */
  private val here: State<Float>,
) {
  /** For the photo itself, with its shade in it. */
  @Composable
  fun photo(radius: Dp): Modifier {
    if (shared == null || photo == null) return Modifier
    return with(shared) {
      Modifier.sharedElement(
        photo,
        screen,
        boundsTransform = { _, _ -> tween(GROW, easing = Smooth) },
        clipInOverlayDuringTransition = OverlayClip(RoundedCornerShape(radius)),
      )
    }
  }

  /** For the words on the photo. They stay above it, leave first and come last. */
  @Composable
  fun words(): Modifier {
    if (shared == null || photo == null) return Modifier
    return with(shared) {
      Modifier.renderInSharedTransitionScopeOverlay(
          zIndexInOverlay = 1f,
          renderInOverlay = { isTransitionActive && photo.isMatchFound },
        )
        .graphicsLayer {
          alpha = if (photo.isMatchFound) ((here.value - 0.5f) * 2).coerceIn(0f, 1f) else 1f
        }
    }
  }

  /** The shade of this side, or on the way there from the other. */
  fun Modifier.shade(own: Shade, other: Shade, color: Color): Modifier = drawBehind {
    val along = if (photo?.isMatchFound == true) here.value else 1f
    fun mix(from: Float, to: Float) = from + (to - from) * along
    drawRect(
      Brush.verticalGradient(
        *Array(own.stops.size) {
          mix(other.stops[it].first, own.stops[it].first) to
            color.copy(alpha = mix(other.stops[it].second, own.stops[it].second))
        }
      )
    )
  }
}

/** Where a photo is darker and how much, from top to bottom, so that light words can be read. */
class Shade(vararg val stops: Pair<Float, Float>) {
  companion object {
    val None = Shade(0f to 0f, 0.2f to 0f, 0.32f to 0f, 0.66f to 0f, 1f to 0f)
    val Card = Shade(0f to 0.34f, 0.2f to 0.13f, 0.32f to 0f, 0.66f to 0.62f, 1f to 0.76f)
    // The name stands at the top and the greeting below it, also over a pale sky.
    val Page = Shade(0f to 0.6f, 0.2f to 0.5f, 0.36f to 0.42f, 0.52f to 0.55f, 1f to 0.72f)
  }
}

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun rememberJourney(trip: String): Journey {
  val shared = LocalShared.current
  val screen = LocalNavAnimatedContentScope.current
  val photo = shared?.run { rememberSharedContentState("photo/$trip") }
  val here =
    screen.transition.animateFloat({ tween(GROW, easing = Smooth) }, "photo") {
      if (it == EnterExitState.Visible) 1f else 0f
    }
  return remember(shared, screen, photo, here) { Journey(shared, screen, photo, here) }
}
