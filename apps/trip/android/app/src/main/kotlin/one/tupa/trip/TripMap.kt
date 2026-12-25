package one.tupa.trip.app

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.time.Instant
import java.time.LocalDate
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay
import one.tupa.app.LocalNotices
import one.tupa.app.LocalOpen
import one.tupa.app.SystemBars
import one.tupa.design.Icon
import one.tupa.design.NoticeBar
import one.tupa.design.OffPhoto
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.map.MapState
import one.tupa.map.TupaMap
import one.tupa.map.mapPicture
import one.tupa.records.RecordStore
import one.tupa.time.clock
import one.tupa.trip.Idea
import one.tupa.trip.MapLinks
import one.tupa.trip.Phase
import one.tupa.trip.Placed
import one.tupa.trip.Stop
import one.tupa.trip.TripPlaces
import one.tupa.trip.TripPlan
import one.tupa.trip.areas
import one.tupa.trip.places
import one.tupa.trip.unplaced
import one.tupa.world.MapCamera
import one.tupa.world.MapGroup
import one.tupa.world.MapRank
import one.tupa.world.MapRoom
import one.tupa.world.Point
import one.tupa.world.gather
import one.tupa.world.nearby

/** What a map of this trip can show. It looks for the plans that have only a name. */
@Composable
private fun placesOf(plan: TripPlan, ideas: Boolean = false): TripPlaces {
  val open = LocalOpen.current
  val language = LocalFormats.current.t.language
  val spots = open.world.spots
  val missing =
    remember(plan, ideas) {
      val thoughts = if (ideas) plan.ideas.mapNotNull { it.unplaced } else emptyList()
      (plan.stops.mapNotNull { it.unplaced } + thoughts).distinct()
    }
  val areas = remember(plan) { plan.trip.areas }
  val owner = LocalLifecycleOwner.current
  if (!open.isDemo) {
    LaunchedEffect(spots, missing, areas, language) {
      owner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
        // Without a connection now, perhaps with one in a minute.
        while (!spots.find(missing, areas, language)) delay(1.minutes)
      }
    }
  }
  val known by spots.known.collectAsState()
  return remember(plan, known, open.isDemo) { plan.places(known, open.isDemo) }
}

/** At least so much of the world is in a small map, in meters: a part of a town, or all of it. */
private const val STREETS = 1500.0
private const val TOWN = 12_000.0

/**
 * Where the trip goes: a still map with every place on it, and the way through each day. A tap makes
 * it a map to move around in. It is always there, also when no place is known yet.
 */
@Composable
fun MapCard(plan: TripPlan, modifier: Modifier = Modifier, onOpen: () -> Unit) {
  // A trip that says nothing about where it goes has no map.
  if (plan.trip.destinations.isEmpty() && plan.stops.isEmpty()) return
  val t = LocalFormats.current.t
  val places = placesOf(plan)
  val known = places.placed.isNotEmpty() || places.center != null
  val isDemo = LocalOpen.current.isDemo
  // Nobody could say where any of it is, so there is no map to draw.
  var nowhere by remember { mutableStateOf(false) }
  LaunchedEffect(known) {
    // A place may still be on its way.
    if (!known && !isDemo) delay(4.seconds)
    nowhere = !known
  }
  val label =
    when {
      places.placed.isNotEmpty() -> t("trip.places", "count" to places.placed.size)
      places.lost.isEmpty() -> t("trip.map")
      else -> t("trip.unplaced", "count" to places.lost.size)
    }
  val name = t("trip.map")
  // Paper by day, also between dark cards. At night it would dazzle.
  OffPhoto {
    val colors = Tupa.colors
    Box(
      modifier
        .fillMaxWidth()
        .pressable(onClick = onOpen)
        .clip(RoundedCornerShape(TupaTokens.Radius.Card))
        .background(colors.mapPaper)
        .semantics(mergeDescendants = true) { contentDescription = name }
    ) {
      if (nowhere) {
        Row(Modifier.padding(18.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
          Icon(TupaIcon.Pin)
          Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(label, style = tupaText(16, 600))
            if (places.lost.isNotEmpty() && !plan.trip.readOnly) {
              Text(t("trip.unplacedBody"), style = tupaText(14, color = colors.muted))
            }
          }
        }
        return@Box
      }
      StillMap(places, Modifier.fillMaxWidth().aspectRatio(1 / 0.62f))
      Row(
        Modifier.padding(14.dp)
          .background(colors.mapPanel, CircleShape)
          .padding(start = 11.dp, end = 14.dp, top = 8.dp, bottom = 8.dp),
        Arrangement.spacedBy(6.dp),
        Alignment.CenterVertically,
      ) {
        Icon(TupaIcon.Pin, size = 17.dp)
        Text(label, style = tupaText(14, 600))
      }
      Text(
        "© OpenStreetMap",
        Modifier.align(Alignment.BottomEnd)
          .padding(end = 14.dp, bottom = 8.dp)
          .background(colors.mapPaper.copy(alpha = 0.7f), CircleShape)
          .padding(horizontal = 7.dp, vertical = 2.dp),
        style = tupaText(11, color = colors.muted),
      )
    }
  }
}

/** One picture instead of a live map, so the page scrolls as smoothly as without it. */
@Composable
private fun StillMap(places: TripPlaces, modifier: Modifier) {
  val language = LocalFormats.current.t.language
  val density = LocalDensity.current.density
  BoxWithConstraints(modifier) {
    val (width, height) = maxWidth.value to maxHeight.value
    val camera =
      remember(places, width, height) {
        val points = nearby(places.placed) { it.point }.map { it.point }
        // The signs stay below the label.
        MapCamera.around(
          points.ifEmpty { listOfNotNull(places.center) },
          width,
          height,
          MapRoom(40f, 88f, 40f, 34f),
          if (points.isEmpty()) TOWN else STREETS,
        )
      } ?: return@BoxWithConstraints
    val picture = mapPicture(camera, width, height, density, language)
    // It is as light as the paper, so that the map only gains its lines.
    Crossfade(picture, animationSpec = tween(300), label = "map") {
      if (it != null) Image(it, null, Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds)
    }
    // The signs need no connection.
    val calm = Tupa.reduceMotion
    val walked = remember { Animatable(if (calm) 1f else 0f) }
    LaunchedEffect(Unit) { walked.animateTo(1f, tween(1400, 700)) }
    Ways(places.ways(), camera, walked::value)
    val groups =
      remember(places, camera) {
        gather(
          places.placed.mapNotNull {
            val spot = camera.spot(it.point, width, height)
            Triple(it, spot, MapRank.Usual).takeIf { spot.x in 0f..width && spot.y in 0f..height }
          }
        )
      }
    for (group in groups) MapSign(group, false, Modifier.above(group))
  }
}

/** The way from place to place, as far as [walked]. */
@Composable
private fun Ways(ways: List<List<Point>>, camera: MapCamera, walked: () -> Float) {
  val color = Tupa.colors.mapSign
  Canvas(Modifier.fillMaxSize()) {
    for (way in ways) {
      val path = Path()
      way.forEachIndexed { index, point ->
        val spot = camera.spot(point, size.width / density, size.height / density)
        val (x, y) = spot.x.dp.toPx() to spot.y.dp.toPx()
        if (index == 0) path.moveTo(x, y) else path.lineTo(x, y)
      }
      val part = Path()
      val measure = PathMeasure().apply { setPath(path, false) }
      measure.getSegment(0f, measure.length * walked(), part)
      val dots = PathEffect.dashPathEffect(floatArrayOf(0.01f, 6.6.dp.toPx()))
      drawPath(part, color, style = Stroke(3.dp.toPx(), cap = StrokeCap.Round, pathEffect = dots))
    }
  }
}

private val SignWidth = 44.dp
private val SignHeight = 50.dp

/** It stands above its point, so that the name of the town stays readable. */
private fun Modifier.above(group: MapGroup<*>) =
  offset(group.at.x.dp - SignWidth / 2, group.at.y.dp - SignHeight + 4.dp)

/** What kind of plan is there, or how many. */
@Composable
private fun MapSign(group: MapGroup<Placed>, chosen: Boolean, modifier: Modifier) {
  val colors = Tupa.colors
  val quiet = group.rank == MapRank.Quiet
  val size by
    animateFloatAsState(
      if (chosen) 1.28f else if (quiet) 0.72f else 1f,
      TupaTokens.Motion.lift(),
      label = "sign",
    )
  val shape = CircleShape
  // It belongs to the map, which does not grow with the text of the phone.
  CompositionLocalProvider(
    LocalDensity provides Density(LocalDensity.current.density, 1f)
  ) {
    Column(
      modifier.size(SignWidth, SignHeight),
      Arrangement.spacedBy(3.dp, Alignment.Bottom),
      Alignment.CenterHorizontally,
    ) {
      Box(
        Modifier.graphicsLayer {
            scaleX = size
            scaleY = size
            transformOrigin = TransformOrigin(0.5f, 1f)
          }
          .shadow(4.dp, shape, ambientColor = colors.shade, spotColor = colors.shade)
          .size(34.dp)
          .background(if (chosen) colors.lit else if (quiet) colors.mapQuiet else colors.mapSign, shape)
          .border(2.dp, colors.mapPanel, shape),
        Alignment.Center,
      ) {
        val color = if (chosen) TupaTokens.ColorValue.OnLit.light else colors.onMapSign
        if (group.places.size == 1 || chosen) {
          val first = group.places[0]
          // Among the plans of a day an idea has to look like something else.
          val icon = if (first.isIdea && quiet) TupaIcon.Idea else first.stop.kind.icon
          Icon(icon, size = 19.dp, color = color)
        } else Text("${group.places.size}", style = tupaText(15, 700, color, digits = true))
      }
      Box(
        Modifier.background(colors.mapPanel, shape)
          .padding(2.dp)
          .size(7.dp)
          .background(if (quiet) colors.mapQuiet else colors.mapSign, shape)
      )
    }
  }
}

/** What lies over the whole map at its top and bottom. */
private val pageRoom = MapRoom(56f, 190f, 56f, 230f)

/** The whole map. A day shows its own way, and its plans pass by below. */
@Composable
fun MapPage(plan: TripPlan, store: RecordStore, now: Instant, onBack: () -> Unit) {
  val t = LocalFormats.current.t
  val places = placesOf(plan, ideas = true)
  val map = remember { MapState() }
  var day by rememberSaveable {
    // During the trip, today matters most.
    val today = plan.openingDay(now).takeIf { plan.trip.phase is Phase.Now }
    mutableStateOf(today?.takeIf { places.placed.any { place -> place.stop.day == it } })
  }
  /** Only what has no day yet. */
  var onlyIdeas by rememberSaveable { mutableStateOf(false) }
  // Someone who opens it on the way wants the next place, not the first one of the morning.
  val next = remember {
    plan.next
      ?.takeIf { stop -> plan.trip.phase is Phase.Now && stop.day == day && places.placed.any { it.stop.id == stop.id } }
      ?.id
  }
  var chosen by rememberSaveable { mutableStateOf(next) }
  var sheet by remember { mutableStateOf<TripSheet?>(null) }
  val placed = if (onlyIdeas) places.ideas else places.placed.filter { day == null || it.day == day }
  // An idea that was pressed has its card beside those of the day.
  val shown = if (onlyIdeas) placed else placed + places.ideas.filter { it.stop.id == chosen }
  val lost = if (onlyIdeas) emptyList() else places.lost.filter { day == null || it.day == day }
  val row = rememberLazyListState()
  SystemBars(light = Tupa.colors.isDark)

  BoxWithConstraints(Modifier.fillMaxSize().background(Tupa.colors.mapPaper)) {
    val (width, height) = maxWidth.value to maxHeight.value
    fun look(at: List<Placed>, or: Point? = places.center) {
      val points = nearby(at) { it.point }.map { it.point }
      val camera =
        if (points.isEmpty()) or?.let { MapCamera.around(listOf(it), width, height, pageRoom, TOWN) }
        else MapCamera.around(points, width, height, pageRoom, STREETS / 2)
      // Nobody knows where it is, so it could be anywhere.
      map.show(camera ?: MapCamera.of(Point(20.0, 20.0), 1.0))
    }
    // A place that was just found should be seen, unless someone looks at something.
    LaunchedEffect(places, day, onlyIdeas, width, height) {
      if (chosen == null || chosen == next || map.camera == null) look(shown.ifEmpty { places.placed })
    }
    TupaMap(map, t.language, Modifier.fillMaxSize().clearAndSetSemantics {}) { chosen = null }
    map.camera?.let { camera ->
      Ways(if (onlyIdeas) emptyList() else places.ways(day), camera) { 1f }
      val groups =
        gather(
          (places.placed + places.ideas).map {
            val rank =
              when {
                it.stop.id == chosen -> MapRank.Chosen
                it.isIdea == onlyIdeas && (onlyIdeas || day == null || it.day == day) -> MapRank.Usual
                else -> MapRank.Quiet
              }
            Triple(it, camera.spot(it.point, width, height), rank)
          }
        )
      for (group in groups) {
        val first = group.places[0].stop
        val isChosen = first.id == chosen
        val name =
          if (group.places.size == 1) first.title
          else t("trip.places", "count" to group.places.size)
        key(first.id) {
          MapSign(
            group,
            isChosen,
            Modifier.above(group)
              .zIndex(if (isChosen) 2f else if (group.rank == MapRank.Quiet) 0f else 1f)
              .clickable(interactionSource = null, indication = null, role = Role.Button) {
                val start = group.places[0].point
                val next =
                  when {
                    // They come apart first.
                    !isChosen && group.places.any { it.point.kilometers(start) > 0.04 } -> {
                      look(group.places)
                      return@clickable
                    }
                    // Several share one address, so each press takes the next.
                    isChosen -> group.places.getOrNull(1) ?: return@clickable
                    else -> group.places[0]
                  }
                if (!next.isIdea) {
                  if (onlyIdeas || day != null) day = next.day
                  onlyIdeas = false
                }
                chosen = next.stop.id
              }
              .semantics { contentDescription = name },
          )
        }
      }
    }
    // The row follows what was chosen on the map, and begins again with each day.
    LaunchedEffect(chosen, day, onlyIdeas) {
      val index = shown.indexOfFirst { it.stop.id == chosen }
      if (index >= 0) row.animateScrollToItem(index) else if (chosen == null) row.scrollToItem(0)
    }
    Top(plan, places, day, onlyIdeas, onBack) { to, ideas ->
      chosen = null
      day = to
      onlyIdeas = ideas
    }
    Bottom(plan, shown, lost, places.lostIdeas.takeIf { onlyIdeas }.orEmpty(), day, chosen, row, { sheet = it }) {
      chosen = it.stop.id
      look(listOf(it))
    }
    NoticeBar(LocalNotices.current)
  }
  TripSheets(plan, store, sheet) { sheet = it }
}

/** The way back, and the days. */
@Composable
private fun BoxScope.Top(
  plan: TripPlan,
  places: TripPlaces,
  day: LocalDate?,
  onlyIdeas: Boolean,
  onBack: () -> Unit,
  onDay: (day: LocalDate?, onlyIdeas: Boolean) -> Unit,
) {
  val formats = LocalFormats.current
  val colors = Tupa.colors
  Row(
    Modifier.align(Alignment.TopCenter)
      .fillMaxWidth()
      .statusBarsPadding()
      .padding(horizontal = 16.dp, vertical = 6.dp),
    Arrangement.spacedBy(10.dp),
    Alignment.CenterVertically,
  ) {
    val panel =
      Modifier.shadow(10.dp, CircleShape, ambientColor = colors.shade, spotColor = colors.shade)
        .background(colors.mapPanel, CircleShape)
    Box(Modifier.pressable(depth = 0.92f, onClick = onBack).then(panel).size(52.dp), Alignment.Center) {
      Icon(TupaIcon.Left, label = formats.t("trip.backToPlan"))
    }
    if (plan.days.size < 2) return@Row
    val scroll = rememberScrollState()
    val density = LocalDensity.current
    LaunchedEffect(day) {
      val index = plan.days.indexOfFirst { it.day == day } + if (plan.ideas.isEmpty()) 1 else 2
      // The chosen day comes to the middle.
      scroll.animateScrollTo(with(density) { (index * 48 - 100).coerceAtLeast(0).dp.roundToPx() })
    }
    Row(panel.clip(CircleShape).horizontalScroll(scroll).padding(4.dp)) {
      Choice(day == null && !onlyIdeas, false, formats.t("trip.allDays"), { onDay(null, false) }) {
        Text(formats.t("trip.allDays"), Modifier.padding(horizontal = 8.dp), style = tupaText(15, 600))
      }
      if (plan.ideas.isNotEmpty()) {
        Choice(onlyIdeas, false, formats.t("trip.ideas"), { onDay(null, true) }) {
          Text(formats.t("trip.ideas"), Modifier.padding(horizontal = 8.dp), style = tupaText(15, 600))
        }
      }
      for (date in plan.days) {
        val empty = places.placed.none { it.stop.day == date.day }
        Choice(day == date.day, empty, formats.days.long(date.day), { onDay(date.day, false) }) {
          Text(formats.days.weekday(date.day), style = tupaText(12, 600), softWrap = false)
          Text("${date.day.dayOfMonth}", style = tupaText(17, 700, digits = true))
        }
      }
    }
  }
}

@Composable
private fun Choice(
  on: Boolean,
  empty: Boolean,
  label: String,
  onChoose: () -> Unit,
  content: @Composable () -> Unit,
) {
  val colors = Tupa.colors
  val ink = if (on) colors.onInk else if (empty) colors.muted else colors.ink
  CompositionLocalProvider(
    LocalContentColor provides ink
  ) {
    Column(
      Modifier.clip(CircleShape)
        .background(if (on) colors.ink else colors.ink.copy(alpha = 0f))
        .selectable(on, interactionSource = null, indication = null, role = Role.Tab, onClick = onChoose)
        .semantics(mergeDescendants = true) { contentDescription = label }
        .widthIn(min = 46.dp)
        .heightIn(min = 46.dp)
        .padding(horizontal = 4.dp),
      Arrangement.Center,
      Alignment.CenterHorizontally,
    ) {
      content()
    }
  }
}

/** The plans of the day, and those that nobody could find. */
@Composable
private fun BoxScope.Bottom(
  plan: TripPlan,
  shown: List<Placed>,
  lost: List<Stop>,
  lostIdeas: List<Idea>,
  day: LocalDate?,
  chosen: String?,
  row: LazyListState,
  onSheet: (TripSheet) -> Unit,
  onChoose: (Placed) -> Unit,
) {
  val colors = Tupa.colors
  Column(
    Modifier.align(Alignment.BottomCenter).fillMaxWidth().navigationBarsPadding().padding(bottom = 6.dp),
    Arrangement.spacedBy(2.dp),
    Alignment.CenterHorizontally,
  ) {
    LazyRow(
      Modifier.fillMaxWidth(),
      row,
      PaddingValues(horizontal = 16.dp, vertical = 12.dp),
      horizontalArrangement = Arrangement.spacedBy(10.dp),
      verticalAlignment = Alignment.Bottom,
      flingBehavior = rememberSnapFlingBehavior(row),
    ) {
      itemsIndexed(shown, key = { _, it -> it.stop.id }) { _, place ->
        PlaceCard(plan, place, day == null, chosen == place.stop.id) {
          // The first press shows where it is, the next one opens it.
          when {
            chosen != place.stop.id -> onChoose(place)
            !place.isIdea -> onSheet(TripSheet.View(place.stop.id))
            !plan.trip.readOnly -> onSheet(TripSheet.EditIdea(place.stop.id))
          }
        }
      }
      if (lost.isNotEmpty()) {
        item(key = "lost") {
          LostCard("trip.unplaced", plan.trip.readOnly, lost.map { it.id to it.title }) {
            onSheet(if (plan.trip.readOnly) TripSheet.View(it) else TripSheet.EditStop(it))
          }
        }
      }
      if (lostIdeas.isNotEmpty()) {
        item(key = "lostIdeas") {
          LostCard("trip.unplacedIdeas", plan.trip.readOnly, lostIdeas.map { it.id to it.name }) {
            if (!plan.trip.readOnly) onSheet(TripSheet.EditIdea(it))
          }
        }
      }
    }
    val credit = buildAnnotatedString {
      withLink(LinkAnnotation.Url("https://openfreemap.org")) { append("OpenFreeMap") }
      append(" ")
      withLink(LinkAnnotation.Url("https://www.openmaptiles.org")) { append("© OpenMapTiles") }
      append(" ")
      withLink(LinkAnnotation.Url("https://www.openstreetmap.org/copyright")) { append("© OpenStreetMap") }
    }
    Text(
      credit,
      Modifier.background(colors.mapPaper.copy(alpha = 0.7f), CircleShape)
        .padding(horizontal = 8.dp, vertical = 2.dp),
      style = tupaText(11, color = colors.muted),
    )
  }
}

private val cardShape = RoundedCornerShape(28.dp)

@Composable
private fun Modifier.floats(): Modifier =
  shadow(10.dp, cardShape, ambientColor = Tupa.colors.shade, spotColor = Tupa.colors.shade)
    .background(Tupa.colors.mapPanel, cardShape)

@Composable
private fun PlaceCard(
  plan: TripPlan,
  place: Placed,
  saysDay: Boolean,
  chosen: Boolean,
  onPress: () -> Unit,
) {
  val formats = LocalFormats.current
  val links = LocalUriHandler.current
  val stop = place.stop
  val edge by animateFloatAsState(if (chosen) 1f else 0f, tween(200), label = "edge")
  val lit = Tupa.colors.lit
  Row(
    Modifier.pressable(onClick = onPress)
      .floats()
      .border(2.5.dp, lit.copy(alpha = edge), cardShape)
      .width(304.dp)
      .heightIn(min = 84.dp)
      .padding(14.dp),
    Arrangement.spacedBy(12.dp),
    Alignment.CenterVertically,
  ) {
    KindMark(stop.kind, 46.dp)
    Column(Modifier.weight(1f)) {
      val time =
        if (stop.anytime) formats.t("trip.anytime")
        else formats.days.clock(stop.start.clock(stop.timeZone))
      Text(stop.title, style = tupaText(16, 600))
      Text(
        when {
          place.isIdea -> stop.notes?.lineSequence()?.first() ?: formats.t("trip.ideas")
          saysDay -> formats.days.short(stop.day) + " · " + time
          else -> time
        },
        maxLines = if (place.isIdea) 1 else Int.MAX_VALUE,
        overflow = TextOverflow.Ellipsis,
        style = tupaText(14, color = Tupa.colors.muted, digits = true),
      )
    }
    val near = plan.trip.destinations.firstOrNull()?.name
    Box(
      Modifier.pressable(depth = 0.92f) { links.openUri(MapLinks(stop, near).google) }
        .size(46.dp)
        .background(Tupa.colors.field, CircleShape),
      Alignment.Center,
    ) {
      Icon(TupaIcon.Directions, size = 22.dp, label = formats.t("stop.directions", "title" to stop.title))
    }
  }
}

@Composable
private fun LostCard(
  title: String,
  readOnly: Boolean,
  /** The id and the name of each. */
  lost: List<Pair<String, String>>,
  onOpen: (String) -> Unit,
) {
  val t = LocalFormats.current.t
  Column(
    Modifier.floats().width(304.dp).padding(vertical = 16.dp),
    Arrangement.spacedBy(4.dp),
  ) {
    val side = Modifier.padding(horizontal = 16.dp)
    Text(t(title, "count" to lost.size), side, style = tupaText(16, 600))
    if (!readOnly) {
      Text(t("trip.unplacedBody"), side, style = tupaText(14, color = Tupa.colors.muted))
    }
    Row(
      Modifier.padding(top = 6.dp).horizontalScroll(rememberScrollState()).then(side),
      Arrangement.spacedBy(8.dp),
    ) {
      for ((id, name) in lost) {
        Box(
          Modifier.pressable { onOpen(id) }
            .background(Tupa.colors.field, CircleShape)
            .heightIn(min = 44.dp)
            .padding(horizontal = 15.dp),
          Alignment.Center,
        ) {
          Text(name, style = tupaText(15, 600), softWrap = false)
        }
      }
    }
  }
}
