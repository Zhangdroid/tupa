package one.tupa.trip.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.LocalTime
import one.tupa.account.homeCurrency
import one.tupa.app.LocalNotices
import one.tupa.app.LocalSpeech
import one.tupa.design.Choices
import one.tupa.design.FormGroup
import one.tupa.design.FormLabels
import one.tupa.design.FormSheet
import one.tupa.design.KindTile
import one.tupa.design.QuietButton
import one.tupa.design.TextRow
import one.tupa.design.TimeLabels
import one.tupa.design.TupaIcon
import one.tupa.records.RecordStore
import one.tupa.time.daysUntil
import one.tupa.trip.AddDraft
import one.tupa.trip.AddKind
import one.tupa.trip.Checked
import one.tupa.trip.Expense
import one.tupa.trip.ExpenseValues
import one.tupa.trip.Formats
import one.tupa.trip.Idea
import one.tupa.trip.Layers
import one.tupa.trip.SaidTrip
import one.tupa.trip.Stop
import one.tupa.trip.StopInput
import one.tupa.trip.StopKind
import one.tupa.trip.StopValues
import one.tupa.trip.Trip
import one.tupa.trip.TripDraft
import one.tupa.trip.Transfer
import one.tupa.trip.TripPlan
import one.tupa.trip.change
import one.tupa.trip.expenseOf
import one.tupa.trip.input
import one.tupa.trip.isReady
import one.tupa.trip.move
import one.tupa.trip.of
import one.tupa.trip.papersOf
import one.tupa.trip.removeWithPapers
import one.tupa.trip.saveExpense
import one.tupa.trip.schedule
import one.tupa.trip.shelve

/** Something about a trip that opens in a sheet. */
sealed interface TripSheet {
  /** Anything new. [day] and [time] are where a plan goes that names none. */
  data class Add(
    val day: LocalDate? = null,
    val time: LocalTime? = null,
    val kind: AddKind? = null,
    /** It stands on the first screen, where a new trip can be started too. */
    val isHome: Boolean = false,
    /** What is still to add from a line that was written before. */
    val line: String = "",
  ) : TripSheet

  /** Everything about one plan, to read. [found] is what was looked for, and closing goes back to it. */
  data class View(val stop: String, val found: String? = null) : TripSheet

  /** Looks for words in the whole trip. */
  data class Find(val text: String = "") : TripSheet

  /** The frame of the trip: where, when and with whom. */
  data object EditTrip : TripSheet

  /** A new trip that begins with the plans of this one. */
  data object OnceMore : TripSheet

  /** Who comes along. */
  data object People : TripSheet

  /** A link that brings people in. */
  data object Invite : TripSheet

  /** Someone who just joined says which of the people they are. */
  data object Who : TripSheet

  /** How the money is settled, and what it is worth. */
  data object Settle : TripSheet

  /** Which expenses one line of who owes whom comes from. */
  data class Debt(val debt: Transfer) : TripSheet

  data class EditStop(val stop: String) : TripSheet

  data class EditIdea(val idea: String) : TripSheet

  /**
   * Without an [expense] it is a new one, [about] the plan that cost it. A [refund] is money that came
   * back and makes it smaller.
   */
  data class Cost(val expense: String? = null, val about: String? = null, val refund: Long = 0) :
    TripSheet

  /** A form that was closed before it was saved, with everything that was in it. */
  data class Again(val sheet: TripSheet, val left: Any) : TripSheet
}

/** The trips of the first screen, and how to go on adding in another one of them. */
class OtherTrips(val trips: List<Trip>, val onAdd: (Trip, TripSheet) -> Unit)

/** The sheet that [sheet] asks for. It closes by itself when another device removed the thing. */
@Composable
fun TripSheets(
  plan: TripPlan,
  store: RecordStore,
  sheet: TripSheet?,
  /** Starts another trip, from where one can be started, with what was said about it. */
  onNewTrip: (SaidTrip?) -> Unit = {},
  /** Where else something can be added from the first screen. */
  others: OtherTrips? = null,
  /** Shows the list of the trip. */
  onList: () -> Unit = {},
  onRemoved: () -> Unit = {},
  /** Opens a trip that was made here. */
  onMade: (String) -> Unit = {},
  /** Goes to a plan that was just added. */
  onAdded: (String) -> Unit = {},
  onChange: (TripSheet?) -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val notices = LocalNotices.current
  val again = sheet as? TripSheet.Again
  val asked = again?.sheet ?: sheet
  val close = { onChange(null) }
  // What is not saved is said, and undo brings it back.
  val leave = { left: Any? ->
    close()
    if (left != null && asked != null) {
      notices.show(t("common.unsaved"), t("common.undo")) { onChange(TripSheet.Again(asked, left)) }
    }
  }
  when (asked) {
    null,
    is TripSheet.Again -> Unit
    is TripSheet.Add ->
      key(asked, plan.trip.id) {
        AddSheet(plan, store, asked, again?.left as? AddDraft, onNewTrip, onChange, others, onAdded, leave)
      }
    is TripSheet.View ->
      plan.stops.find { it.id == asked.stop }?.let { stop ->
        StopSheet(
          store,
          plan,
          stop,
          onEdit = { onChange(TripSheet.EditStop(stop.id)) }.takeUnless { plan.trip.readOnly },
          onCost =
            { onChange(TripSheet.Cost(plan.expenseOf(stop)?.id, about = stop.id)) }
              .takeUnless { plan.trip.readOnly },
          onMove =
            { day: LocalDate? ->
                close()
                if (day != null) {
                  val undo = store.move(plan.trip, stop, day)
                  // A stay keeps its nights, so its last day moves too.
                  val nights = stop.endDay?.let(stop.day::daysUntil) ?: 0
                  val until = day.plusDays(nights.toLong()).takeIf { nights > 0 }
                  val named = until?.let { formats.days.range(day, it) } ?: formats.days.short(day)
                  val (first, last) = plan.trip.details.startDay to plan.trip.details.endDay
                  val outside = first != null && (day < first || (until ?: day) > (last ?: first))
                  val moved = t("stop.moved", "day" to named)
                  val told = if (outside) "$moved\u00a0· ${t("trip.outside")}" else moved
                  notices.show(told, t("common.undo"), undo)
                } else {
                  val input = StopInput(stop.title, stop.kind, place = stop.place, notes = stop.notes)
                  val undo = store.shelve(plan.trip, stop, input)
                  notices.show(t("stop.isIdea"), t("common.undo"), undo)
                }
              }
              .takeUnless { plan.trip.readOnly },
          onClosed = { onChange(asked.found?.let(TripSheet::Find)) },
        )
      } ?: close()
    is TripSheet.Find -> FindSheet(plan, asked.text, onChange, onList, close)
    TripSheet.EditTrip ->
      TripForm(plan, store, leave, again?.left as? TripDraft, onRemoved = onRemoved)
    TripSheet.OnceMore ->
      TripForm(null, store, leave, again?.left as? TripDraft, like = plan, onMade = onMade)
    TripSheet.People ->
      PeopleSheet(plan, store, { onChange(TripSheet.Invite) }, onLeft = onRemoved, onClosed = close)
    TripSheet.Invite -> InviteSheet(plan, store) { onChange(TripSheet.People) }
    TripSheet.Who -> WhoSheet(plan, store, close)
    TripSheet.Settle -> SettleSheet(plan, store, close)
    is TripSheet.Debt -> DebtSheet(plan, asked.debt, { onChange(TripSheet.Cost(it)) }, close)
    is TripSheet.EditStop ->
      plan.stops.find { it.id == asked.stop }?.let { StopForm(plan, store, it, null, again?.left, leave) }
        ?: close()
    is TripSheet.EditIdea ->
      plan.ideas.find { it.id == asked.idea }?.let { StopForm(plan, store, null, it, again?.left, leave) }
        ?: close()
    is TripSheet.Cost ->
      ExpenseForm(
        plan,
        store,
        plan.expenses.find { it.id == asked.expense },
        plan.stops.find { it.id == asked.about },
        again?.left,
        asked.refund,
        leave,
      )
  }
}

@Composable
fun formLabels(save: String = "common.save"): FormLabels {
  val t = LocalFormats.current.t
  return FormLabels(t("common.close"), t(save), t("common.delete"), t("common.saveFailed"))
}

/** What amounts start in for this person. */
@Composable
fun homeCurrency(): String = LocalSpeech.current.choices.homeCurrency(LocalConfiguration.current.locales[0])

fun Formats.problem(mistake: Checked.Mistake): String =
  mistake.example?.let { t(mistake.text, "example" to it) }
    ?: mistake.amount?.let { t(mistake.text, "amount" to money(it.minor, it.currency)) }
    ?: t(mistake.text)

val AddKind.icon
  get() =
    when (this) {
      is AddKind.Plan -> kind.icon
      AddKind.Expense -> TupaIcon.Receipt
      AddKind.Task -> TupaIcon.List
    }

/** What can be added, each with its picture. */
@Composable
fun KindGrid(kinds: List<AddKind>, columns: Int, chosen: AddKind?, onChoose: (AddKind) -> Unit) {
  val t = LocalFormats.current.t
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    for (row in kinds.chunked(columns)) {
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (kind in row) {
          val name =
            when (kind) {
              is AddKind.Plan -> t("kind." + kind.kind.id)
              AddKind.Expense -> t("nav.expense")
              AddKind.Task -> t("nav.task")
            }
          val on = kind == chosen
          KindTile(kind.icon, name, on, Modifier.weight(1f), lit = on || chosen == null) {
            onChoose(kind)
          }
        }
      }
    }
  }
}

/** The currency of an amount: the likely ones first, then all others with their names. */
@Composable
fun CurrencyButton(
  selected: String,
  likely: List<String?>,
  modifier: Modifier = Modifier,
  onSelect: (String) -> Unit,
) {
  val locale = LocalFormats.current.days.locale
  val home = homeCurrency()
  var open by remember { mutableStateOf(false) }
  val options =
    remember(selected, likely, home, locale) {
      val near = (listOf(selected) + likely.filterNotNull() + listOf(home, "USD", "EUR")).distinct()
      val all = allCurrencies(locale)
      near.map { code -> all.find { it.first == code } ?: (code to code) } +
        all.filter { it.first !in near }
    }
  Box(modifier) {
    QuietButton(selected) { open = true }
    Choices(open, options, selected, { open = false }, onSelect)
  }
}

/** A name with the fields below it. */
private data class Named<V>(val title: String, val form: Layers<V>) {
  /** The same to a reader, however it got there. */
  fun says(other: Named<V>) = title == other.title && form.values == other.form.values
}

/** Changes a plan or an idea. New ones come from [AddSheet]. */
@Composable
private fun StopForm(
  plan: TripPlan,
  store: RecordStore,
  stop: Stop?,
  idea: Idea?,
  left: Any?,
  onClosed: (left: Any?) -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val notices = LocalNotices.current
  val home = homeCurrency()
  val start = remember {
    Named(
      stop?.title ?: idea?.name.orEmpty(),
      Layers(StopValues.of(plan, home, stop = stop, idea = idea)),
    )
  }
  @Suppress("UNCHECKED_CAST") val from = remember { left as? Named<StopValues> ?: start }
  var title by remember { mutableStateOf(from.title) }
  var form by remember { mutableStateOf(from.form) }
  var done by remember { mutableStateOf(false) }
  val kind = form[StopValues.Kind]
  FormSheet(
    t(if (stop != null) "form.editStop" else "form.editIdea"),
    formLabels(),
    { onClosed(Named(title, form).takeUnless { done || it.says(start) }) },
    save = {
      when (val checked = form.values.input(title, plan, stop)) {
        is Checked.Mistake -> formats.problem(checked)
        is Checked.Ready -> {
          if (stop != null && checked.input.day == null) {
            val undo = store.shelve(plan.trip, stop, checked.input)
            notices.show(t("stop.isIdea"), t("common.undo"), undo)
          } else if (idea != null && checked.input.day != null) {
            val undo = store.schedule(plan.trip, idea, checked.input)
            notices.show(formats.scheduled(checked.input.title, checked.input.day!!), t("common.undo"), undo)
          } else {
            val undo = store.change(plan.trip, checked.input, stop, idea)
            val day = checked.input.day
            // Whoever moves a plan reads where it went.
            val moved = stop != null && day != null && day != stop.day
            notices.show(
              if (moved) formats.scheduled(checked.input.title, day) else t("common.saved"),
              t("common.undo"),
              undo,
            )
          }
          done = true
          null
        }
      }
    },
    ready = title.isNotBlank(),
    delete = {
      (stop?.id ?: idea?.id)?.let { id ->
        done = true
        val undo = store.removeWithPapers(plan, id)
        notices.show(t("common.deleted"), t("common.undo"), undo)
      }
    },
  ) {
    FormGroup {
      TextRow(t("form.what"), title, { title = it }, example = t("example." + kind.id))
    }
    KindGrid(StopKind.entries.map { AddKind.Plan(it) }, 3, AddKind.Plan(kind)) {
      if (it is AddKind.Plan) form = form.with(StopValues.Kind, it.kind)
    }
    StopFields(plan, form, { form = it }, title, { title = it }, stop?.id)
    // A plan shows them before its form opens. An idea has no other page.
    if (idea != null && plan.papersOf(idea.id).isNotEmpty()) Papers(plan, idea.id, store) { onClosed(null) }
  }
}

/** Changes an expense, or adds what a plan has cost. */
@Composable
private fun ExpenseForm(
  plan: TripPlan,
  store: RecordStore,
  expense: Expense?,
  about: Stop?,
  left: Any?,
  refund: Long,
  onClosed: (left: Any?) -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val notices = LocalNotices.current
  val home = homeCurrency()
  val locked = expense?.locked == true
  val start = remember {
    Named(
      expense?.purchase?.title ?: about?.title.orEmpty(),
      Layers(ExpenseValues.of(plan, home, expense, about, refund = refund)),
    )
  }
  @Suppress("UNCHECKED_CAST") val from = remember { left as? Named<ExpenseValues> ?: start }
  var title by remember { mutableStateOf(from.title) }
  var form by remember { mutableStateOf(from.form) }
  var done by remember { mutableStateOf(false) }
  FormSheet(
    t(if (expense == null) "form.newExpense" else if (locked) "nav.expense" else "form.editExpense"),
    formLabels(),
    { onClosed(Named(title, form).takeUnless { done || it.says(start) }) },
    save = {
      when (val checked = form.values.input(title)) {
        is Checked.Mistake -> formats.problem(checked)
        is Checked.Ready -> {
          val undo = store.saveExpense(plan.trip, checked.input, expense)
          notices.show(t(if (expense == null) "add.toMoney" else "common.saved"), t("common.undo"), undo)
          done = true
          null
        }
      }
    },
    ready = form.values.isReady && title.isNotBlank(),
    locked = if (locked) t("form.settledExpense") else null,
    delete =
      expense?.let {
        {
          done = true
          val undo = store.removeWithPapers(plan, it.id)
          notices.show(t("common.deleted"), t("common.undo"), undo)
        }
      },
  ) {
    ExpenseFields(plan, form, { if (!locked) form = it }, title to { if (!locked) title = it })
    if (expense != null) Papers(plan, expense.id, store, receipt = true) {}
  }
}

@Composable
fun timeLabels(none: String): TimeLabels {
  val t = LocalFormats.current.t
  return TimeLabels(t(none), t(none), t("common.done"))
}
