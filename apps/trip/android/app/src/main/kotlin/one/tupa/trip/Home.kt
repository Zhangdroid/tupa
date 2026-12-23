package one.tupa.trip.app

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
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceIn
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.ZoneId
import one.tupa.app.AccountButton
import one.tupa.app.Brand
import one.tupa.app.Degrees
import one.tupa.app.Faces
import one.tupa.app.Living
import one.tupa.app.SyncNote
import one.tupa.app.SystemBars
import one.tupa.app.skyOf
import one.tupa.design.DockRoom
import one.tupa.design.Icon
import one.tupa.design.NoticeBar
import one.tupa.design.OnPhoto
import one.tupa.design.Plus
import one.tupa.design.SceneCover
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.arrives
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.SyncState
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.trip.Phase
import one.tupa.trip.Stop
import one.tupa.trip.Trip
import one.tupa.trip.TripPlan

/** Every trip as its photo. The one under way, or the nearest, is large and says what comes next. */
@Composable
fun Home(
  trips: List<Trip>,
  plan: (Trip) -> TripPlan?,
  sync: SyncState,
  now: Instant,
  onSettings: () -> Unit,
  onOpen: (Trip) -> Unit,
  /** Adds to the trip under way, or starts one. */
  onAdd: () -> Unit,
) {
  val t = LocalFormats.current.t
  val (past, ahead) = trips.partition { it.phase == Phase.Past }
  val height = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() }
  SystemBars(light = Tupa.colors.isDark)
  Box(Modifier.fillMaxSize().background(Tupa.colors.page), Alignment.TopCenter) {
    Column(
      Modifier.widthIn(max = 640.dp)
        .fillMaxSize()
        .verticalScroll(rememberScrollState(), overscrollEffect = null)
        .statusBarsPadding()
        .navigationBarsPadding()
        // Everything stands on the same two edges.
        .padding(start = 20.dp, end = 20.dp, top = 8.dp)
        .padding(bottom = DockRoom),
      Arrangement.spacedBy(16.dp),
    ) {
      Mast(ahead.isNotEmpty(), now, onSettings)
      if (trips.isEmpty()) {
        SceneCover(
          "arch",
          Modifier.fillMaxWidth()
            .heightIn(min = height * 0.46f, max = height * 0.46f)
            .clip(RoundedCornerShape(TupaTokens.Radius.Card))
            .arrives(1),
        )
        Empty()
      }
      ahead.forEachIndexed { index, trip ->
        val feature = ((height - 60.dp) * 0.49f).coerceIn(408.dp, 520.dp).takeIf { index == 0 }
        val next = if (index == 0) remember(trip, now) { plan(trip)?.next } else null
        Poster(trip, next, feature, now, Modifier.arrives(index + 1)) { onOpen(trip) }
      }
      if (past.isNotEmpty() && ahead.isEmpty()) {
        // With nothing ahead, the places that people have been are the page.
        Empty()
        Heading(t("home.past"), Modifier.padding(top = 16.dp))
        for (trip in past) Poster(trip, null, null, now) { onOpen(trip) }
      } else if (past.isNotEmpty()) Finished(past, onOpen)
      SyncNote(sync, Modifier.padding(top = 12.dp))
    }
    Plus(t(if (trips.any { it.phase is Phase.Now && !it.readOnly }) "nav.add" else "home.new"), onClick = onAdd)
    NoticeBar(LocalNotices.current)
  }
}

/** The mark and the person above, what the page is and the day below. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Mast(titled: Boolean, now: Instant, onSettings: () -> Unit) {
  val formats = LocalFormats.current
  Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    Row(verticalAlignment = Alignment.CenterVertically) {
      Brand()
      Spacer(Modifier.weight(1f))
      AccountButton(onSettings)
    }
    if (titled) {
      // Large text takes a line for each.
      FlowRow(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
        Text(
          formats.t("home.title"),
          Modifier.alignByBaseline().semantics { heading() },
          style = tupaText(34, 700, tight = true),
        )
        Text(
          formats.days.long(now.day(ZoneId.systemDefault())),
          Modifier.alignByBaseline(),
          style = tupaText(15, color = Tupa.colors.muted),
        )
      }
    }
  }
}

@Composable
private fun Empty() {
  val t = LocalFormats.current.t
  Column(Modifier.arrives(2), Arrangement.spacedBy(8.dp)) {
    Text(
      t("home.empty"),
      Modifier.semantics { heading() },
      style = tupaText(42, 700, tight = true),
    )
    Text(t("home.emptyBody"), style = tupaText(17, color = Tupa.colors.muted))
  }
}

@Composable
private fun Heading(text: String, modifier: Modifier = Modifier) {
  Text(text, modifier.semantics { heading() }, style = tupaText(20, 600))
}

/** Finished trips step back to one line each. */
@Composable
private fun Finished(past: List<Trip>, onOpen: (Trip) -> Unit) {
  var open by rememberSaveable { mutableStateOf(false) }
  val turn by animateFloatAsState(if (open) 180f else 0f, tween(360), label = "")
  Column(Modifier.padding(top = 8.dp)) {
    Row(
      Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { open = !open },
      Arrangement.spacedBy(10.dp),
      Alignment.CenterVertically,
    ) {
      Heading(LocalFormats.current.t("home.past"), Modifier.weight(1f))
      Text("${past.size}", style = tupaText(17, color = Tupa.colors.muted, digits = true))
      Icon(TupaIcon.Down, Modifier.rotate(turn), size = 20.dp)
    }
    AnimatedVisibility(
      open,
      enter = expandVertically(tween(480)) + fadeIn(tween(360, 100)),
      exit = shrinkVertically(tween(320)) + fadeOut(tween(160)),
    ) {
      Column { for (trip in past) PastRow(trip) { onOpen(trip) } }
    }
  }
}

@Composable
private fun PastRow(trip: Trip, onOpen: () -> Unit) {
  val formats = LocalFormats.current
  Row(
    Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(vertical = 7.dp),
    Arrangement.spacedBy(14.dp),
    Alignment.CenterVertically,
  ) {
    MovingPicture(
      trip,
      rememberJourney(trip.id),
      18.dp,
      Modifier.size(60.dp).clip(RoundedCornerShape(18.dp)),
      tall = false,
      shades = Shade.None to Shade.Page,
    )
    Column(Modifier.weight(1f)) {
      Text(trip.title, style = tupaText(17, 600))
      Text(
        formats.facts(trip).joinToString(" · "),
        style = tupaText(14, color = Tupa.colors.muted),
      )
    }
    Icon(TupaIcon.Right, size = 20.dp, color = Tupa.colors.muted)
  }
}

/** [height] is that of the first poster only, which also shows [next]. */
@Composable
private fun Poster(
  trip: Trip,
  next: Stop?,
  height: Dp?,
  now: Instant,
  modifier: Modifier = Modifier,
  onOpen: () -> Unit,
) = OnPhoto {
  val formats = LocalFormats.current
  val shape = RoundedCornerShape(TupaTokens.Radius.Card)
  val shade = Tupa.colors.shade
  val feature = height != null
  Box(
    modifier
      .pressable(depth = 0.985f, onClick = onOpen)
      .shadow(14.dp, shape, ambientColor = shade, spotColor = shade.copy(alpha = 0.6f))
      .clip(shape)
      .fillMaxWidth()
      .semantics(mergeDescendants = true) {}
  ) {
    val journey = rememberJourney(trip.id)
    MovingPicture(trip, journey, TupaTokens.Radius.Card, Modifier.matchParentSize(), feature)
    Column(
      journey.words().heightIn(min = height ?: 230.dp).padding(16.dp),
      Arrangement.SpaceBetween,
    ) {
      Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
        Chip(trip, feature, now)
        if (trip.people.size > 1) {
          Faces(trip.looks, formats.t("trip.people", "count" to trip.people.size))
        }
      }
      Column(Modifier.padding(top = 24.dp), Arrangement.spacedBy(2.dp)) {
        // They begin where the words of the label above and of the plan below begin.
        Column(Modifier.padding(horizontal = 14.dp)) {
          Text(formats.caption(trip), style = tupaText(14, 600))
          Text(trip.title, style = tupaText(if (feature) 40 else 30, 700, tight = true))
        }
        if (next != null) Next(trip, next, now)
      }
    }
  }
}

/** How far along the trip is, and what the clock and the sky say there. */
@Composable
private fun Chip(trip: Trip, feature: Boolean, now: Instant) {
  val formats = LocalFormats.current
  Row(
    Modifier.background(Tupa.colors.shade.copy(alpha = 0.42f), CircleShape)
      .heightIn(min = 34.dp)
      .padding(horizontal = 14.dp),
    Arrangement.spacedBy(10.dp),
    Alignment.CenterVertically,
  ) {
    val phase = trip.phase
    Text(
      if (phase == Phase.Upcoming(0)) formats.t("common.today") else formats.phase(phase),
      style = tupaText(14, 700),
    )
    if (feature) {
      val here = ZoneId.systemDefault().rules.getOffset(now)
      if (trip.timeZone.rules.getOffset(now) != here) {
        Text(formats.days.clock(now.clock(trip.timeZone)), style = tupaText(14, digits = true))
      }
      weatherOf(trip)?.now?.let {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
          val (emoji, move) = skyOf(it.condition, it.daylight)
          Degrees(it.temperature, tupaText(14))
          Living(emoji, move, tupaText(14))
        }
      }
    }
  }
}

/** What comes next answers most questions without opening the trip. */
@Composable
private fun Next(trip: Trip, stop: Stop, now: Instant) {
  val formats = LocalFormats.current
  val label =
    when {
      stop.start <= now -> "trip.nowOn"
      trip.phase is Phase.Upcoming -> "trip.firstPlan"
      else -> "trip.upNext"
    }
  Row(
    Modifier.padding(top = 14.dp)
      .fillMaxWidth()
      .background(Tupa.colors.shade.copy(alpha = 0.42f), RoundedCornerShape(22.dp))
      .padding(start = 14.dp, end = 12.dp, top = 11.dp, bottom = 11.dp),
    Arrangement.spacedBy(12.dp),
    Alignment.CenterVertically,
  ) {
    Icon(stop.kind.icon, size = 26.dp)
    Column(Modifier.weight(1f)) {
      Text(
        formats.t(label) + " · " + formats.whenOf(stop, trip.timeZone, now),
        style = tupaText(13, digits = true),
      )
      Text(stop.title, style = tupaText(16, 600))
    }
    Icon(TupaIcon.Right, size = 20.dp)
  }
}

/** "Tomorrow 9:30", or the day alone when the time is open. */
fun one.tupa.trip.Formats.whenOf(stop: Stop, zone: ZoneId, now: Instant): String {
  val day = days.relative(stop.day, now.day(zone)) ?: days.short(stop.day)
  return if (stop.anytime) day else day + " " + days.clock(stop.start.clock(stop.timeZone))
}
