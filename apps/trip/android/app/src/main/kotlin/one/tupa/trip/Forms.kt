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
import one.tupa.trip.AddKind
import one.tupa.trip.Checked
import one.tupa.trip.Expense
import one.tupa.trip.ExpenseValues
import one.tupa.trip.Formats
import one.tupa.trip.Idea
import one.tupa.trip.Layers
import one.tupa.trip.Stop
import one.tupa.trip.StopKind
import one.tupa.trip.StopValues
import one.tupa.trip.TripPlan
import one.tupa.trip.expenseOf
import one.tupa.trip.input
import one.tupa.trip.isReady
import one.tupa.trip.of
import one.tupa.trip.remove
import one.tupa.trip.saveExpense
import one.tupa.trip.saveStop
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
  ) : TripSheet

  /** Everything about one plan, to read. */
  data class View(val stop: String) : TripSheet

  /** The frame of the trip: where, when and with whom. */
  data object EditTrip : TripSheet

  /** Who comes along. */
  data object People : TripSheet

  /** A link that brings people in. */
  data object Invite : TripSheet

  /** Someone who just joined says which of the people they are. */
  data object Who : TripSheet

  /** How the money is settled, and what it is worth. */
  data object Settle : TripSheet

  data class EditStop(val stop: String) : TripSheet

  data class EditIdea(val idea: String) : TripSheet

  /** Without an [expense] it is a new one, [about] the plan that cost it. */
  data class Cost(val expense: String? = null, val about: String? = null) : TripSheet
}

/** The sheet that [sheet] asks for. It closes by itself when another device removed the thing. */
@Composable
fun TripSheets(
  plan: TripPlan,
  store: RecordStore,
  sheet: TripSheet?,
  /** Starts another trip, from where one can be started. */
  onNewTrip: () -> Unit = {},
  onRemoved: () -> Unit = {},
  onChange: (TripSheet?) -> Unit,
) {
  val close = { onChange(null) }
  when (sheet) {
    null -> Unit
    is TripSheet.Add -> AddSheet(plan, store, sheet, onNewTrip, close)
    is TripSheet.View ->
      plan.stops.find { it.id == sheet.stop }?.let { stop ->
        StopSheet(
          plan,
          stop,
          onEdit = { onChange(TripSheet.EditStop(stop.id)) }.takeUnless { plan.trip.readOnly },
          onCost =
            { onChange(TripSheet.Cost(plan.expenseOf(stop)?.id, about = stop.id)) }
              .takeUnless { plan.trip.readOnly },
          onClosed = { onChange(null) },
        )
      } ?: close()
    TripSheet.EditTrip -> TripForm(plan, store, close, onRemoved = onRemoved)
    TripSheet.People ->
      PeopleSheet(plan, store, { onChange(TripSheet.Invite) }, onLeft = onRemoved, onClosed = close)
    TripSheet.Invite -> InviteSheet(plan, store) { onChange(TripSheet.People) }
    TripSheet.Who -> WhoSheet(plan, store, close)
    TripSheet.Settle -> SettleSheet(plan, store, close)
    is TripSheet.EditStop ->
      plan.stops.find { it.id == sheet.stop }?.let { StopForm(plan, store, it, null, close) } ?: close()
    is TripSheet.EditIdea ->
      plan.ideas.find { it.id == sheet.idea }?.let { StopForm(plan, store, null, it, close) } ?: close()
    is TripSheet.Cost ->
      ExpenseForm(
        plan,
        store,
        plan.expenses.find { it.id == sheet.expense },
        plan.stops.find { it.id == sheet.about },
        close,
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
  mistake.example?.let { t(mistake.text, "example" to it) } ?: t(mistake.text)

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

/** Changes a plan or an idea. New ones come from [AddSheet]. */
@Composable
private fun StopForm(
  plan: TripPlan,
  store: RecordStore,
  stop: Stop?,
  idea: Idea?,
  onClosed: () -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val notices = LocalNotices.current
  val home = homeCurrency()
  var title by remember { mutableStateOf(stop?.title ?: idea?.name.orEmpty()) }
  var form by remember { mutableStateOf(Layers(StopValues.of(plan, home, stop = stop, idea = idea))) }
  val kind = form[StopValues.Kind]
  FormSheet(
    t(if (stop != null) "form.editStop" else "form.editIdea"),
    formLabels(),
    onClosed,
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
            val _ = store.saveStop(plan.trip, checked.input, stop, idea)
          }
          null
        }
      }
    },
    ready = title.isNotBlank(),
    delete = {
      (stop?.id ?: idea?.id)?.let { id ->
        val undo = store.remove(plan.trip, id)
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
    StopFields(plan, form, { form = it }, title, { title = it })
  }
}

/** Changes an expense, or adds what a plan has cost. */
@Composable
private fun ExpenseForm(
  plan: TripPlan,
  store: RecordStore,
  expense: Expense?,
  about: Stop?,
  onClosed: () -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val notices = LocalNotices.current
  val home = homeCurrency()
  val locked = expense?.locked == true
  var title by remember { mutableStateOf(expense?.purchase?.title ?: about?.title.orEmpty()) }
  var form by remember { mutableStateOf(Layers(ExpenseValues.of(plan, home, expense, about))) }
  FormSheet(
    t(if (expense == null) "form.newExpense" else if (locked) "nav.expense" else "form.editExpense"),
    formLabels(),
    onClosed,
    save = {
      when (val checked = form.values.input(title)) {
        is Checked.Mistake -> formats.problem(checked)
        is Checked.Ready -> {
          store.saveExpense(plan.trip, checked.input, expense)
          null
        }
      }
    },
    ready = form.values.isReady && title.isNotBlank(),
    locked = if (locked) t("form.settledExpense") else null,
    delete =
      expense?.let {
        {
          val undo = store.remove(plan.trip, it.id)
          notices.show(t("common.deleted"), t("common.undo"), undo)
        }
      },
  ) {
    ExpenseFields(plan, form, { if (!locked) form = it }, title to { if (!locked) title = it })
  }
}

@Composable
fun timeLabels(none: String): TimeLabels {
  val t = LocalFormats.current.t
  return TimeLabels(t(none), t(none), t("common.done"))
}
