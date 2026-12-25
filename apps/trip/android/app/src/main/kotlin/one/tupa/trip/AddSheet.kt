package one.tupa.trip.app

import android.text.format.DateFormat
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Instant
import java.util.Locale
import kotlinx.coroutines.delay
import one.tupa.app.Dictation
import one.tupa.app.LocalNotices
import one.tupa.app.LocalOpen
import one.tupa.app.MicrophoneButton
import one.tupa.app.rememberDictation
import one.tupa.design.FormGroup
import one.tupa.design.FormSheet
import one.tupa.design.Icon
import one.tupa.design.QuietButton
import one.tupa.design.Tupa
import one.tupa.design.SoftButton
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.formFill
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.time.clock
import one.tupa.time.day
import one.tupa.trip.AddDraft
import one.tupa.trip.AddKind
import one.tupa.trip.Checked
import one.tupa.trip.ExpenseValues
import one.tupa.trip.Formats
import one.tupa.trip.Layers
import one.tupa.trip.LinkContent
import one.tupa.trip.SaidTrip
import one.tupa.trip.StopValues
import one.tupa.trip.TripPlan
import one.tupa.trip.addStop
import one.tupa.trip.addTask
import one.tupa.trip.ideasFor
import one.tupa.trip.input
import one.tupa.trip.of
import one.tupa.trip.parseAmount
import one.tupa.trip.refundable
import one.tupa.trip.remove
import one.tupa.trip.saveExpense
import one.tupa.trip.schedule
import one.tupa.trip.sentenceContext

/**
 * Everything that is added to a trip starts here. A line fills in the form below it. The same form
 * can be filled in by hand, and what someone chose by hand stays.
 */
@Composable
fun AddSheet(
  plan: TripPlan,
  store: RecordStore,
  ask: TripSheet.Add,
  /** What was in it when it was closed by mistake. */
  left: AddDraft?,
  /** What was said about it, if anything. */
  onNewTrip: (SaidTrip?) -> Unit,
  /** The line held more than one thing, and the next one is in this. */
  onNext: (TripSheet) -> Unit,
  /** The day belongs to another trip. */
  others: OtherTrips?,
  /** A plan is on its day now. */
  onAdded: (String) -> Unit,
  onClosed: (left: AddDraft?) -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val notices = LocalNotices.current
  val focus = LocalFocusManager.current
  val openLink = LocalOpenLink.current
  val home = homeCurrency()
  val start = remember {
    val today = Instant.now().day(plan.trip.timeZone)
    AddDraft(
      plan.sentenceContext(
        home,
        monthFirst(),
        today,
        // On another day of the trip a small hour belongs to that day.
        Instant.now().clock(plan.trip.timeZone).takeIf { ask.day == null || ask.day == today },
      ),
      Layers(StopValues.of(plan, home, ask.day, ask.time)),
      Layers(ExpenseValues.of(plan, home)),
      chosen = ask.kind,
      isHome = ask.isHome,
    )
  }
  var draft by remember { mutableStateOf(left ?: start.write(ask.line)) }
  var done by remember { mutableStateOf(false) }
  var saved by remember { mutableStateOf(false) }
  val voice = rememberDictation()
  // The form opens as soon as there is something to put in it.
  var shown by remember {
    mutableStateOf(ask.time != null || (ask.kind != null && ask.kind != AddKind.Task))
  }
  if (draft.wantsForm) shown = true
  LaunchedEffect(draft.text, voice.listening) {
    if (voice.listening) return@LaunchedEffect
    // Someone who pauses has written something worth a form.
    delay(700)
    if (draft.text.isNotBlank() && draft.kind != AddKind.Task) shown = true
  }
  // What stood there before someone spoke.
  var before by remember { mutableStateOf("") }
  LaunchedEffect(voice.text, voice.listening) {
    if (voice.text.isNotEmpty()) draft = draft.hear(voice.text, before)
    // The last words may come after the end.
    if (!voice.listening) draft = draft.settle()
  }
  // A model reads the words too, if there is one.
  val understanding = LocalOpen.current.understanding
  val reader by understanding.reader.collectAsStateWithLifecycle()
  val words = draft.words.takeIf { reader != null && !voice.listening }
  LaunchedEffect(words) {
    if (words == null) return@LaunchedEffect
    // Every letter would be too often.
    delay(700)
    draft.ask(words, understanding)?.let { draft = draft.accept(it, words) }
  }
  // Money that came back makes the expense smaller that it belongs to.
  val spent = draft.expense.values
  val minor = parseAmount(spent.price, spent.currency)
  val lowered =
    if (draft.isMoneyBack) plan.expenses.refundable(draft.name, spent.currency, minor ?: 0)
    else emptyList()
  FormSheet(
    if (ask.isHome) plan.trip.title else t("add.title"),
    formLabels(if (draft.journey != null) "nav.trip" else "common.add"),
    {
      val rest = draft.rest.takeIf { saved && it.isNotEmpty() }
      if (rest == null) onClosed(draft.takeUnless { done || it.says(start) })
      else {
        // It goes on where this one was, until a plan names another day.
        onNext(TripSheet.Add(draft.stop.values.day ?: ask.day, isHome = ask.isHome, line = rest))
      }
    },
    save = {
      val journey = draft.journey
      if (journey != null) {
        done = true
        onNewTrip(journey)
        null
      } else if (draft.isMoneyBack && draft.name.isNotEmpty()) {
        t(if (lowered.isEmpty()) "add.refundNone" else "add.refund")
      } else draft.save(plan, store, formats, onAdded) { words, undo ->
        done = true
        saved = true
        // From the first screen it is not in sight which trip it went to.
        val told = if (ask.isHome) "${plan.trip.title}\u00a0· $words" else words
        notices.show(told, formats.t("common.undo"), undo)
      }
    },
    ready = draft.isReady,
  ) { dismiss ->
    val write = { text: String ->
      // A link from an assistant or a friend can be pasted here as well.
      if (LinkContent.isLink(text)) {
        done = true
        dismiss()
        openLink(text)
      } else {
        // Typing ends what was said, so that late words do not replace it.
        if (voice.phase != Dictation.Phase.Idle || voice.text.isNotEmpty()) voice.cancel()
        draft = draft.write(text)
      }
    }
    Line(draft, voice, onWrite = write, onDone = { focus.clearFocus() }, onLeft = { draft = draft.settle() }) {
      if (voice.listening) voice.stop()
      else {
        focus.clearFocus()
        draft = draft.settle()
        before = draft.text
        voice.start()
      }
    }
    // A free stretch and what waits for one belong together. One tap puts an idea there.
    val ideas = remember {
      if (ask.isHome || ask.kind == AddKind.Expense) emptyList() else plan.ideasFor(ask.day, ask.time)
    }
    if (ideas.isNotEmpty() && draft.text.isEmpty()) {
      FormGroup(title = t("add.fromIdeas")) {
        for (idea in ideas) {
          Row(
            Modifier.fillMaxWidth()
              .clickable(role = Role.Button) {
                val day = ask.day ?: return@clickable
                val undo = store.schedule(plan.trip, idea, day, ask.time)
                done = true
                notices.show(formats.scheduled(idea.name, day), t("common.undo"), undo)
                dismiss()
              }
              .heightIn(min = 52.dp)
              .padding(horizontal = 20.dp),
            Arrangement.spacedBy(12.dp),
            Alignment.CenterVertically,
          ) {
            Icon(idea.kind.icon, size = 26.dp)
            Text(idea.name, Modifier.weight(1f), style = tupaText(17))
            Icon(TupaIcon.Plus, size = 18.dp)
          }
        }
      }
    }
    // On the first screen a plan goes to the trip that is on. Its day may belong to another one.
    val named = draft.saidDay?.takeUnless(plan.trip::covers)
    val other = named?.let { day -> others?.trips?.find { !it.readOnly && it.covers(day) } }
    if (others != null && other != null) {
      SoftButton(t("add.otherTrip", "title" to other.title), Modifier.fillMaxWidth()) {
        done = true
        others.onAdd(other, TripSheet.Add(named, isHome = true, line = draft.whole))
      }
    }
    val begins = draft.begins?.takeUnless { it.isNamed }
    if (begins != null) {
      SoftButton("${t("nav.trip")}\u00a0· ${begins.place}", Modifier.fillMaxWidth()) {
        done = true
        dismiss()
        onNewTrip(begins)
      }
    }
    KindGrid(AddKind.all, 4, draft.kind) {
      draft = draft.choose(it)
      focus.clearFocus()
    }
    if (ask.isHome && !shown && draft.text.isEmpty()) {
      QuietButton(t("nav.trip"), Modifier.fillMaxWidth()) {
        dismiss()
        onNewTrip(null)
      }
    }
    val kind = draft.kind
    AnimatedVisibility(
      shown && kind != AddKind.Task && draft.journey == null,
      enter = fadeIn() + expandVertically(TupaTokens.Motion.morph()),
      exit = fadeOut() + shrinkVertically(TupaTokens.Motion.morph()),
    ) {
      Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        if (draft.isMoneyBack) {
          ExpenseFields(plan, draft.expense, { draft = draft.withExpense(it) }, amountOnly = true)
          FormGroup(title = t(if (lowered.isEmpty()) "add.refundNone" else "add.refund")) {
            for (expense in lowered) {
              val total = expense.purchase.totalMinor
              Row(
                Modifier.fillMaxWidth()
                  .clickable(role = Role.Button) {
                    if (minor == null) return@clickable
                    done = true
                    if (minor < total) return@clickable onNext(TripSheet.Cost(expense.id, refund = minor))
                    val undo = store.remove(plan.trip, expense.id)
                    notices.show(t("common.deleted"), t("common.undo"), undo)
                    dismiss()
                  }
                  .heightIn(min = 52.dp)
                  .padding(horizontal = 20.dp),
                Arrangement.spacedBy(12.dp),
                Alignment.CenterVertically,
              ) {
                Text(
                  expense.purchase.title ?: t("nav.expense"),
                  Modifier.weight(1f),
                  style = tupaText(17),
                )
                Text(
                  formats.money(total, expense.purchase.currency),
                  style = tupaText(17, 600, digits = true),
                )
              }
            }
          }
        } else if (kind == AddKind.Expense) {
          ExpenseFields(plan, draft.expense, { draft = draft.withExpense(it) })
        } else {
          StopFields(
            plan,
            draft.stop,
            { draft = draft.withStop(it) },
            draft.text,
            { draft = draft.naming(it) },
          )
        }
      }
    }
  }
}

/** Whether 4/5 is the fifth of April where this person lives. */
private fun monthFirst() =
  DateFormat.getBestDateTimePattern(Locale.getDefault(), "Md").firstOrNull { it in "MLd" } != 'd'

private fun AddDraft.save(
  plan: TripPlan,
  store: RecordStore,
  formats: Formats,
  onAdded: (String) -> Unit,
  tell: (String, () -> Unit) -> Unit,
): String? {
  val t = formats.t
  if (name.isEmpty()) {
    val empty = if (kind == AddKind.Expense) "error.expense" else "add.missing"
    return t(if (text.isBlank()) empty else "add.nameless")
  }
  when (kind) {
    AddKind.Task -> {
      tell(t("add.toList"), store.addTask(plan.trip, name))
    }
    AddKind.Expense ->
      when (val checked = expense.values.input(name)) {
        is Checked.Mistake -> return formats.problem(checked)
        is Checked.Ready -> {
          tell(t("add.toMoney"), store.saveExpense(plan.trip, checked.input))
        }
      }
    else ->
      when (val checked = stop.values.input(name, plan)) {
        is Checked.Mistake -> return formats.problem(checked)
        is Checked.Ready -> {
          val day = checked.input.day
          val outside =
            day != null && plan.trip.details.startDay != null && !plan.trip.covers(day)
          val told =
            if (day == null) t("add.toIdeas") else t("add.toDay", "day" to formats.days.short(day))
          tell(
            if (outside) "$told\u00a0· ${t("trip.outside")}" else told,
            store.addStop(plan.trip, checked.input, onAdded),
          )
        }
      }
  }
  return null
}

/** The line itself, with examples that take turns while it is empty. */
@Composable
private fun Line(
  draft: AddDraft,
  voice: Dictation,
  onWrite: (String) -> Unit,
  onDone: () -> Unit,
  onLeft: () -> Unit,
  onSpeak: () -> Unit,
) {
  val t = LocalFormats.current.t
  val days = LocalFormats.current.days
  val colors = Tupa.colors
  val label = t(if (draft.kind == AddKind.Expense) "form.expenseTitle" else "say.label")
  val examples = t("say.examples").split('|')
  var turn by remember { mutableIntStateOf(0) }
  LaunchedEffect(draft.text.isEmpty()) {
    while (draft.text.isEmpty()) {
      delay(3000)
      turn += 1
    }
  }
  val example =
    when (val kind = draft.kind) {
      AddKind.Expense -> t("form.expenseExample")
      AddKind.Task -> t("add.taskExample")
      is AddKind.Plan -> t("example." + kind.kind.id)
      null -> examples[turn % examples.size]
    }
  val prompt = if (voice.phase == Dictation.Phase.Listening) t("add.speak") else example
  val status =
    when (voice.phase) {
      Dictation.Phase.Idle ->
        draft.journey?.let { "${it.place}\u00a0· ${days.range(it.startDay, it.endDay)}" }
          ?: draft.rest.takeIf { it.isNotEmpty() }?.let { t("add.next", "line" to it) }
      Dictation.Phase.Asking -> t("say.asking")
      Dictation.Phase.Listening -> t("say.listening")
      Dictation.Phase.Failed -> t("say.unheard")
      Dictation.Phase.Refused -> t("say.refused")
    }
  var typing by remember { mutableStateOf(false) }
  Column {
    Row(
      Modifier.fillMaxWidth()
        .background(formFill, RoundedCornerShape(TupaTokens.Radius.Card))
        .padding(end = if (voice.able) 12.dp else 0.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      BasicTextField(
        draft.text,
        onWrite,
        Modifier.weight(1f)
          .onFocusChanged {
            if (typing && !it.isFocused) onLeft()
            typing = it.isFocused
          }
          .semantics { contentDescription = label },
        readOnly = voice.listening,
        textStyle = tupaText(19, 500, colors.ink),
        keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
        maxLines = 4,
        cursorBrush = SolidColor(colors.ink),
      ) { field ->
        // All of it belongs to the field, so a touch on its name or its edge begins to write too.
        Column(
          Modifier.fillMaxWidth()
            .padding(start = 20.dp, end = if (voice.able) 12.dp else 20.dp, top = 14.dp, bottom = 14.dp),
          Arrangement.spacedBy(4.dp),
        ) {
          Text(label, Modifier.clearAndSetSemantics {}, style = tupaText(13, color = colors.muted))
          Box {
            if (draft.text.isEmpty()) {
              Crossfade(prompt, label = "example") { Text(it, style = tupaText(19, color = colors.muted)) }
            }
            field()
          }
        }
      }
      if (voice.able) {
        MicrophoneButton(voice.listening, t(if (voice.listening) "say.stop" else "say.listen"), onSpeak)
      }
    }
    AnimatedVisibility(status != null) {
      // The words stay while the line closes.
      val last = remember { mutableStateOf("") }
      if (status != null) last.value = status
      Text(
        last.value,
        Modifier.padding(start = 20.dp, end = 20.dp, top = 10.dp)
          .semantics { liveRegion = LiveRegionMode.Polite },
        style = tupaText(14, color = colors.muted),
      )
    }
  }
}
