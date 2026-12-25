package one.tupa.trip.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import kotlinx.coroutines.flow.first
import one.tupa.account.Preferences
import one.tupa.app.LocalNotices
import one.tupa.app.LocalOpen
import one.tupa.app.LocalSession
import one.tupa.app.LocalSpeech
import one.tupa.app.WebPicture
import one.tupa.design.Card
import one.tupa.design.DockRoom
import one.tupa.design.Icon
import one.tupa.design.SettingRow
import one.tupa.design.SoftButton
import one.tupa.design.Toggle
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.arrives
import one.tupa.design.edgeToEdge
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.time.day
import one.tupa.trip.Formats
import one.tupa.trip.Idea
import one.tupa.trip.Phase
import one.tupa.trip.Stop
import one.tupa.trip.StopKind
import one.tupa.trip.TripPlan
import one.tupa.trip.areas
import one.tupa.trip.point
import one.tupa.trip.sampleSight
import one.tupa.trip.schedule
import one.tupa.trip.unplaced
import one.tupa.world.Area
import one.tupa.world.Point
import one.tupa.world.Unplaced
import one.tupa.world.World
import one.tupa.world.WorldLandmark

/**
 * Places and plans without a day, one line for each. Opened, a card shows the sight and says enough
 * to decide on it, and one tap on a day puts it there.
 */
@Composable
fun IdeasPart(plan: TripPlan, store: RecordStore, now: Instant, onSheet: (TripSheet) -> Unit) {
  val formats = LocalFormats.current
  val t = formats.t
  val trip = plan.trip
  val notices = LocalNotices.current
  if (plan.ideas.isEmpty()) {
    if (trip.readOnly) return EmptyNote(t("trip.nothingYet"), null, null) {}
    return EmptyNote(t("ideas.empty"), t("ideas.emptyBody"), t("ideas.add")) { onSheet(TripSheet.Add()) }
  }
  var opened by remember { mutableStateOf<String?>(null) }
  plan.ideas.forEachIndexed { index, idea ->
    key(idea.id) {
      IdeaCard(
        plan,
        idea,
        now,
        opened == idea.id,
        Modifier.arrives(minOf(1 + index, 8)),
        onOpen = { opened = idea.id.takeIf { it != opened } },
        onEdit = { onSheet(TripSheet.EditIdea(idea.id)) },
      ) { day ->
        opened = null
        val undo = store.schedule(trip, idea, day)
        notices.show(formats.scheduled(idea.name, day), t("common.undo"), undo)
      }
    }
  }
}

/** Says on which day an idea is now. */
fun Formats.scheduled(title: String, day: LocalDate) =
  t("ideas.scheduled", "title" to title, "day" to days.short(day))

/** Something that has only a name is looked for near the trip first. */
private suspend fun World.sight(
  name: String,
  point: Point?,
  one: Unplaced?,
  near: List<Area>,
  language: String,
): WorldLandmark? {
  val at =
    point
      ?: one?.let {
        val _ = spots.find(listOf(it), near, language)
        spots.known.value.point(it, near)
      }
      ?: return null
  return landmark(name, at.latitude, at.longitude, language)
}

/** What a sight is like. */
@Composable
private fun sightOf(plan: TripPlan, idea: Idea): WorldLandmark? {
  val open = LocalOpen.current
  val language = LocalFormats.current.t.language
  if (idea.kind != StopKind.Activity || hidesSights()) return null
  if (open.isDemo) return sampleSight(idea.name, language)
  val sight by
    produceState<WorldLandmark?>(null, idea.name, plan.trip.areas, open.world) {
      value = open.world.sight(idea.name, idea.point, Unplaced(idea.name, loose = true), plan.trip.areas, language)
    }
  return sight
}

/** Someone may not want their server to look sights up elsewhere. */
@Composable
private fun hidesSights() = LocalSpeech.current.choices[Preferences.Key.Sights] != null

/** What the settings say about sights, which only this app shows. */
@Composable
fun SightsCard() {
  val session = LocalSession.current
  val t = LocalFormats.current.t
  Card(padding = PaddingValues(horizontal = 20.dp, vertical = 14.dp)) {
    SettingRow(t("sights.label"), detail = t("sights.detail"), icon = TupaIcon.Photo) {
      Toggle(!hidesSights(), t("sights.label")) {
        session.preferences[Preferences.Key.Sights] = if (it) null else "hidden"
      }
    }
  }
}

/** The sight a plan goes to: its photo, a few lines about it, and whom to thank for both. */
@Composable
fun SightOf(plan: TripPlan, stop: Stop) {
  val open = LocalOpen.current
  val language = LocalFormats.current.t.language
  if (stop.kind != StopKind.Activity || hidesSights()) return
  val sight by
    produceState(if (open.isDemo) sampleSight(stop.title, language) else null, stop.title, open.world) {
      if (open.isDemo) return@produceState
      value = open.world.sight(stop.title, stop.details.point, stop.unplaced, plan.trip.areas, language)
    }
  Column(
    Modifier.animateContentSize(TupaTokens.Motion.morph()),
    Arrangement.spacedBy(10.dp),
  ) {
    val found = sight?.takeIf { it.photo != null || it.summary != null } ?: return@Column
    found.photo?.let {
      WebPicture(
        it.url,
        Modifier.fillMaxWidth()
          .aspectRatio(16 / 9f)
          .clip(RoundedCornerShape(18.dp))
          .background(Tupa.colors.field),
      )
    }
    found.summary?.let { Introduction(it.text) }
    SightCredit(found)
  }
}

@Composable
private fun IdeaCard(
  plan: TripPlan,
  idea: Idea,
  now: Instant,
  open: Boolean,
  modifier: Modifier,
  onOpen: () -> Unit,
  onEdit: () -> Unit,
  onSchedule: (LocalDate) -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val links = LocalUriHandler.current
  val sight = sightOf(plan, idea)
  val view = remember { BringIntoViewRequester() }
  var size by remember { mutableStateOf(IntSize.Zero) }
  val details = remember { MutableTransitionState(open) }
  details.targetState = open
  val density = LocalDensity.current
  val bar = WindowInsets.statusBars.getTop(density)
  LaunchedEffect(open) {
    if (!open) return@LaunchedEffect
    // Scrolling while the card still grows would jump.
    snapshotFlow { details.isIdle && details.currentState }.first { it }
    // The buttons at the top and the plus lie over the page.
    val (above, below) = with(density) { bar + 68.dp.toPx() to DockRoom.toPx() }
    view.bringIntoView(Rect(0f, -above, size.width.toFloat(), size.height + below))
  }
  Card(modifier.bringIntoViewRequester(view).onSizeChanged { size = it }, PaddingValues()) {
    val turn by animateFloatAsState(if (open) 180f else 0f, label = "turn")
    Row(
      Modifier.fillMaxWidth()
        .clickable(role = Role.Button, onClick = onOpen)
        .heightIn(min = 72.dp)
        .padding(horizontal = 16.dp, vertical = 12.dp),
      Arrangement.spacedBy(12.dp),
      Alignment.CenterVertically,
    ) {
      if (!Tupa.largeText) Box(Modifier.size(48.dp), Alignment.Center) {
        val photo = sight?.photo
        if (photo == null) KindMark(idea.kind, 48.dp)
        else {
          WebPicture(photo.smallUrl, Modifier.fillMaxSize().clip(RoundedCornerShape(14.dp)))
        }
      }
      Column(Modifier.weight(1f)) {
        Text(idea.name, style = tupaText(18, 600))
        // Said before there was a day for it. It counts once there is one.
        val time = idea.planned?.time?.let(formats.days::clock)
        listOfNotNull(time, idea.notes).joinToString(" · ").ifEmpty { null }?.let { Text(it, style = tupaText(15, color = Tupa.colors.muted)) }
      }
      Icon(TupaIcon.Down, Modifier.rotate(turn), size = 20.dp, color = Tupa.colors.muted)
    }
    AnimatedVisibility(details, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
      Column(
        Modifier.padding(start = 16.dp, end = 16.dp, top = 2.dp, bottom = 16.dp),
        Arrangement.spacedBy(14.dp),
      ) {
        sight?.photo?.let {
          WebPicture(it.url, Modifier.fillMaxWidth().height(180.dp).clip(RoundedCornerShape(16.dp)))
        }
        if (!plan.trip.readOnly) Days(plan, now, t("ideas.schedule"), onSchedule = onSchedule)
        sight?.summary?.let { Introduction(it.text) }
        sight?.let { SightCredit(it) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          if (idea.kind != StopKind.Flight && idea.kind != StopKind.Train) {
            SoftButton(t("ideas.map")) {
              val words = listOfNotNull(idea.name, plan.trip.destinations.firstOrNull()?.name)
              val query = URLEncoder.encode(words.joinToString(", "), "UTF-8")
              // Whichever map the phone has opens this address.
              links.openUri("https://www.google.com/maps/search/?api=1&query=$query")
            }
          }
          if (!plan.trip.readOnly) SoftButton(t("common.edit"), onClick = onEdit)
        }
      }
    }
  }
}

/** The days of the trip. A dot for each plan, so an open day can be seen. */
@Composable
fun Days(
  plan: TripPlan,
  now: Instant,
  title: String,
  /** Where something is already. */
  except: LocalDate? = null,
  onSchedule: (LocalDate) -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val today = now.day(plan.trip.timeZone)
  // A day that is over takes no more plans.
  val open = if (plan.trip.phase is Phase.Now) plan.days.filter { it.day >= today } else plan.days
  val days = open.filter { it.day != except }
  if (days.isEmpty()) return
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Text(title, style = tupaText(14, color = Tupa.colors.muted))
    Row(
      Modifier.edgeToEdge().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
      Arrangement.spacedBy(6.dp),
    ) {
      for ((day, stops) in days) {
        val busy = if (stops.isEmpty()) t("ideas.openDay") else t("ideas.others", "count" to stops.size)
        val label = formats.days.long(day) + ", " + busy
        Column(
          Modifier.pressable(depth = 0.94f) { onSchedule(day) }
            .background(Tupa.colors.field, RoundedCornerShape(16.dp))
            .widthIn(min = 52.dp)
            .heightIn(min = 64.dp)
            .padding(horizontal = 8.dp)
            .semantics(mergeDescendants = true) { contentDescription = label },
          Arrangement.spacedBy(1.dp, Alignment.CenterVertically),
          Alignment.CenterHorizontally,
        ) {
          Text(formats.days.weekday(day), style = tupaText(12, 600, Tupa.colors.muted))
          Text("${day.dayOfMonth}", style = tupaText(18, 700, digits = true))
          Row(Modifier.height(5.dp), Arrangement.spacedBy(3.dp), Alignment.CenterVertically) {
            repeat(minOf(stops.size, 4)) { Box(Modifier.size(3.dp).background(Tupa.colors.muted, CircleShape)) }
          }
        }
      }
    }
  }
}

/** A few lines about a sight. A longer text opens with one tap. */
@Composable
fun Introduction(text: String) {
  val t = LocalFormats.current.t
  var open by remember { mutableStateOf(false) }
  var long by remember { mutableStateOf(false) }
  Column(
    Modifier.clickable(enabled = long, interactionSource = null, indication = null) { open = !open }
      .animateContentSize(TupaTokens.Motion.morph()),
    Arrangement.spacedBy(4.dp),
  ) {
    Text(
      text,
      style = tupaText(15),
      maxLines = if (open) Int.MAX_VALUE else 4,
      // The rest is one tap away, and the word below says so.
      overflow = TextOverflow.Clip,
      onTextLayout = { if (!open) long = it.hasVisualOverflow },
    )
    if (long) {
      val turn by animateFloatAsState(if (open) 180f else 0f, label = "turn")
      Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(t(if (open) "ideas.less" else "common.more"), style = tupaText(14, 600, Tupa.colors.muted))
        Icon(TupaIcon.Down, Modifier.rotate(turn), size = 14.dp, color = Tupa.colors.muted)
      }
    }
  }
}

/** Whom to thank for the photo and the text. */
@Composable
fun SightCredit(sight: WorldLandmark) {
  val t = LocalFormats.current.t
  val links = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
  val text = buildAnnotatedString {
    sight.photo?.let { photo ->
      for (piece in t.pieces("stop.photoCredit", mapOf("author" to photo.author, "license" to photo.license))) {
        val address =
          when (piece.tag) {
            null -> null
            "person" -> photo.sourceUrl
            else -> photo.licenseUrl
          }
        if (address == null) append(piece.text)
        else withLink(LinkAnnotation.Url(address, links)) { append(piece.text) }
      }
    }
    sight.summary?.let {
      if (sight.photo != null) append(" · ")
      withLink(LinkAnnotation.Url(it.url, links)) { append(t("stop.wikipedia")) }
    }
  }
  Text(text, style = tupaText(13, color = Tupa.colors.muted))
}
