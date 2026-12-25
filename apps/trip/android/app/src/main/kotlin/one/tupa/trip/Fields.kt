package one.tupa.trip.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.LocalTime
import kotlinx.coroutines.delay
import one.tupa.app.Face
import one.tupa.app.LocalOpen
import one.tupa.design.FormGroup
import one.tupa.design.Icon
import one.tupa.design.LineRow
import one.tupa.design.PickRow
import one.tupa.design.QuietButton
import one.tupa.design.TextRow
import one.tupa.design.TickRow
import one.tupa.design.TimeRow
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.took
import one.tupa.design.tupaText
import one.tupa.time.daysUntil
import one.tupa.trip.ExpenseValues
import one.tupa.trip.FormKey
import one.tupa.trip.Formats
import one.tupa.trip.Layers
import one.tupa.trip.StopKind
import one.tupa.trip.StopStatus
import one.tupa.trip.StopValues
import one.tupa.trip.TripPlan
import one.tupa.trip.flightNumber
import one.tupa.trip.fly
import one.tupa.trip.amountText
import one.tupa.trip.movedEnd
import one.tupa.trip.shareMistake
import one.tupa.trip.parseAmount
import one.tupa.trip.title
import one.tupa.world.WorldPlace

private val capitals = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false)
private val sentences = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)

/** The fields of a plan or an idea below its name and kind. An idea is a plan without a day. */
@Composable
fun StopFields(
  plan: TripPlan,
  form: Layers<StopValues>,
  onChange: (Layers<StopValues>) -> Unit,
  /** A place names a plan that has no name yet. */
  title: String,
  onTitle: (String) -> Unit,
  /** The plan as it was saved. */
  own: String? = null,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val halfDays = formats.days.halfDays
  val kind = form[StopValues.Kind]
  val day = form[StopValues.Day]
  val journey = kind == StopKind.Flight || kind == StopKind.Train
  fun <T> set(key: FormKey<StopValues, T>, value: T) = onChange(form.with(key, value))

  @Composable
  fun line(
    label: String,
    key: FormKey<StopValues, String?>,
    example: String = "common.optional",
    options: KeyboardOptions = sentences,
  ) =
    LineRow(
      t(label),
      form[key].orEmpty(),
      { set(key, it.ifEmpty { null }) },
      Modifier.took(form.isRead(key)),
      t(example),
      options,
    )

  if (journey) {
    FormGroup {
      line("form.number", StopValues.Number, "form.numberExample", capitals)
      line("form.seat", StopValues.Seat, options = capitals)
      val number = flightNumber(form[StopValues.Number])
      if (kind == StopKind.Flight && day != null && number != null) {
        FlightLookup(number, day) { flight ->
          if (title.isBlank()) onTitle(flight.title)
          onChange(form.fly(flight, flight.from.terminal?.let { t("form.terminal", "name" to it) }))
        }
      }
    }
  }
  // A sentence may name a day around the trip.
  val days = (plan.days.map { it.day } + listOfNotNull(day)).distinct().sorted()
  if (days.isNotEmpty()) {
    FormGroup {
      PickRow(
        t("form.when"),
        listOf<Pair<LocalDate?, String>>(null to t("form.someday")) + days.map { it to formats.named(it) },
        day,
        Modifier.took(form.isRead(StopValues.Day)),
      ) {
        set(StopValues.Day, it)
      }
      if (day != null && kind == StopKind.Stay) {
        val left = plan.days.lastOrNull()?.day?.let(day::daysUntil) ?: 0
        val chosen = form[StopValues.Nights] ?: plan.usualNights(day)
        val nights = ((1..maxOf(1, left)) + chosen).distinct().sorted()
        PickRow(
          t("form.leave"),
          nights.map { it to formats.named(day.plusDays(it.toLong())) },
          chosen,
          Modifier.took(form.isRead(StopValues.Nights)),
        ) {
          set(StopValues.Nights, it)
        }
        val taken = plan.otherStay(day, chosen, own).takeIf { form.values.details.status != StopStatus.Maybe }
        if (taken != null)
          Text(
            t("form.sameNights", "title" to taken.title),
            Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
            style = tupaText(14, color = Tupa.colors.muted),
          )
      }
      val time = form[StopValues.Time]
      // Without a day it only shows what is known, so that nothing is kept without a word.
      if (day != null || time != null) {
        TimeRow(
          t("form.time"),
          time,
          LocalTime.of(if (kind == StopKind.Stay) 15 else 10, 0),
          timeLabels("trip.anytime"),
          halfDays,
          formats.days::clock,
          Modifier.took(form.isRead(StopValues.Time)),
        ) {
          // Dinner an hour later also ends an hour later.
          val end = form.values.movedEnd(it)
          onChange(form.with(StopValues.Time, it).with(StopValues.EndTime, end))
        }
        if (time != null) {
          TimeRow(
            t("form.endTime"),
            form[StopValues.EndTime],
            if (kind == StopKind.Stay) LocalTime.of(11, 0) else time.plusHours(1),
            timeLabels("form.noEnd"),
            halfDays,
            formats.days::clock,
            Modifier.took(form.isRead(StopValues.EndTime)),
          ) {
            set(StopValues.EndTime, it)
          }
        }
      }
    }
  }
  val place = form[StopValues.Place]
  // Only what someone types, or a sentence says, is looked up.
  var asked by remember { mutableStateOf("") }
  val said = place.takeIf { form.isRead(StopValues.Place) }.orEmpty()
  LaunchedEffect(said) { if (said.isNotEmpty()) asked = said }
  FormGroup {
    TextRow(
      t("form.place"),
      place,
      {
        asked = it
        // Typing another place forgets where the last one was.
        onChange(form.with(StopValues.Place, it).with(StopValues.Spot, Triple(null, null, null)))
      },
      Modifier.took(form.isRead(StopValues.Place)),
      options = sentences,
    )
    for (found in placesFor(asked, plan)) {
      PlaceRow(found) {
        asked = ""
        val spot = Triple(found.detail, found.latitude, found.longitude)
        onChange(form.with(StopValues.Place, found.name).with(StopValues.Spot, spot))
        if (title.isBlank()) onTitle(found.name)
      }
    }
    form[StopValues.Spot].first?.let {
      Text(
        it,
        Modifier.padding(horizontal = 20.dp, vertical = 4.dp),
        style = tupaText(14, color = Tupa.colors.muted),
      )
    }
    TextRow(
      t("form.notes"),
      form[StopValues.Notes],
      { set(StopValues.Notes, it) },
      lines = 2,
      options = sentences,
    )
  }
  Booking(plan, form, onChange, isKnown = day == null) { label, key, example, options ->
    line(label, key, example, options)
  }
}

/** What most plans don't need. It stays closed until something in it is filled in. */
@Composable
private fun Booking(
  plan: TripPlan,
  form: Layers<StopValues>,
  onChange: (Layers<StopValues>) -> Unit,
  /** Shows only what is filled in, and offers no more. */
  isKnown: Boolean,
  line: @Composable (String, FormKey<StopValues, String?>, String, KeyboardOptions) -> Unit,
) {
  val t = LocalFormats.current.t
  val people = plan.trip.people
  val details = form.values.details
  val filled =
    details.status != null ||
      form[StopValues.Cost].isNotEmpty() ||
      form[StopValues.Going].size < people.size ||
      listOf(details.confirmation, details.link, details.carrier, details.provider, details.room)
        .any { !it.isNullOrEmpty() }
  // Once open it stays open, also when the last field is emptied.
  var open by remember { mutableStateOf(filled) }
  if (filled) open = true
  if (isKnown && !filled) return
  if (!open) {
    QuietButton(t("form.details"), Modifier.fillMaxWidth()) { open = true }
    return
  }
  FormGroup {
    PickRow(
      t("form.status"),
      StopStatus.entries.map { it to t("status." + it.id) },
      details.status ?: StopStatus.Planned,
      Modifier.took(form.isRead(StopValues.Status)),
    ) {
      onChange(form.with(StopValues.Status, it.takeIf { it != StopStatus.Planned }))
    }
    LineRow(
      t("form.price"),
      form[StopValues.Cost],
      { onChange(form.with(StopValues.Cost, it)) },
      Modifier.took(form.isRead(StopValues.Cost)),
      t("common.optional"),
      KeyboardOptions(keyboardType = KeyboardType.Decimal),
    ) {
      // Its letters end where the other values end.
      val likely = listOf(plan.trip.details.currency)
      CurrencyButton(form[StopValues.Currency], likely, Modifier.offset(x = 16.dp)) {
        onChange(form.with(StopValues.Currency, it))
      }
    }
    val kind = form[StopValues.Kind]
    if (kind == StopKind.Flight || kind == StopKind.Train) {
      line("form.carrier", StopValues.Carrier, "form.carrierExample", sentences)
    }
    if (kind == StopKind.Stay) line("form.room", StopValues.Room, "common.optional", sentences)
    line("form.provider", StopValues.Provider, "form.providerExample", sentences)
    line("form.confirmation", StopValues.Confirmation, "common.optional", capitals)
    line(
      "form.link",
      StopValues.Link,
      "common.optional",
      KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false),
    )
  }
  if (people.size > 1) {
    FormGroup(title = t("form.who")) {
      val going = form[StopValues.Going]
      people.forEachIndexed { index, person ->
        TickRow(
          person.id in going,
          { on ->
            onChange(form.with(StopValues.Going, if (on) going + person.id else going - person.id))
          },
        ) {
          Named(plan, index)
        }
      }
    }
  }
}

@Composable
private fun Named(plan: TripPlan, index: Int) {
  Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
    Face(plan.trip.looks[index], index, 34.dp)
    Text(plan.trip.people[index].name, style = tupaText(17))
  }
}

/** Friday, and which one. */
private fun Formats.named(day: LocalDate) = days.short(day) + "   " + days.weekday(day)

/** What the map service of the server knows by this name, near the trip. */
@Composable
private fun placesFor(name: String, plan: TripPlan): List<WorldPlace> {
  val world = LocalOpen.current.world
  val language = LocalFormats.current.t.language
  var found by remember { mutableStateOf(emptyList<WorldPlace>()) }
  val near = plan.trip.destinations.firstOrNull()
  LaunchedEffect(name, language) {
    if (name.isBlank()) {
      found = emptyList()
      return@LaunchedEffect
    }
    // Nobody waits for the places of half a word.
    delay(260)
    found = world.places(name, language, near?.latitude, near?.longitude).take(5)
  }
  return found
}

@Composable
private fun PlaceRow(place: WorldPlace, onClick: () -> Unit) {
  Row(
    Modifier.fillMaxWidth()
      .clickable(role = Role.Button, onClick = onClick)
      .heightIn(min = 52.dp)
      .padding(horizontal = 20.dp, vertical = 6.dp),
    Arrangement.spacedBy(12.dp),
    Alignment.CenterVertically,
  ) {
    Icon(TupaIcon.Pin, size = 22.dp)
    Column {
      Text(place.name, style = tupaText(16, 600))
      place.detail?.let { Text(it, style = tupaText(14, color = Tupa.colors.muted)) }
    }
  }
}

/** Everything about an expense. Its [title] is only here when it has no other place. */
@Composable
fun ExpenseFields(
  plan: TripPlan,
  form: Layers<ExpenseValues>,
  onChange: (Layers<ExpenseValues>) -> Unit,
  title: Pair<String, (String) -> Unit>? = null,
  /** Money that came back has nothing else to say. */
  amountOnly: Boolean = false,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val people = plan.trip.people
  val currency = form[ExpenseValues.Currency]
  FormGroup {
    Row(
      Modifier.took(form.isRead(ExpenseValues.Cost)).fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 4.dp, bottom = 4.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      val large = tupaText(44, 700, tight = true, digits = true)
      BasicTextField(
        form[ExpenseValues.Cost],
        { onChange(form.with(ExpenseValues.Cost, it)) },
        Modifier.weight(1f).semantics { contentDescription = t("form.amount") },
        textStyle = large.copy(color = Tupa.colors.ink),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        singleLine = true,
        cursorBrush = SolidColor(Tupa.colors.ink),
      ) { field ->
        Box(contentAlignment = Alignment.CenterStart) {
          if (form[ExpenseValues.Cost].isEmpty()) {
            Text("0", style = large.copy(color = Tupa.colors.muted.copy(alpha = 0.6f)))
          }
          field()
        }
      }
      CurrencyButton(
        currency,
        listOf(plan.trip.details.currency) + plan.expenses.map { it.purchase.currency },
      ) {
        onChange(form.with(ExpenseValues.Currency, it))
      }
    }
    if (title != null) {
      TextRow(t("form.expenseTitle"), title.first, title.second, example = t("form.expenseExample"), options = sentences)
    }
    if (!amountOnly) {
      DateRow(t("form.when"), form[ExpenseValues.Day], plan, Modifier.took(form.isRead(ExpenseValues.Day))) {
        onChange(form.with(ExpenseValues.Day, it))
      }
    }
  }
  if (amountOnly || people.size < 2) return
  FormGroup(title = t("form.payer")) {
    Row(
      Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
      Arrangement.spacedBy(8.dp),
    ) {
      people.forEachIndexed { index, person ->
        val on = form[ExpenseValues.Payer] == person.id
        Column(
          Modifier.clickable(interactionSource = null, indication = null, role = Role.RadioButton) {
              onChange(form.with(ExpenseValues.Payer, person.id))
            }
            .semantics { selected = on }
            .widthIn(min = 64.dp),
          Arrangement.spacedBy(5.dp),
          Alignment.CenterHorizontally,
        ) {
          val ring = if (on) Tupa.colors.ink else Tupa.colors.ink.copy(alpha = 0f)
          Box(Modifier.border(2.5.dp, ring, CircleShape).padding(4.dp)) {
            Face(plan.trip.looks[index], index, 48.dp)
          }
          Text(
            person.name,
            style = tupaText(13, if (on) 600 else 400, if (on) Tupa.colors.ink else Tupa.colors.muted),
          )
        }
      }
    }
  }
  val sharing = form[ExpenseValues.SharedBy]
  val own = form[ExpenseValues.Own]
  val split = form.values.split
  FormGroup(title = t("form.sharedBy")) {
    people.forEachIndexed { index, person ->
      Row(verticalAlignment = Alignment.CenterVertically) {
        TickRow(
          person.id in sharing,
          { on ->
            onChange(form.with(ExpenseValues.SharedBy, if (on) sharing + person.id else sharing - person.id))
          },
          Modifier.weight(1f),
        ) {
          Named(plan, index)
        }
        if (own != null && person.id in sharing) {
          // Until someone has an amount of their own, it shows what the others leave.
          val rest = split?.first?.find { it.participant == person.id }?.minor
          ShareField(
            own[person.id].orEmpty(),
            rest?.let { amountText(it, currency) } ?: "0",
            t("form.shareOf", "name" to person.name),
          ) { text ->
            val after = if (text.isEmpty()) own - person.id else own + (person.id to text)
            onChange(form.with(ExpenseValues.Own, after))
          }
        }
      }
    }
    val mistake = form.values.shareMistake
    Row(
      Modifier.fillMaxWidth().padding(start = 20.dp, end = 4.dp),
      Arrangement.SpaceBetween,
      Alignment.CenterVertically,
    ) {
      Text(
        when {
          mistake != null -> formats.problem(mistake)
          split == null || own != null -> ""
          else -> t("form.each", "amount" to formats.money(split.first.minOf { it.minor }, currency))
        },
        Modifier.weight(1f),
        style =
          tupaText(15, 600, if (mistake == null) Tupa.colors.muted else Tupa.colors.danger, digits = true),
      )
      if (own != null || sharing.size > 1) {
        QuietButton(t(if (own == null) "form.uneven" else "form.even")) {
          onChange(form.with(ExpenseValues.Own, if (own == null) emptyMap() else null))
        }
      }
    }
  }
}

/** What one person pays, at the end of their line. */
@Composable
private fun ShareField(text: String, rest: String, label: String, onChange: (String) -> Unit) {
  val style = tupaText(17, 600, digits = true).copy(textAlign = TextAlign.End)
  BasicTextField(
    text,
    onChange,
    Modifier.padding(end = 20.dp).width(96.dp).semantics { contentDescription = label },
    textStyle = style.copy(color = Tupa.colors.ink),
    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
    singleLine = true,
    cursorBrush = SolidColor(Tupa.colors.ink),
  ) { field ->
    Box(Modifier.heightIn(min = 48.dp), Alignment.CenterEnd) {
      if (text.isEmpty()) Text(rest, style = style.copy(color = Tupa.colors.muted))
      field()
    }
  }
}

/** The day of a cost. Most are on a day of the trip, so those are the choices. */
@Composable
private fun DateRow(
  label: String,
  day: LocalDate,
  plan: TripPlan,
  modifier: Modifier,
  onSelect: (LocalDate) -> Unit,
) {
  val formats = LocalFormats.current
  // Tickets are often paid weeks before, so today is there too.
  val today = LocalDate.now()
  val days = (plan.days.map { it.day } + day + today).distinct().sorted()
  PickRow(label, days.map { it to formats.named(it) }, day, modifier, onSelect)
}
