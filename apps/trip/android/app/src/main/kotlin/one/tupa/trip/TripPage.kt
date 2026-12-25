package one.tupa.trip.app

import android.content.ClipData
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import kotlin.math.ceil
import kotlin.math.log2
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import one.tupa.app.Degrees
import one.tupa.app.Faces
import one.tupa.app.Living
import one.tupa.app.LocalNotices
import one.tupa.app.LocalOpen
import one.tupa.app.Move
import one.tupa.app.PhotoCredit
import one.tupa.app.Sentence
import one.tupa.app.SyncNote
import one.tupa.app.SystemBars
import one.tupa.app.degrees
import one.tupa.app.skyOf
import one.tupa.design.Card
import one.tupa.design.DockRoom
import one.tupa.design.FormGroup
import one.tupa.design.Icon
import one.tupa.design.NoticeBar
import one.tupa.design.OnPhoto
import one.tupa.design.Plus
import one.tupa.design.PrimaryButton
import one.tupa.design.QuietButton
import one.tupa.design.RoundButton
import one.tupa.design.Sheet
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.arrives
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.records.SyncState
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.time.daysUntil
import one.tupa.trip.papersOf
import one.tupa.trip.AddKind
import one.tupa.trip.Formats
import one.tupa.trip.MapLinks
import one.tupa.trip.Phase
import one.tupa.trip.Stop
import one.tupa.trip.StopKind
import one.tupa.trip.StopStatus
import one.tupa.trip.TripPlan
import one.tupa.trip.areas
import one.tupa.trip.cameFrom
import one.tupa.trip.freeEvening
import one.tupa.trip.onFoot
import one.tupa.trip.pauses
import one.tupa.trip.point
import one.tupa.trip.unplaced
import one.tupa.trip.brief
import one.tupa.trip.expenseOf
import one.tupa.trip.citiesOn
import one.tupa.trip.whereabouts
import one.tupa.world.WorldWeather
import one.tupa.world.WorldWeatherDays

/** The columns of a day: times, the marks on a line, and the names, like the board of a station. */
private object Board {
  val Mark = 40.dp
  val Gap = 10.dp
}

/** The column of the times, which is wider where they say which half of the day they mean. */
private val LocalTimeWidth = staticCompositionLocalOf { 50.dp }

@Composable
private fun timeWidth(): Dp {
  val formats = LocalFormats.current
  if (!formats.days.halfDays) return 50.dp
  val measurer = rememberTextMeasurer()
  val style = tupaText(16, 700, digits = true)
  // The longest times of the language, such as "12:00 p. m.".
  val widest =
    listOf(10, 12, 22).maxOf { hour ->
      measurer.measure(boardTime(formats.days.clock(LocalTime.of(hour, 0))), style, softWrap = false).size.width
    }
  return with(LocalDensity.current) { widest.toDp() } + 1.dp
}

/** A time on the board. The half of the day is small print beside it, before or after as the language has it. */
@Composable
private fun boardTime(text: String): AnnotatedString {
  val small = tupaText(12, 600, Tupa.colors.muted).toSpanStyle()
  val time = Regex("""\d{1,2}(?:[:.]\d{2})?""").find(text)?.range ?: text.indices
  return buildAnnotatedString {
    withStyle(small) { append(text.substring(0, time.first)) }
    append(text.substring(time))
    withStyle(small) { append(text.substring(time.last + 1)) }
  }
}

/** Keeps the names of a day in line where no time stands. */
@Composable
private fun NoTime() {
  if (!Tupa.largeText) Spacer(Modifier.width(LocalTimeWidth.current))
}

/** The plan that was just added or moved. The page goes there, as on the web and on the iPhone. */
private class Shown {
  var id by mutableStateOf<String?>(null)
  var place: LayoutCoordinates? = null

  fun says(stops: List<Stop>) = stops.any { it.id == id }
}

private val LocalShown = staticCompositionLocalOf { Shown() }

/** Brings that plan to the middle of the screen, unless it is in full view already. */
@Composable
private fun rememberShown(plan: TripPlan, scroll: ScrollState, sheet: TripSheet?): Shown {
  val shown = remember { Shown() }
  val window = LocalWindowInfo.current.containerSize.height
  val density = LocalDensity.current
  val calm = Tupa.reduceMotion
  val times = plan.stops.associate { it.id to (it.day to it.start) }
  var known by remember { mutableStateOf(times) }
  // What others change must not move the page, so it counts only right after a form of this person.
  var isAsked by remember { mutableStateOf(false) }
  LaunchedEffect(sheet) {
    if (sheet == null) delay(1000)
    isAsked = sheet != null
  }
  LaunchedEffect(times) {
    val changed = plan.stops.firstOrNull { known[it.id] != times[it.id] }
    known = times
    if (changed != null && isAsked) shown.id = changed.id
  }
  LaunchedEffect(shown.id) {
    if (shown.id == null) return@LaunchedEffect
    // It is drawn a moment after it is saved, and a folded day has to open first.
    delay(650)
    shown.place?.takeIf { it.isAttached }?.let { place ->
      val top = place.positionInWindow().y
      val bottom = top + place.size.height
      val (bar, dock) = with(density) { 110.dp.toPx() to 170.dp.toPx() }
      if (top < bar || bottom > window - dock) {
        val target = (scroll.value + (top + bottom - window) / 2).toInt()
        if (calm) scroll.scrollTo(target) else scroll.animateScrollTo(target, tween(500))
      }
    }
    shown.id = null
    shown.place = null
  }
  return shown
}

/** Says where this plan is while the page looks for it. */
@Composable
private fun Modifier.found(stop: Stop): Modifier {
  val shown = LocalShown.current
  return if (shown.id == stop.id) onGloballyPositioned { shown.place = it } else this
}

/** One trip over its photo: what a friend would say about it, and every day in one long stream. */
@Composable
fun TripPage(
  plan: TripPlan,
  store: RecordStore,
  sync: SyncState,
  now: Instant,
  onBack: () -> Unit,
  onPart: (TripPart) -> Unit,
  onMade: (String) -> Unit,
  onMap: () -> Unit,
) = OnPhoto {
  val trip = plan.trip
  val formats = LocalFormats.current
  val density = LocalDensity.current
  val height = with(density) { LocalWindowInfo.current.containerSize.height.toDp() }
  val scroll = rememberScrollState()
  val shade = Tupa.colors.shade
  val weather = weatherOf(trip, plan.whereabouts(now))
  val days = dayWeatherOf(plan, now)
  val isNow = trip.phase is Phase.Now
  // During the trip people come for the next plan, so it is in sight at once.
  val sky = if (isNow && plan.next != null) 0.3f else 0.45f
  KeepPapers(plan, store)
  var sheet by remember { mutableStateOf<TripSheet?>(null) }
  val shown = rememberShown(plan, scroll, sheet)
  val view = { stop: Stop -> sheet = TripSheet.View(stop.id) }
  val add =
    { day: LocalDate, time: LocalTime? -> sheet = TripSheet.Add(day, time, AddKind.Plan(StopKind.Activity)) }
      .takeUnless { trip.readOnly }

  // The trip opens first.
  val asks = trip.owner != null && trip.me == null && !trip.readOnly
  var asked by rememberSaveable { mutableStateOf(false) }
  LaunchedEffect(asks) {
    if (!asks || asked) return@LaunchedEffect
    delay(900)
    asked = true
    if (sheet == null) sheet = TripSheet.Who
  }
  SystemBars(light = true)
  val journey = rememberJourney(trip.id)
  Box(Modifier.fillMaxSize().background(shade)) {
    MovingPicture(
      trip,
      journey,
      TupaTokens.Radius.Card,
      Modifier.fillMaxSize(),
      shades = Shade.Page to Shade.Card,
    )
    Box(Modifier.fillMaxSize().then(journey.words())) {
    // The photo steps back as the days come up over it.
    Box(
      Modifier.fillMaxSize()
        .graphicsLayer { alpha = (scroll.value / 400.dp.toPx()).coerceIn(0f, 1f) * 0.4f }
        .background(shade)
    )
    Column(
      Modifier.align(Alignment.TopCenter)
        .widthIn(max = 640.dp)
        .fillMaxSize()
        .verticalScroll(scroll, overscrollEffect = null)
        .padding(horizontal = 16.dp)
        .padding(top = (height * sky).coerceAtLeast(if (isNow) 190.dp else 230.dp), bottom = if (trip.readOnly) 24.dp else DockRoom)
        .navigationBarsPadding(),
      Arrangement.spacedBy(16.dp),
    ) {
      Greeting(plan, now, weather, scroll::value, view)
      if (trip.phase is Phase.Upcoming) {
        First(plan, now, view) { night: LocalDate ->
          sheet = TripSheet.Add(night, null, AddKind.Plan(StopKind.Stay))
        }
      }
      Tiles(plan, Modifier.arrives(6), onPart)
      // Before the days, because nobody looks for it below the last one. During the trip today comes
      // first, and the map follows it.
      if (trip.phase == Phase.Past) {
        QuietButton(formats.t("trip.onceMore"), Modifier.align(Alignment.CenterHorizontally)) {
          sheet = TripSheet.OnceMore
        }
      }
      if (!isNow) MapCard(plan, Modifier.arrives(7), onMap)
      CompositionLocalProvider(LocalTimeWidth provides timeWidth(), LocalShown provides shown) {
        Stream(plan, now, days, view, add, { sheet = TripSheet.EditTrip }.takeUnless { trip.readOnly }) {
          if (isNow) MapCard(plan, Modifier.arrives(8), onMap)
        }
      }
      if (trip.phase != Phase.Past && plan.stops.isNotEmpty()) {
        val context = LocalContext.current
        QuietButton(formats.t("trip.toCalendar"), Modifier.align(Alignment.CenterHorizontally)) {
          openInCalendar(context, plan, formats)
        }
      }
      Column(
        Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 12.dp),
        Arrangement.spacedBy(6.dp),
        Alignment.CenterHorizontally,
      ) {
        SyncNote(sync, align = TextAlign.Center)
        // The last day is the one furthest away.
        if (plan.days.lastOrNull()?.let { days[it.day] }?.kind == WorldWeatherDays.Kind.Usual) {
          Text(
            LocalFormats.current.t("trip.usualNote"),
            // No single letter stands alone on the last line.
            style =
              tupaText(13, color = Tupa.colors.muted)
                .copy(textAlign = TextAlign.Center, lineBreak = LineBreak.Heading),
          )
        }
        if (trip.assetId == null) trip.photo?.let { PhotoCredit(it) }
      }
    }
    // What scrolls under the name fades out, so no words ever lie on others.
    Box(
      Modifier.fillMaxWidth()
        .graphicsLayer { alpha = ((scroll.value - 60.dp.toPx()) / 80.dp.toPx()).coerceIn(0f, 1f) }
        .background(
          Brush.verticalGradient(
            0f to shade.copy(alpha = 0.94f),
            0.72f to shade.copy(alpha = 0.86f),
            1f to shade.copy(alpha = 0f),
          )
        )
        .statusBarsPadding()
        .height(84.dp)
    )
    if (!trip.readOnly) {
      Plus(formats.t("nav.add"), behind = shade) {
        sheet = TripSheet.Add(day = plan.openingDay(now))
      }
    }
    NoticeBar(LocalNotices.current)
    Bar(plan, scroll::value, onBack, { sheet = TripSheet.Find() }, { sheet = TripSheet.People }) {
      sheet = TripSheet.EditTrip
    }
    }
  }
  TripSheets(plan, store, sheet, onList = { onPart(TripPart.List) }, onRemoved = onBack, onMade = onMade) {
    sheet = it
  }
}

/** The name begins at the top of the photo and moves into the bar when the page scrolls. */
@Composable
private fun Bar(
  plan: TripPlan,
  scrolled: () -> Int,
  onBack: () -> Unit,
  onFind: () -> Unit,
  onPeople: () -> Unit,
  onEdit: () -> Unit,
) {
  val formats = LocalFormats.current
  val trip = plan.trip
  var buttons by remember { mutableIntStateOf(0) }
  Box(Modifier.fillMaxWidth().statusBarsPadding()) {
    Row(
      Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 16.dp),
      Arrangement.SpaceBetween,
      Alignment.CenterVertically,
    ) {
      RoundButton(TupaIcon.Left, formats.t("trip.back"), onClick = onBack)
      Row(
        Modifier.onPlaced { buttons = it.size.width },
        Arrangement.spacedBy(10.dp),
        Alignment.CenterVertically,
      ) {
        RoundButton(TupaIcon.Search, formats.t("find.title"), onClick = onFind)
        if (!trip.readOnly) RoundButton(TupaIcon.Edit, formats.t("trip.edit"), onClick = onEdit)
        if (trip.people.size > 1) {
          Box(Modifier.pressable(depth = 0.94f, onClick = onPeople).heightIn(min = 48.dp), Alignment.Center) {
            Faces(trip.looks, formats.t("trip.people", "count" to trip.people.size), size = 38.dp)
          }
        } else RoundButton(TupaIcon.PersonAdd, formats.t("form.people"), onClick = onPeople)
      }
    }
    val room = LocalWindowInfo.current.containerSize.width
    var wide by remember { mutableIntStateOf(0) }
    var top by remember { mutableFloatStateOf(0f) }
    // Between the button on the left and those on the right, however many people there are.
    val between = with(LocalDensity.current) { room - buttons - (76 + 16 + 10).dp.toPx() }.coerceAtLeast(0f)
    // A name that would get too small to read there is cut instead.
    if (between < wide * 0.5f)
      Box(
        Modifier.padding(start = 76.dp)
          .width(with(LocalDensity.current) { between.toDp() })
          .height(56.dp)
          .graphicsLayer { alpha = ((scrolled() / 72.dp.toPx() - 0.5f) * 2).coerceIn(0f, 1f) }
          .clearAndSetSemantics {},
        Alignment.CenterStart,
      ) {
        Text(
          trip.title,
          style = tupaText(16, 700, tight = true),
          maxLines = 1,
          overflow = TextOverflow.Ellipsis,
        )
      }
    val facts =
      listOf(formats.phase(trip.phase)) + formats.facts(trip, people = false)
    Column(Modifier.padding(start = 24.dp, end = 24.dp)) {
      Spacer(Modifier.height(68.dp))
      Text(
        facts.joinToString(" · "),
        Modifier.arrives(3).graphicsLayer {
          alpha = 1 - (scrolled() / 44.dp.toPx()).coerceIn(0f, 1f)
          translationY = scrolled() * -0.4f
        },
        style = tupaText(14, 600),
      )
      Text(
        trip.title,
        Modifier.arrives(2)
          .onPlaced {
            wide = it.size.width
            top = it.positionInParent().y
          }
          .graphicsLayer {
            val along = (scrolled() / 72.dp.toPx()).coerceIn(0f, 1f)
            val fits = between / wide.coerceAtLeast(1)
            val small = 1 + (minOf(0.6f, fits) - 1) * along
            if (fits < 0.5f) alpha = 1 - along
            scaleX = small
            scaleY = small
            translationX = 52.dp.toPx() * along
            // Its middle ends in the middle of the bar.
            translationY = (28.dp.toPx() - top - size.height * small / 2) * along
            transformOrigin = TransformOrigin(0f, 0f)
          }
          .semantics { heading() },
        style = tupaText(30, 700, tight = true),
      )
    }
  }
}

/** What a friend would say about the trip now. A plan that it names can be opened. */
@Composable
private fun Greeting(
  plan: TripPlan,
  now: Instant,
  weather: WorldWeather?,
  scrolled: () -> Int,
  onOpen: (Stop) -> Unit,
) {
  val formats = LocalFormats.current
  val calm = Tupa.reduceMotion
  val style = tupaText(23, 600, Tupa.colors.muted)
  Column(
    Modifier.padding(start = 8.dp, end = 8.dp, bottom = 6.dp).graphicsLayer {
      // The words stay behind while the cards slide over them.
      val gone = (scrolled() / 220.dp.toPx()).coerceIn(0f, 1f)
      alpha = 1 - gone
      if (!calm) translationY = scrolled() * 0.5f
    },
    Arrangement.spacedBy(6.dp),
  ) {
    plan.brief(now, weather).forEachIndexed { index, line ->
      val stop = line.stop
      Sentence(
        remember(line, formats) { formats.pieces(line) },
        style,
        if (stop == null) Modifier
        else Modifier.clickable(interactionSource = null, indication = null) { onOpen(stop) },
        order = 4 + index * 5,
        spoken = { tag -> if (tag == "temp") line.celsius?.let { degrees(it) } ?: "" else "" },
      ) { tag ->
        when (tag) {
          "temp" -> line.celsius?.let { Degrees(it, style) }
          "sky" ->
            line.sky?.let {
              val (emoji, move) = skyOf(it.condition, it.daylight)
              Living(emoji, move, style)
            }
          "wave" -> Living("👋", Move.Wave, style)
          "plane" -> Living("✈️", Move.Hop, style)
          "bag" -> Living("🧳", Move.Shake, style)
          "spark" -> Living("✨", Move.Glint, style)
        }
      }
    }
  }
}

/** What the trip begins with, and how many days are still open. */
@Composable
private fun First(plan: TripPlan, now: Instant, onOpen: (Stop) -> Unit, onStay: (LocalDate) -> Unit) {
  val formats = LocalFormats.current
  Card(Modifier.arrives(6), PaddingValues(18.dp)) {
    plan.next?.let { stop ->
      Row(
        Modifier.fillMaxWidth().clickable { onOpen(stop) },
        Arrangement.spacedBy(14.dp),
        Alignment.CenterVertically,
      ) {
        KindMark(stop.kind, 48.dp)
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
          Text(formats.t("trip.firstPlan"), style = tupaText(13, 600, Tupa.colors.muted))
          Text(stop.title, style = tupaText(19, 700))
          val place = stop.place?.takeIf { it != stop.title }
          Text(
            listOfNotNull(formats.whenOf(stop, plan.trip.timeZone, now), place)
              .joinToString(" · "),
            style = tupaText(14, color = Tupa.colors.muted),
          )
        }
      }
      Spacer(Modifier.height(14.dp))
    }
    val open = plan.days.count { it.stops.isEmpty() }
    Text(
      formats.t("trip.openDays", "count" to open),
      style =
        if (plan.next == null) tupaText(18, 600) else tupaText(15, color = Tupa.colors.muted),
    )
    val nights = plan.openNights
    if (nights.isNotEmpty()) {
      Spacer(Modifier.height(10.dp))
      Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        val said = formats.t("trip.openNights", "count" to nights.size)
        Text(said, Modifier.weight(1f), style = tupaText(15, 600))
        if (!plan.trip.readOnly) QuietButton(formats.t("trip.addStay")) { onStay(nights.first()) }
      }
    }
  }
}

/** Every day of the trip, one after another. During it, the days that are over share one line. */
@Composable
private fun Stream(
  plan: TripPlan,
  now: Instant,
  weather: Map<LocalDate, WorldWeatherDays.Day>,
  onOpen: (Stop) -> Unit,
  /** Adds a plan at a free time. Null when nothing can be changed. */
  onAdd: ((LocalDate, LocalTime?) -> Unit)?,
  /** Says when the trip is. */
  onDates: (() -> Unit)?,
  belowToday: @Composable () -> Unit,
) {
  val formats = LocalFormats.current
  val today = now.day(plan.trip.timeZone)
  val over = if (plan.trip.phase is Phase.Now) plan.days.filter { it.day < today } else emptyList()
  var behind by rememberSaveable { mutableStateOf(false) }
  if (plan.days.isEmpty()) {
    Card(Modifier.arrives(7), PaddingValues()) {
      Row(
        Modifier.fillMaxWidth()
          .clickable(enabled = onDates != null, role = Role.Button) { onDates?.invoke() }
          .heightIn(min = 60.dp)
          .padding(horizontal = 20.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Column(Modifier.weight(1f).padding(vertical = 14.dp), Arrangement.spacedBy(2.dp)) {
          Text(formats.t(if (onDates == null) "trip.noDates" else "trip.undated"), style = tupaText(18, 600))
          if (onDates != null) {
            Text(formats.t("trip.undatedBody"), style = tupaText(15, color = Tupa.colors.muted))
          }
        }
        if (onDates != null) Icon(TupaIcon.Calendar, size = 22.dp)
      }
    }
    return
  }
  val shown = LocalShown.current
  LaunchedEffect(shown.id) { if (over.any { shown.says(it.stops) }) behind = true }
  if (over.isNotEmpty()) {
    val turn by animateFloatAsState(if (behind) 180f else 0f, tween(360), label = "")
    Column {
      Card(Modifier.arrives(6), PaddingValues()) {
        Row(
          Modifier.fillMaxWidth()
            .clickable { behind = !behind }
            .heightIn(min = 60.dp)
            .padding(horizontal = 20.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          // One day has a name, more are a number.
          val words =
            over.singleOrNull()?.let { formats.days.long(it.day) }
              ?: formats.t("trip.behind", "count" to over.size)
          Text(words, Modifier.weight(1f), style = tupaText(18, 600))
          Icon(TupaIcon.Down, Modifier.rotate(turn), size = 20.dp)
        }
      }
      AnimatedVisibility(
        behind,
        enter = expandVertically(tween(480)) + fadeIn(tween(360, 100)),
        exit = shrinkVertically(tween(320)) + fadeOut(tween(140)),
      ) {
        Column(Modifier.padding(top = 16.dp), Arrangement.spacedBy(16.dp)) {
          for (date in over) DayCard(plan, date, now, weather, onOpen, onAdd)
        }
      }
    }
  }
  plan.days.drop(over.size).forEachIndexed { index, date ->
    Box(Modifier.arrives(minOf(7 + index, 12))) { DayCard(plan, date, now, weather, onOpen, onAdd) }
    if (date.day == today) belowToday()
  }
}

@Composable
private fun DayCard(
  plan: TripPlan,
  date: TripPlan.Date,
  now: Instant,
  weather: Map<LocalDate, WorldWeatherDays.Day>,
  onOpen: (Stop) -> Unit,
  onAdd: ((LocalDate, LocalTime?) -> Unit)?,
) {
  val formats = LocalFormats.current
  val today = now.day(plan.trip.timeZone)
  Card(padding = PaddingValues(horizontal = 20.dp, vertical = 18.dp)) {
    DayHead(plan, date.day, now, weather[date.day])
    val nights = plan.nights(date.day)
    val isFree = date.stops.isEmpty() && onAdd != null && date.day >= today
    if (date.stops.isEmpty() && nights.isEmpty() && !isFree) return@Card
    Spacer(Modifier.height(16.dp))
    DayPlans(plan, date, now, onOpen, onAdd)
    if (isFree) {
      Row(
        Modifier.fillMaxWidth()
          .clickable(role = Role.Button) { onAdd?.invoke(date.day, null) }
          .heightIn(min = 48.dp),
        Arrangement.spacedBy(Board.Gap),
        Alignment.CenterVertically,
      ) {
        NoTime()
        Box(Modifier.width(Board.Mark), Alignment.Center) { Icon(TupaIcon.Plus, size = 20.dp) }
        Text(formats.t("trip.addPlan"), style = tupaText(16, 600))
      }
    }
    for (stay in nights) {
      Row(
        Modifier.fillMaxWidth().clickable { onOpen(stay) }.heightIn(min = 44.dp),
        Arrangement.spacedBy(Board.Gap),
        Alignment.CenterVertically,
      ) {
        NoTime()
        Box(Modifier.width(Board.Mark), Alignment.Center) {
          Icon(TupaIcon.Bed, size = 22.dp, color = Tupa.colors.muted)
        }
        Text(
          formats.t(if (date.day == today) "trip.staying" else "trip.stayingOn", "title" to stay.title),
          style = tupaText(15, color = Tupa.colors.muted),
        )
      }
    }
  }
}

@Composable
private fun DayHead(
  plan: TripPlan,
  day: LocalDate,
  now: Instant,
  weather: WorldWeatherDays.Day?,
) {
  val formats = LocalFormats.current
  val first = plan.trip.details.startDay
  val last = plan.trip.details.endDay ?: first
  val inside = first != null && last != null && day in first..last
  Row(
    Modifier.fillMaxWidth().semantics(mergeDescendants = true) { heading() },
    Arrangement.spacedBy(14.dp),
    Alignment.CenterVertically,
  ) {
    Text(
      "${day.dayOfMonth}",
      Modifier.widthIn(min = 44.dp),
      style = tupaText(38, 700, tight = true, digits = true),
    )
    val sky: @Composable () -> Unit = { if (weather != null) Sky(weather) }
    Column(Modifier.weight(1f)) {
      Text(
        formats.days.relative(day, now.day(plan.trip.timeZone)) ?: formats.days.weekdayLong(day),
        style = tupaText(18, 600),
      )
      val count =
        if (inside) formats.t("trip.day", "day" to first!!.daysUntil(day) + 1)
        else formats.t("trip.outside")
      val cities = plan.citiesOn(day).joinToString(formats.comma) { it.name }
      val place = if (cities.isEmpty()) count else "$count · $cities"
      // The month is news only on the first day of the trip and where another one begins.
      val named = day == plan.days.first().day || day.dayOfMonth == 1
      Text(
        if (named) formats.days.month(day) + " · " + place else place,
        style = tupaText(14, color = Tupa.colors.muted),
      )
      if (Tupa.largeText) sky()
    }
    if (!Tupa.largeText) sky()
  }
}

@Composable
private fun Sky(weather: WorldWeatherDays.Day) {
  val (emoji, move) = skyOf(weather.condition, daylight = true)
  Column(horizontalAlignment = if (Tupa.largeText) Alignment.Start else Alignment.End) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
      Living(emoji, move, tupaText(17))
      Degrees(weather.high, tupaText(17))
      Text(degrees(weather.low), style = tupaText(17, color = Tupa.colors.muted, digits = true))
    }
    // What the time of the year brings is no forecast, so it says so.
    if (weather.kind == WorldWeatherDays.Kind.Usual) {
      Text(LocalFormats.current.t("trip.usual"), style = tupaText(13, color = Tupa.colors.muted))
    }
  }
}

/** A free hour takes up visible room, so the rhythm of a day shows without reading the times. */
@Composable
private fun DayPlans(
  plan: TripPlan,
  date: TripPlan.Date,
  now: Instant,
  onOpen: (Stop) -> Unit,
  onAdd: ((LocalDate, LocalTime?) -> Unit)?,
) {
  val formats = LocalFormats.current
  val isToday = now.day(plan.trip.timeZone) == date.day
  val (later, timed) = date.stops.partition { it.anytime }
  // The current time stands above the first plan that has not begun. A plan that is on shows it.
  val isOn = timed.any { it.start <= now && (it.end ?: it.start) > now }
  val nowBefore = if (isToday && !isOn) timed.indexOfFirst { it.start > now } else -1
  // What is on now, or comes next today, gets the room of a card.
  val focus = if (isToday) timed.find { (it.end ?: it.start) > now } else null
  // What today has behind it folds up, so that the next plan is in sight. One line is no burden.
  val isOver = { stop: Stop -> isToday && (stop.end ?: stop.start) < now }
  val done = timed.indexOfFirst { !isOver(it) }.let { if (it < 0) timed.size else it }.takeIf { it > 1 } ?: 0
  var unfolded by rememberSaveable(date.day) { mutableStateOf(false) }
  val shown = LocalShown.current
  LaunchedEffect(shown.id) { if (shown.says(timed.take(done))) unfolded = true }
  if (done > 0) DoneLine(done, unfolded) { unfolded = !unfolded }
  val first = if (unfolded) 0 else done
  val between = pauses(timed)
  timed.forEachIndexed { index, stop ->
    if (index < first) return@forEachIndexed
    val previous = timed.getOrNull(index - 1)
    if (previous != null || nowBefore == index) {
      val pause = between[index]
      val free = pause?.free ?: 0
      val begun = isToday && stop.start <= now
      // It flattens out: a free afternoon should feel open without a long scroll.
      val room = (8 + 7 * log2(1 + free.coerceAtLeast(0) / 30f)).dp
      Gap(room, index > first && focus != stop && focus != previous, nowBefore == index, begun) {
        when {
          nowBefore == index ->
            Text(
              formats.days.clock(now.clock(plan.trip.timeZone)),
              style = tupaText(14, 600, digits = true),
            )
          pause?.clash != null && !begun ->
            Text(
              formats.t("trip.overlap", "title" to pause.clash!!.title),
              Modifier.padding(vertical = 6.dp),
              style = tupaText(14, 600),
            )
          free >= 90 && !begun -> {
            val length = formats.duration(free)
            val from = pause?.from?.clock(plan.trip.timeZone)
            FreeTime(
              formats.t("trip.gap", "duration" to length),
              formats.t("trip.fillGap", "duration" to length),
              onAdd?.let { { it(date.day, from) } },
            )
          }
        }
      }
    }
    val over = isOver(stop)
    if (stop == focus) Box(Modifier.found(stop)) { FocusCard(plan, stop, now) { onOpen(stop) } }
    else {
      val lined = index < timed.lastIndex && timed[index + 1] != focus
      StopRow(plan, stop, over, lined) { onOpen(stop) }
    }
  }
  // The evening of the day someone goes home is not offered.
  val evening =
    if (onAdd == null || date.day == plan.trip.details.endDay) null
    else freeEvening(timed, date.day, plan.trip.timeZone, now)
  if (evening != null) {
    Gap(48.dp, lined = false, isNow = false, begun = false) {
      FreeTime(formats.t("trip.evening"), formats.t("trip.fillEvening")) { onAdd?.invoke(date.day, evening) }
    }
  }
  for (stop in later) StopRow(plan, stop, over = false, lined = false) { onOpen(stop) }
}

/** Free time. A tap fills it, where that is allowed. */
@Composable
private fun FreeTime(words: String, label: String, onAdd: (() -> Unit)?) {
  Box(
    if (onAdd == null) Modifier
    else
      Modifier.clickable(role = Role.Button, onClick = onAdd)
        .heightIn(min = 48.dp)
        .fillMaxWidth()
        .semantics { contentDescription = label },
    Alignment.CenterStart,
  ) {
    Text(words, style = tupaText(14, color = Tupa.colors.muted))
  }
}

/** The plans of today that are over. */
@Composable
private fun DoneLine(count: Int, open: Boolean, onPress: () -> Unit) {
  val turn by animateFloatAsState(if (open) 180f else 0f, tween(360), label = "")
  val muted = Tupa.colors.muted
  Row(
    Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onPress).heightIn(min = 48.dp),
    Arrangement.spacedBy(Board.Gap),
    Alignment.CenterVertically,
  ) {
    NoTime()
    Box(Modifier.width(Board.Mark), Alignment.Center) { Icon(TupaIcon.Check, size = 22.dp, color = muted) }
    Text(
      LocalFormats.current.t("trip.done", "count" to count),
      Modifier.weight(1f),
      style = tupaText(15, 600, muted),
    )
    Icon(TupaIcon.Down, Modifier.rotate(turn), size = 20.dp, color = muted)
  }
}

@Composable
private fun Gap(
  room: Dp,
  lined: Boolean,
  isNow: Boolean,
  begun: Boolean,
  words: @Composable () -> Unit,
) {
  Row(
    Modifier.height(IntrinsicSize.Min).heightIn(min = room),
    Arrangement.spacedBy(Board.Gap),
    Alignment.CenterVertically,
  ) {
    NoTime()
    Box(Modifier.width(Board.Mark).fillMaxHeight(), Alignment.Center) {
      if (lined) Line(begun, Modifier.fillMaxHeight())
      if (isNow) NowLight()
    }
    Box(Modifier.heightIn(min = room), Alignment.CenterStart) { words() }
  }
}

/** Full where the day has passed. */
@Composable
private fun Line(begun: Boolean, modifier: Modifier) {
  val color = if (begun) Tupa.colors.ink.copy(alpha = 0.62f) else Tupa.colors.line
  Box(modifier.width(2.dp).background(color))
}

/** One plan in one line. What else there is to know is one tap away. */
@Composable
private fun StopRow(plan: TripPlan, stop: Stop, over: Boolean, lined: Boolean, onOpen: () -> Unit) {
  val formats = LocalFormats.current
  val muted = Tupa.colors.muted
  Row(
    Modifier.fillMaxWidth()
      .found(stop)
      .alpha(if (over) 0.82f else 1f)
      .clickable(onClick = onOpen)
      .height(IntrinsicSize.Min),
    Arrangement.spacedBy(Board.Gap),
  ) {
    if (!Tupa.largeText) Box(Modifier.width(LocalTimeWidth.current).padding(top = 9.dp)) {
      // "Anytime" is too long for this column in most languages, so it stands below the name.
      if (!stop.anytime)
        Text(
          boardTime(formats.days.clock(stop.start.clock(stop.timeZone))),
          style = tupaText(16, 700, digits = true),
          softWrap = false,
        )
    }
    Column(Modifier.width(Board.Mark), horizontalAlignment = Alignment.CenterHorizontally) {
      KindMark(stop.kind)
      if (lined) Line(over, Modifier.weight(1f))
    }
    Column(Modifier.weight(1f).padding(top = 8.dp, bottom = 6.dp)) {
      if (Tupa.largeText && !stop.anytime) {
        Text(formats.days.clock(stop.start.clock(stop.timeZone)), style = tupaText(14, 700, digits = true))
      }
      Text(stop.title, style = tupaText(17, 600))
      val facts = listOfNotNull(formats.t("trip.anytime").takeIf { stop.anytime }) + formats.about(stop) +
        listOfNotNull(formats.t("paper.title").takeIf { plan.papersOf(stop.id).isNotEmpty() })
      if (!over && facts.isNotEmpty()) {
        Text(facts.joinToString(" · "), style = tupaText(14, color = muted))
      }
    }
  }
}

/** Where it is, how long it takes and whether it is certain. */
private fun Formats.about(stop: Stop): List<String> {
  val minutes = stop.end?.let { Duration.between(stop.start, it).toMinutes().toInt() } ?: 0
  return listOfNotNull(
    stop.details.number,
    stop.place?.takeIf { it != stop.title },
    duration(minutes).takeIf { minutes > 0 && stop.knowsLength && !stop.anytime && stop.endDay == stop.day },
    stop.details.status?.takeIf { it != StopStatus.Planned }?.let { t("status." + it.id) },
  )
}

/** The plan that matters now, the one thing in the day with its light on. */
@Composable
private fun FocusCard(plan: TripPlan, stop: Stop, now: Instant, onOpen: () -> Unit) {
  val formats = LocalFormats.current
  val on = stop.start <= now
  val until = if (on) stop.end ?: stop.start else stop.start
  val minutes = ceil(Duration.between(now, until).seconds / 60.0).toInt()
  Column(
    Modifier.padding(vertical = 4.dp)
      .fillMaxWidth()
      .pressable(onClick = onOpen)
      .background(Tupa.colors.ink.copy(alpha = 0.08f), RoundedCornerShape(TupaTokens.Radius.Field))
      .padding(16.dp),
    Arrangement.spacedBy(4.dp),
  ) {
    val small = tupaText(14, 600, digits = true)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
      NowLight()
      Text(formats.t(if (on) "trip.nowOn" else "trip.upNext"), Modifier.weight(1f), style = small)
      Text(
        formats.t(if (on) "trip.timeLeft" else "trip.startsIn", "duration" to formats.duration(minutes)),
        style = small,
      )
    }
    Text(stop.title, style = tupaText(23, 700, tight = true))
    val start = formats.days.clock(stop.start.clock(stop.timeZone))
    val time = stop.end?.let { "$start – " + formats.days.clock(it.clock(stop.endTimeZone)) } ?: start
    Text(
      (listOf(time) + listOfNotNull(stop.place?.takeIf { it != stop.title })).joinToString(" · "),
      style = tupaText(15, color = Tupa.colors.muted, digits = true),
    )
    stop.notes?.let { Text(it, style = tupaText(15)) }
    if (!on) OnFoot(plan, stop, now, Modifier.padding(top = 8.dp))
    if (stop.hasPlace) {
      val links = LocalUriHandler.current
      val label = formats.t("stop.directions", "title" to stop.title)
      PrimaryButton(
        formats.t("trip.route"),
        Modifier.padding(top = 8.dp).semantics { contentDescription = label },
      ) {
        links.openUri(MapLinks(stop, plan.trip.destinations.firstOrNull()?.name).google)
      }
    }
    val papers = plan.papersOf(stop.id)
    val store = LocalOpen.current.store
    if (papers.isNotEmpty() && store != null) {
      var shown by remember { mutableStateOf(false) }
      // Several are listed with the plan.
      QuietButton(formats.t("paper.show"), Modifier.fillMaxWidth()) {
        if (papers.size > 1) onOpen() else shown = true
      }
      if (shown) PaperSheet(papers.first(), plan, store) { shown = false }
    }
  }
}

/** When to leave for a plan. Only if both places are known and near enough to walk. */
@Composable
private fun OnFoot(plan: TripPlan, stop: Stop, now: Instant, modifier: Modifier = Modifier) {
  val open = LocalOpen.current
  val formats = LocalFormats.current
  val from = plan.cameFrom(stop) ?: return
  val spots = open.world.spots
  val areas = plan.trip.areas
  val missing = listOfNotNull(from.unplaced, stop.unplaced)
  if (!open.isDemo) {
    LaunchedEffect(missing, areas) { val _ = spots.find(missing, areas, formats.t.language) }
  }
  val known by spots.known.collectAsStateWithLifecycle()
  fun place(one: Stop) = one.details.point ?: one.unplaced?.let { known.point(it, areas) }
  val a = place(from) ?: return
  val b = place(stop) ?: return
  val minutes = onFoot(a.kilometers(b)) ?: return
  if (minutes == 0) return
  val leave = stop.start.minus(Duration.ofMinutes(minutes.toLong()))
  // Nobody can leave before the plan before is over.
  val late = from.end?.takeIf { from.day == stop.day && from.kind != StopKind.Stay && it > leave && it > now }
  // It begins soon, and the time to leave for it is over.
  val there =
    now.plus(Duration.ofMinutes(minutes.toLong())).takeIf {
      late == null && leave <= now && now < stop.start
    }
  Text(
    formats.t(
      when {
        late != null -> "trip.tightWalk"
        there != null -> "trip.lateWalk"
        leave > now -> "trip.leaveBy"
        else -> "trip.onFoot"
      },
      "time" to formats.days.clock((late ?: there ?: leave).clock(stop.timeZone)),
      "duration" to formats.duration(minutes),
      "title" to from.title,
    ),
    modifier,
    style = tupaText(15, digits = true),
  )
}

/** The present is a small light. */
@Composable
private fun NowLight() {
  Box(
    Modifier.size(16.dp).background(Tupa.colors.lit.copy(alpha = 0.26f), CircleShape),
    Alignment.Center,
  ) {
    Box(Modifier.size(8.dp).background(Tupa.colors.lit, CircleShape))
  }
}

/** Everything about one plan, to read. */
@Composable
fun StopSheet(
  store: RecordStore,
  plan: TripPlan,
  stop: Stop,
  onEdit: (() -> Unit)?,
  /** Opens what it cost, or adds that. */
  onCost: (() -> Unit)?,
  /** To another day, or to the ideas when there is none. */
  onMove: ((LocalDate?) -> Unit)?,
  onClosed: () -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val links = LocalUriHandler.current
  Sheet(
    stop.title,
    t("common.close"),
    onClosed,
    action = { if (onEdit != null) RoundButton(TupaIcon.Edit, t("common.edit"), onClick = onEdit) },
  ) {
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
      val times =
        if (stop.anytime) t("trip.anytime")
        else {
          val from = formats.days.clock(stop.start.clock(stop.timeZone))
          val end = stop.end?.clock(stop.endTimeZone)?.let(formats.days::clock)
          val until = stop.endDay?.takeIf { it != stop.day }
          when {
            end == null -> from
            until != null ->
              from + " " + t("stop.untilDay", "day" to formats.days.short(until), "time" to end)
            else -> "$from – $end"
          }
        }
      Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
        KindMark(stop.kind, 48.dp)
        Column {
          Text(formats.days.long(stop.day), style = tupaText(17, 600))
          Text(times, style = tupaText(15, color = Tupa.colors.muted, digits = true))
        }
      }
      val details = stop.details
      val facts =
        listOfNotNull(
          listOfNotNull(stop.place?.takeIf { it != stop.title }, details.address)
            .distinct()
            .takeIf { it.isNotEmpty() }
            ?.let { t("form.place") to it.joinToString("\n") },
          details.number?.let { t("form.number") to it },
          details.seat?.let { t("form.seat") to it },
          details.room?.let { t("form.room") to it },
          details.confirmation?.let { t("form.confirmation") to it },
          details.price?.let { t("form.price") to formats.money(it.minor, it.currency) },
          stop.notes?.let { t("form.notes") to it },
        )
      if (facts.isNotEmpty()) {
        FormGroup {
          Column(
            Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
            Arrangement.spacedBy(14.dp),
          ) {
            for ((name, value) in facts) {
              Column {
                Text(name, style = tupaText(13, color = Tupa.colors.muted))
                if (value == details.confirmation) Copyable(value) else Text(value, style = tupaText(17))
              }
            }
          }
        }
      }
      Papers(plan, stop.id, store, onClosed)
      OnFoot(plan, stop, Instant.now())
      SightOf(plan, stop)
      if (stop.hasPlace) {
        PrimaryButton(t("trip.route")) {
          links.openUri(MapLinks(stop, plan.trip.destinations.firstOrNull()?.name).google)
        }
      }
      details.link?.let { link ->
        QuietButton(t("stop.openLink"), Modifier.fillMaxWidth()) { links.openUri(link) }
      }
      if (onCost != null) {
        val label =
          when {
            plan.expenseOf(stop) != null -> "stop.seeExpense"
            details.price != null -> "stop.addPrice"
            else -> "stop.addCost"
          }
        QuietButton(t(label), Modifier.fillMaxWidth(), onClick = onCost)
      }
      if (onMove != null) {
        var moving by remember { mutableStateOf(false) }
        if (moving) {
          Days(plan, Instant.now(), t("stop.move"), except = stop.day, onSchedule = onMove)
          QuietButton(t("stop.toIdeas"), Modifier.fillMaxWidth()) { onMove(null) }
        } else {
          QuietButton(t("stop.move"), Modifier.fillMaxWidth()) { moving = true }
        }
      }
    }
  }
}

/** A booking number is asked for at a counter or on another page, so a tap takes it along. */
@Composable
private fun Copyable(value: String) {
  val t = LocalFormats.current.t
  val clipboard = LocalClipboard.current
  val scope = rememberCoroutineScope()
  var copied by remember(value) { mutableStateOf(false) }
  val state = if (copied) t("stop.copied") else t("stop.copy", "text" to value)
  Row(
    Modifier.fillMaxWidth()
      .pressable {
        copied = true
        scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText(value, value))) }
      }
      .heightIn(min = TupaTokens.Size.Touch)
      .semantics {
        contentDescription = state
        liveRegion = LiveRegionMode.Polite
      },
    Arrangement.spacedBy(14.dp),
    Alignment.CenterVertically,
  ) {
    // The whole line speaks for both.
    Text(value, Modifier.weight(1f).clearAndSetSemantics {}, style = tupaText(17, 600, digits = true))
    Text(
      t(if (copied) "stop.copied" else "stop.copyShort"),
      Modifier.clearAndSetSemantics {},
      style = tupaText(15, 600, color = Tupa.colors.muted),
    )
  }
}

/** Another device deleted the trip, or its owner no longer shares it. */
@Composable
fun MissingTrip(onBack: () -> Unit) {
  val t = LocalFormats.current.t
  SystemBars(light = Tupa.colors.isDark)
  Column(
    Modifier.fillMaxSize().background(Tupa.colors.page).padding(24.dp),
    Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
  ) {
    Text(t("trip.notFound"), style = tupaText(30, 700, tight = true))
    Text(t("trip.notFoundBody"), style = tupaText(17, color = Tupa.colors.muted))
    PrimaryButton(t("trip.back"), Modifier.padding(top = 18.dp), onClick = onBack)
  }
}
