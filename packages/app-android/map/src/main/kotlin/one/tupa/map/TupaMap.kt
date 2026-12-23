package one.tupa.map

import android.content.Context
import android.view.View
import android.view.ViewGroup
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlin.coroutines.resume
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import one.tupa.design.Tupa
import one.tupa.world.MapCamera
import one.tupa.world.Point
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapLibreMapOptions
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style
import org.maplibre.android.snapshotter.MapSnapshotter

/** Whether this device has the engine. Without it a map is paper, and what lies on it still works. */
private val works: Boolean by lazy {
  try {
    System.loadLibrary("maplibre")
    true
  } catch (_: UnsatisfiedLinkError) {
    false
  }
}

private val MapCamera.position
  get() =
    CameraPosition.Builder()
      .target(LatLng(center.latitude, center.longitude))
      .zoom(zoom)
      .bearing(0.0)
      .tilt(0.0)
      .build()

/** Where a map looks. Fingers move it, and so does the app. */
@Stable
class MapState {
  /** Null until there is something to show. */
  var camera by mutableStateOf<MapCamera?>(null)
    internal set

  internal var target by mutableStateOf<MapCamera?>(null)

  fun show(next: MapCamera) {
    // The first look does not travel there.
    if (camera == null || !works) camera = next
    target = next
  }
}

/** A map in our colors to move around in. Put signs over it, at the places its camera says. */
@Composable
fun TupaMap(state: MapState, language: String, modifier: Modifier = Modifier, onTap: () -> Unit) {
  val tap by rememberUpdatedState(onTap)
  val paper = Tupa.colors.mapPaper
  if (!works) {
    Box(modifier.background(paper).pointerInput(Unit) { detectTapGestures { tap() } })
    return
  }
  val dark = Tupa.colors.isDark
  val calm = Tupa.reduceMotion
  val context = LocalContext.current
  // The view needs its first place before it is made.
  val first = state.camera ?: return Box(modifier.background(paper))
  var map by remember { mutableStateOf<MapLibreMap?>(null) }
  val view = remember {
    MapLibre.getInstance(context)
    val options =
      MapLibreMapOptions.createFromAttributes(context)
        .camera(first.position)
        .logoEnabled(false)
        // The app says whom to thank in its own words.
        .attributionEnabled(false)
        .compassEnabled(false)
        .rotateGesturesEnabled(false)
        .tiltGesturesEnabled(false)
        // It moves together with the page around it.
        .textureMode(true)
        .foregroundLoadColor(paper.toArgb())
    MapView(context, options).apply {
      // Else a screen reader says in English how to move it. The signs and cards above it have names.
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      layoutParams =
        ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
      getMapAsync { ready ->
        val moved = {
          val now = ready.cameraPosition
          now.target?.let { state.camera = MapCamera.of(Point(it.latitude, it.longitude), now.zoom) }
          Unit
        }
        ready.addOnCameraMoveListener(moved)
        ready.addOnCameraIdleListener(moved)
        ready.addOnMapClickListener {
          tap()
          true
        }
        map = ready
      }
    }
  }
  FollowLife(view)
  LaunchedEffect(map, dark, language) {
    val ready = map ?: return@LaunchedEffect
    val json = withContext(Dispatchers.Default) { mapStyle(context, dark, language) }
    ready.setStyle(Style.Builder().fromJson(json))
  }
  LaunchedEffect(map, state.target) {
    val (ready, next) = (map ?: return@LaunchedEffect) to (state.target ?: return@LaunchedEffect)
    val update = CameraUpdateFactory.newCameraPosition(next.position)
    if (calm) ready.moveCamera(update) else ready.animateCamera(update, 600)
  }
  AndroidView({ view }, modifier)
}

/** The engine draws only while someone looks. */
@Composable
private fun FollowLife(view: MapView) {
  val owner = LocalLifecycleOwner.current
  DisposableEffect(view, owner) {
    var reached = Lifecycle.State.INITIALIZED
    fun go(event: Lifecycle.Event) {
      when (event) {
        Lifecycle.Event.ON_CREATE -> view.onCreate(null)
        Lifecycle.Event.ON_START -> view.onStart()
        Lifecycle.Event.ON_RESUME -> view.onResume()
        Lifecycle.Event.ON_PAUSE -> view.onPause()
        Lifecycle.Event.ON_STOP -> view.onStop()
        Lifecycle.Event.ON_DESTROY -> view.onDestroy()
        else -> return
      }
      reached = event.targetState
    }
    // It hears of every step up to now at once.
    val observer = LifecycleEventObserver { _, event -> go(event) }
    owner.lifecycle.addObserver(observer)
    onDispose {
      owner.lifecycle.removeObserver(observer)
      while (reached > Lifecycle.State.DESTROYED && reached != Lifecycle.State.INITIALIZED) {
        go(Lifecycle.Event.downFrom(reached) ?: break)
      }
    }
  }
}

/** Pictures of this app run. A page that opens again has its map at once. */
private val drawn =
  object : LinkedHashMap<List<Any>, ImageBitmap>(8, 0.75f, true) {
    override fun removeEldestEntry(eldest: Map.Entry<List<Any>, ImageBitmap>?) = size > 8
  }

/**
 * One picture of a map, so that a page scrolls as smoothly as without it. Null until it is drawn,
 * and without a connection, unless the phone has seen this part before. [width] and [height] are in
 * dp.
 */
@Composable
fun mapPicture(camera: MapCamera?, width: Float, height: Float, density: Float, language: String): ImageBitmap? {
  val context = LocalContext.current.applicationContext
  val dark = Tupa.colors.isDark
  val key = listOf(camera ?: return null, width, height, density, dark, language)
  var picture by remember(key) { mutableStateOf(drawn[key]) }
  LaunchedEffect(key) {
    if (picture != null || !works) return@LaunchedEffect
    val style = withContext(Dispatchers.Default) { mapStyle(context, dark, language) }
    picture = draw(context, camera, width, height, density, style)?.also { drawn[key] = it }
  }
  return picture
}

private suspend fun draw(
  context: Context,
  camera: MapCamera,
  width: Float,
  height: Float,
  density: Float,
  style: String,
): ImageBitmap? {
  MapLibre.getInstance(context)
  val options =
    MapSnapshotter.Options(width.roundToInt(), height.roundToInt())
      .withPixelRatio(density)
      .withStyleBuilder(Style.Builder().fromJson(style))
      .withCameraPosition(camera.position)
      .withLogo(false)
      .withAttribution(false)
  val snapshotter = MapSnapshotter(context, options)
  return suspendCancellableCoroutine { done ->
    done.invokeOnCancellation { snapshotter.cancel() }
    snapshotter.start({ done.resume(it.bitmap.asImageBitmap()) }, { if (done.isActive) done.resume(null) })
  }
}
