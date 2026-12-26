package one.tupa.trip.app

import android.graphics.BitmapFactory
import android.icu.util.Currency as IcuCurrency
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.ZoneId
import java.util.Currency
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.ui.platform.LocalContext
import one.tupa.app.MiddleWords
import one.tupa.app.MiddleSheet
import one.tupa.app.OwnPicture
import one.tupa.app.Face
import one.tupa.app.LocalNotices
import one.tupa.app.LocalOpen
import one.tupa.app.LocalSpeech
import one.tupa.app.PersonLook
import one.tupa.app.PhotoCredit
import one.tupa.app.PhotoPicture
import one.tupa.app.calendarWords
import one.tupa.app.rememberPicturePicker
import one.tupa.design.FittingText
import one.tupa.design.FormGroup
import one.tupa.design.FormSheet
import one.tupa.design.HoldButton
import one.tupa.design.Icon
import one.tupa.design.LineRow
import one.tupa.design.LongChoice
import one.tupa.design.QuietButton
import one.tupa.design.RangeCalendar
import one.tupa.design.SceneCover
import one.tupa.design.TextRow
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.ValueRow
import one.tupa.design.edgeToEdge
import one.tupa.design.formFill
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.time.daysUntil
import one.tupa.trip.Checked
import one.tupa.trip.DatesNote
import one.tupa.trip.SceneChoice
import one.tupa.trip.Trip
import one.tupa.trip.TripCover
import one.tupa.trip.TripDestination
import one.tupa.trip.TripDraft
import one.tupa.trip.TripInput
import one.tupa.trip.TripPlan
import one.tupa.trip.addPeople
import one.tupa.trip.createTrip
import one.tupa.trip.destination
import one.tupa.trip.onceMore
import one.tupa.trip.placesIn
import one.tupa.trip.removeTrip
import one.tupa.trip.updateTrip
import one.tupa.world.Cities
import one.tupa.world.City
import one.tupa.world.WorldPhoto

private val names = KeyboardOptions(KeyboardCapitalization.Words, imeAction = ImeAction.Done)

/**
 * A new trip, or the frame of [plan]. The top of the sheet already looks like the trip, and its name
 * is typed right there.
 */
@Composable
fun TripForm(
  plan: TripPlan?,
  store: RecordStore,
  onClosed: (left: TripDraft?) -> Unit,
  /** What was in it when it was closed by mistake. */
  left: TripDraft? = null,
  /** The trip that a new one repeats. */
  like: TripPlan? = null,
  /** A new trip opens once it is there. */
  onMade: (String) -> Unit = {},
  onRemoved: () -> Unit = {},
) {
  val formats = LocalFormats.current
  val t = formats.t
  val notices = LocalNotices.current
  val world = LocalOpen.current.world
  val scope = rememberCoroutineScope()
  val home = homeCurrency()
  val start = remember {
    when {
      like != null -> TripDraft.like(like, home, LocalDate.now(like.trip.timeZone))
      plan != null -> TripDraft.of(plan, home)
      else -> TripDraft(home = home)
    }
  }
  var draft by remember { mutableStateOf(left ?: start) }
  var done by remember { mutableStateOf(false) }
  var undo: (() -> Unit)? = null
  LaunchedEffect(draft.places.firstOrNull()) {
    val place = draft.places.firstOrNull()
    draft = draft.copy(offered = if (place == null) emptyList() else world.photos(place.searchName()))
  }
  val locale = formats.days.locale
  LaunchedEffect(draft.title) {
    if (!draft.asksTitle) return@LaunchedEffect
    val words = draft.title.trim()
    if (draft.guessed != null && !words.equals(draft.guessed?.name, ignoreCase = true)) {
      draft = draft.guessing(null)
    }
    if (words.length !in 2..48 || words.split(' ').size > 5) return@LaunchedEffect
    delay(650)
    val found = withContext(Dispatchers.Default) { Cities.all.named(words, locale) }
    if (found != null) draft = draft.guessing(found.destination)
  }
  FormSheet(
    draft.title.trim().ifEmpty { t(if (plan == null) "form.newTrip" else "form.editTrip") },
    formLabels(),
    { onClosed(draft.takeUnless { done || it.says(start) }) },
    save = {
      when (val checked = draft.input()) {
        is Checked.Mistake -> formats.problem(checked)
        is Checked.Ready -> {
          checked.input.photo?.takeIf { it.id != plan?.trip?.photo?.id }?.let {
            scope.launch { world.use(it) }
          }
          if (plan == null) {
            val made = store.createTrip(checked.input, listOf(t("form.me")) + draft.people)
            val copies = like?.onceMore(checked.input.details).orEmpty()
            if (copies.isNotEmpty()) store.write(made.zoneId, copies)
            onMade(made.id)
          } else {
            store.updateTrip(plan, checked.input)?.let {
              notices.show(t("form.newDates"), t("common.undo"), it)
            }
            store.addPeople(plan.trip, draft.people)
          }
          done = true
          null
        }
      }
    },
    ready = draft.isReady,
    cover = { Cover(draft, { draft = it }) },
  ) { dismiss ->
    Looks(draft) { draft = it }
    Destinations(draft) { draft = it }
    Dates(draft) { draft = it }
    if (like != null) {
      val quiet = tupaText(14, color = Tupa.colors.muted)
      Text(t("form.onceMore"), Modifier.padding(horizontal = 20.dp), style = quiet)
    }
    Companions(draft) { draft = it }
    Details(draft) { draft = it }
    if (plan != null) {
      HoldButton(t("common.deleteHold")) {
        done = true
        undo = store.removeTrip(plan)
        dismiss()
        onRemoved()
        notices.show(t("common.deleted"), t("common.undo")) { undo?.invoke() }
      }
    }
  }
}

/** Photo services know places best by their English name. */
internal suspend fun TripDestination.searchName(): String {
  val (north, east) = (latitude ?: return name) to (longitude ?: return name)
  return withContext(Dispatchers.Default) {
    val city = Cities.all.nearest(north, east, Locale.ENGLISH)
    // Another town nearby has other photos.
    val near = kotlin.math.abs(city.latitude - north) < 0.1 && kotlin.math.abs(city.longitude - east) < 0.1
    if (near) city.name else name
  }
}

@Composable
private fun DraftPicture(draft: TripDraft, modifier: Modifier) {
  val own = (draft.own as? TripDraft.Own.New)?.picture
  when {
    draft.look != TripDraft.Look.OwnPicture ->
      Crossfade(draft.photo to draft.scene, modifier, tween(420), label = "look") { (photo, scene) ->
        PhotoPicture(photo, Modifier.fillMaxSize()) { SceneCover(scene.id, Modifier.fillMaxSize(), tall = false) }
      }
    own != null -> {
      val picture =
        remember(own) { BitmapFactory.decodeByteArray(own.file, 0, own.file.size)?.asImageBitmap() }
      picture?.let { Image(it, null, modifier, contentScale = ContentScale.Crop) }
    }
    else -> draft.plan?.let { TripPicture(it.trip, modifier, tall = false) }
  }
}

/** The top of the trip as it will look. */
@Composable
private fun Cover(draft: TripDraft, onChange: (TripDraft) -> Unit) {
  val formats = LocalFormats.current
  val t = formats.t
  val focus = LocalFocusManager.current
  val shade = Tupa.colors.shade
  Box(Modifier.fillMaxWidth().heightIn(min = 290.dp), Alignment.BottomStart) {
    DraftPicture(draft, Modifier.matchParentSize())
    Box(
      Modifier.matchParentSize()
        .background(
          Brush.verticalGradient(
            0f to shade.copy(alpha = 0.4f),
            0.36f to shade.copy(alpha = 0.06f),
            1f to shade.copy(alpha = 0.7f),
          )
        )
    )
    Column(
      Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(top = 120.dp, bottom = 22.dp),
      Arrangement.spacedBy(6.dp),
    ) {
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(TupaIcon.Edit, size = 16.dp)
        Text(t("form.tripTitle"), style = tupaText(13, 600))
      }
      val shown = draft.shownTitle
      val style = tupaText(if (shown.length > 16) 30 else 36, 700, tight = true)
      BasicTextField(
        draft.title,
        // A name has one line, however long.
        { onChange(draft.copy(title = it.replace('\n', ' '))) },
        Modifier.fillMaxWidth().semantics { contentDescription = t("form.tripTitle") },
        textStyle = style.copy(color = Tupa.colors.ink),
        keyboardOptions = names,
        keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
        maxLines = 3,
        cursorBrush = SolidColor(Tupa.colors.ink),
      ) { field ->
        Box {
          if (draft.title.isEmpty()) Text(shown.ifEmpty { t("form.nameTrip") }, style = style)
          field()
        }
      }
      draft.start?.let {
        Text(formats.days.range(it, draft.end ?: it), style = tupaText(15, 600))
      }
    }
  }
}

/** Photos of the place first, then the drawings. They are one choice. */
@Composable
private fun Looks(draft: TripDraft, onChange: (TripDraft) -> Unit) {
  val t = LocalFormats.current.t
  val notices = LocalNotices.current
  val world = LocalOpen.current.world
  val scope = rememberCoroutineScope()
  val now by androidx.compose.runtime.rememberUpdatedState(draft)
  var searching by remember { mutableStateOf(false) }
  var words by remember { mutableStateOf("") }
  var none by remember { mutableStateOf(false) }
  val context = LocalContext.current
  val store = LocalOpen.current.store
  // The own picture as it came. A part of it can be chosen again and again.
  var whole by remember { mutableStateOf<OwnPicture?>(null) }
  var adjusts by remember { mutableStateOf(false) }
  val take = { picture: OwnPicture ->
    val cover = TripCover(picture.width, picture.height, picture.color)
    val own = TripDraft.Own.New(TripInput.OwnPicture(picture.file, cover))
    onChange(now.copy(own = own, look = TripDraft.Look.OwnPicture))
  }
  val pick = rememberPicturePicker { picture ->
    if (picture == null) notices.show(t("photo.unreadable"))
    else {
      whole = picture
      take(picture)
    }
  }
  // The picture that the trip has already comes from its file.
  val adjust = {
    scope.launch {
      if (whole == null) {
        val new = (now.own as? TripDraft.Own.New)?.picture
        val trip = now.plan?.trip
        val file = new?.file ?: trip?.assetId?.let { store?.file(it, trip.zoneId) }
        val cover = new?.cover ?: trip?.cover
        if (file != null && cover != null) {
          whole = OwnPicture(file, cover.width, cover.height, cover.color)
        }
      }
      if (whole == null) notices.show(t("photo.unreadable")) else adjusts = true
    }
  }
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    if (draft.photos.isNotEmpty() || searching) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Caption(t("form.photo"), Modifier.weight(1f))
        Row(
          Modifier.clip(CircleShape)
            .clickable(role = Role.Button) { searching = !searching }
            .heightIn(min = 44.dp)
            .padding(horizontal = 12.dp),
          Arrangement.spacedBy(6.dp),
          Alignment.CenterVertically,
        ) {
          Icon(if (searching) TupaIcon.Close else TupaIcon.Search, size = 18.dp)
          Text(t(if (searching) "common.close" else "form.searchPhotos"), style = tupaText(14, 600))
        }
      }
    }
    AnimatedVisibility(searching, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
      FormGroup {
        TextRow(
          t("form.searchPhotos"),
          words,
          { words = it },
          options = KeyboardOptions(imeAction = ImeAction.Search),
          actions =
            KeyboardActions(
              onSearch = {
                scope.launch {
                  val found = world.photos(words)
                  none = found.isEmpty()
                  if (found.isNotEmpty()) onChange(now.copy(offered = found))
                }
              }
            ),
        )
        if (none) {
          Text(
            t("form.noPhotos"),
            Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
            style = tupaText(15, color = Tupa.colors.muted),
          )
        }
      }
    }
    // The strip goes from edge to edge of the sheet.
    Row(
      Modifier.edgeToEdge()
        .horizontalScroll(rememberScrollState())
        .padding(horizontal = 16.dp, vertical = 4.dp),
      Arrangement.spacedBy(10.dp),
    ) {
      Column(
        Modifier.pressable(onClick = pick)
          .size(104.dp, 74.dp)
          .background(formFill, RoundedCornerShape(TupaTokens.Radius.Field)),
        Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
        Alignment.CenterHorizontally,
      ) {
        Icon(TupaIcon.Camera, size = 24.dp)
        Text(t("photo.own"), style = tupaText(13, 600), textAlign = TextAlign.Center)
      }
      if (draft.own != null) {
        val on = draft.look == TripDraft.Look.OwnPicture
        Option(t("photo.own"), on, { onChange(draft.copy(look = TripDraft.Look.OwnPicture)) }) {
          DraftPicture(draft.copy(look = TripDraft.Look.OwnPicture), Modifier.fillMaxSize())
        }
      }
      draft.photos.forEachIndexed { index, photo ->
        val label = photo.alt ?: t("photo.number", "number" to index + 1)
        Option(
          label,
          draft.photo?.id == photo.id,
          { onChange(draft.copy(look = TripDraft.Look.Photo(photo))) },
        ) {
          PhotoPicture(photo, Modifier.fillMaxSize()) {}
        }
      }
      for (scene in SceneChoice.entries) {
        val on = draft.look != TripDraft.Look.OwnPicture && draft.photo == null && draft.scene == scene
        Option(
          t("form.drawingOf", "scene" to t("scene." + scene.id)),
          on,
          { onChange(draft.copy(look = TripDraft.Look.Drawing, chosenScene = scene)) },
        ) {
          SceneCover(scene.id, Modifier.fillMaxSize(), tall = false)
        }
      }
    }
    draft.photo?.let { PhotoCredit(it, Modifier.fillMaxWidth()) }
    if (draft.look == TripDraft.Look.OwnPicture) QuietButton(t("photo.adjust")) { adjust() }
  }
  whole?.takeIf { adjusts }?.let { picture ->
    val words =
      MiddleWords(
        t("photo.adjust"),
        t("photo.middle"),
        t("photo.point"),
        t("photo.wide"),
        t("photo.tall"),
        t("common.cancel"),
        t("common.save"),
      )
    MiddleSheet(picture, words, { adjusts = false }, take)
  }
}

@Composable
private fun Option(label: String, on: Boolean, onChoose: () -> Unit, picture: @Composable () -> Unit) {
  val mark by animateFloatAsState(if (on) 1f else 0f, TupaTokens.Motion.lift(), label = "on")
  val shape = RoundedCornerShape(14.dp)
  Box(
    Modifier.pressable(onClick = onChoose)
      .size(104.dp, 74.dp)
      .border(2.dp, Tupa.colors.ink.copy(alpha = mark.coerceIn(0f, 1f)), RoundedCornerShape(17.dp))
      .semantics {
        contentDescription = label
        selected = on
      },
    Alignment.Center,
  ) {
    Box(Modifier.fillMaxSize().padding(4.dp).clip(shape)) { picture() }
    Box(
      Modifier.alpha(mark.coerceIn(0f, 1f))
        .scale(0.5f + 0.5f * mark)
        .size(24.dp)
        .background(Tupa.colors.ink, CircleShape),
      Alignment.Center,
    ) {
      Icon(TupaIcon.Check, size = 14.dp, color = Tupa.colors.onInk)
    }
  }
}

@Composable
private fun Caption(text: String, modifier: Modifier = Modifier) {
  Text(
    text,
    modifier.padding(horizontal = 20.dp).semantics { heading() },
    style = tupaText(14, 600, Tupa.colors.muted),
  )
}

@Composable
private fun Destinations(draft: TripDraft, onChange: (TripDraft) -> Unit) {
  val formats = LocalFormats.current
  val t = formats.t
  val focus = LocalFocusManager.current
  var found by remember { mutableStateOf(emptyList<City>()) }
  LaunchedEffect(draft.query) {
    found =
      if (placesIn(draft.query).size != 1) emptyList()
      else withContext(Dispatchers.Default) { Cities.all.search(draft.query, formats.days.locale, 5) }
  }
  // On a small phone they would stand behind the keyboard, where nobody knows of them.
  val answers = remember { BringIntoViewRequester() }
  LaunchedEffect(found) {
    if (found.isEmpty()) return@LaunchedEffect
    // They have a place only once they are drawn, and all of their room only when the card has grown.
    withFrameNanos {}
    answers.bringIntoView()
    delay(400)
    answers.bringIntoView()
  }
  FormGroup(title = t("form.destination")) {
    for (place in draft.places) {
      Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 20.dp, end = 8.dp),
        Arrangement.spacedBy(12.dp),
        Alignment.CenterVertically,
      ) {
        Icon(TupaIcon.Pin, size = 22.dp)
        Column(Modifier.weight(1f).padding(vertical = 6.dp)) {
          Text(place.name, style = tupaText(17, 600))
          place.detail?.let { Text(it, style = tupaText(14, color = Tupa.colors.muted)) }
        }
        if (place != draft.places.first()) {
          Small(TupaIcon.ArrowUp, t("form.firstPlace")) { onChange(draft.leading(place)) }
        }
        Small(TupaIcon.Close, t("form.removePlace", "name" to place.name)) {
          onChange(draft.without(place))
        }
      }
    }
    Column(Modifier.bringIntoViewRequester(answers)) {
      TextRow(
        t("form.destination"),
        draft.query,
        { onChange(draft.copy(query = it)) },
        example = t(if (draft.places.isEmpty()) "form.destinationExample" else "common.add"),
        options = names,
        actions =
          KeyboardActions(
            onDone = {
              onChange(draft.settlePlace())
              focus.clearFocus()
            }
          ),
      )
      for (city in found) {
        Row(
          Modifier.fillMaxWidth()
            .clickable(role = Role.Button) {
              onChange(draft.adding(city.destination))
              focus.clearFocus()
            }
            .heightIn(min = 52.dp)
            .padding(horizontal = 20.dp, vertical = 6.dp),
          Arrangement.spacedBy(12.dp),
          Alignment.CenterVertically,
        ) {
          Icon(TupaIcon.Pin, size = 22.dp)
          Column {
            Text(city.name, style = tupaText(16, 600))
            city.detail?.let { Text(it, style = tupaText(14, color = Tupa.colors.muted)) }
          }
        }
      }
    }
  }
}

@Composable
private fun Small(icon: TupaIcon, label: String, onClick: () -> Unit) {
  Box(
    Modifier.pressable(depth = 0.9f, onClick = onClick).size(TupaTokens.Size.Touch),
    Alignment.Center,
  ) {
    Icon(icon, size = 20.dp, label = label, color = Tupa.colors.muted)
  }
}

@Composable
private fun Dates(draft: TripDraft, onChange: (TripDraft) -> Unit) {
  val formats = LocalFormats.current
  val t = formats.t
  val focus = LocalFocusManager.current
  var open by remember { mutableStateOf(false) }
  // The next tap in the calendar is the day of going home.
  var ending by remember { mutableStateOf(false) }
  val (start, end) = draft.start to (draft.end ?: draft.start)
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Row {
      Caption(t("form.dates"), Modifier.weight(1f))
      if (start != null && end != null) {
        Text(
          t("form.nights", "count" to start.daysUntil(end)),
          Modifier.padding(end = 20.dp),
          style = tupaText(14, color = Tupa.colors.muted),
        )
      }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      for ((label, day, ends) in listOf(Triple("form.arrive", start, false), Triple("form.goHome", end, true))) {
        val chosen = open && ending == ends
        DayTile(t(label), day, chosen, Modifier.weight(1f)) {
          focus.clearFocus()
          // Without an arrival there is no day to go home from.
          if (start == null) {
            ending = false
            open = !open || ends
          } else {
            open = !chosen
            ending = ends
          }
        }
      }
    }
    AnimatedVisibility(open, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
      FormGroup {
        RangeCalendar(start, end, calendarWords()) {
          val next = draft.choosing(it, ending)
          // The second day ends the choice, and the calendar waits for another first one.
          ending = !(ending && start != null && it >= start)
          onChange(next)
        }
        if (start != null) {
          QuietButton(t("form.noDates"), Modifier.fillMaxWidth()) {
            open = false
            ending = false
            onChange(draft.copy(start = null, end = null))
          }
        }
      }
    }
    val note = draft.datesNote
    // The words stay while they fade out.
    var said by remember { mutableStateOf(DatesNote(moves = true, rebook = null, leftOut = null)) }
    if (note != null) said = note
    AnimatedVisibility(note != null) {
      Column(Modifier.padding(horizontal = 20.dp), Arrangement.spacedBy(4.dp)) {
        val style = tupaText(14, color = Tupa.colors.muted)
        Text(t(if (said.moves) "form.moved" else "form.stayed"), style = style)
        said.rebook?.let { Text(t("form.rebook", "titles" to it), style = style) }
        said.leftOut?.let { Text(t("form.leftOut", "titles" to it), style = style) }
      }
    }
  }
}

/** Both open the same calendar. The one that the next tap there fills has a ring. */
@Composable
private fun DayTile(label: String, day: LocalDate?, chosen: Boolean, modifier: Modifier, onClick: () -> Unit) {
  val formats = LocalFormats.current
  val shape = RoundedCornerShape(TupaTokens.Radius.Card)
  val ring by animateFloatAsState(if (chosen) 1f else 0f, TupaTokens.Motion.lead(), label = "ring")
  Column(
    modifier
      .pressable(onClick = onClick)
      .background(formFill, shape)
      .border(1.5.dp, Tupa.colors.ink.copy(alpha = ring.coerceIn(0f, 1f)), shape)
      .heightIn(min = 104.dp)
      .padding(horizontal = 20.dp, vertical = 14.dp),
    Arrangement.spacedBy(4.dp),
  ) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
      Icon(TupaIcon.Calendar, size = 16.dp, color = Tupa.colors.muted)
      Text(label, style = tupaText(14, 600, Tupa.colors.muted))
    }
    if (day == null) FittingText(formats.t("form.noDates"), tupaText(17, 600))
    else {
      Text(formats.days.short(day), style = tupaText(24, 700, tight = true))
      Text(formats.days.weekdayLong(day), style = tupaText(14, color = Tupa.colors.muted))
    }
  }
}

@Composable
private fun Companions(draft: TripDraft, onChange: (TripDraft) -> Unit) {
  val t = LocalFormats.current.t
  val known = draft.plan?.trip?.looks ?: listOf(PersonLook(t("form.me"), null, null, ""))
  FormGroup(title = t("form.withPeople")) {
    Row(
      Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
      Arrangement.spacedBy(14.dp),
    ) {
      val all = known + draft.names.map { PersonLook(it, null, null, "") }
      all.forEachIndexed { index, person ->
        Column(
          Modifier.widthIn(min = 56.dp),
          Arrangement.spacedBy(6.dp),
          Alignment.CenterHorizontally,
        ) {
          val added = index - known.size
          val remove = t("form.remove", "name" to person.name)
          Box(
            if (added < 0) Modifier
            else
              Modifier.pressable { onChange(draft.copy(names = draft.names.filterIndexed { at, _ -> at != added })) }
                .semantics { contentDescription = remove }
          ) {
            Face(person, index, 48.dp)
            if (added >= 0) {
              Box(
                Modifier.align(Alignment.TopEnd).size(20.dp).background(Tupa.colors.ink, CircleShape),
                Alignment.Center,
              ) {
                Icon(TupaIcon.Close, size = 12.dp, color = Tupa.colors.onInk)
              }
            }
          }
          Text(person.name, style = tupaText(13, color = Tupa.colors.muted))
        }
      }
    }
    TextRow(
      t("form.addPerson"),
      draft.name,
      { onChange(draft.copy(name = it)) },
      options = names,
      // The keyboard stays for the next name.
      actions = KeyboardActions(onDone = { onChange(draft.addingName()) }),
    )
  }
}

private enum class Choosing { Currency, Zone }

@Composable
private fun Details(draft: TripDraft, onChange: (TripDraft) -> Unit) {
  val formats = LocalFormats.current
  val t = formats.t
  var choosing by remember { mutableStateOf<Choosing?>(null) }
  FormGroup {
    ValueRow(t("form.currency"), draft.currency) { choosing = Choosing.Currency }
    // Its city is enough here. The list says where it is.
    ValueRow(t("form.timeZone"), zoneText(draft.zone.substringAfterLast('/'))) { choosing = Choosing.Zone }
    LineRow(
      t("form.budget"),
      draft.budget,
      { onChange(draft.copy(budget = it)) },
      example = t("common.optional"),
      options = KeyboardOptions(keyboardType = KeyboardType.Decimal),
    )
  }
  when (choosing) {
    null -> Unit
    Choosing.Currency ->
      LongChoice(
        t("form.currency"),
        t("common.close"),
        remember { allCurrencies(formats.days.locale) },
        draft.currency,
        { choosing = null },
      ) {
        onChange(draft.copy(chosenCurrency = it))
      }
    Choosing.Zone ->
      LongChoice(
        t("form.timeZone"),
        t("common.close"),
        remember(draft.zone) {
          // A record may hold an older name.
          (ZoneId.getAvailableZoneIds().filter { '/' in it && !it.startsWith("Etc/") && !it.startsWith("SystemV/") } +
              draft.zone)
            .distinct()
            .sorted()
            .map { it to zoneText(it) }
        },
        draft.zone,
        { choosing = null },
      ) {
        onChange(draft.copy(chosenZone = it))
      }
  }
}

private fun zoneText(zone: String) = zone.replace('_', ' ')

/** Every currency in use, with its name. */
fun allCurrencies(locale: Locale, now: Date = Date()): List<Pair<String, String>> =
  Currency.getAvailableCurrencies()
    // Java also lists money of the past, such as the peseta.
    .filter { it.numericCode in 1..998 && IcuCurrency.isAvailable(it.currencyCode, now, now) }
    .sortedBy { it.currencyCode }
    .map { it.currencyCode to it.currencyCode + "   " + it.getDisplayName(locale) }
