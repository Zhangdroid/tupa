package one.tupa.trip.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import one.tupa.app.LocalNotices
import one.tupa.app.LocalSession
import one.tupa.design.FormGroup
import one.tupa.design.Icon
import one.tupa.design.PickRow
import one.tupa.design.PrimaryButton
import one.tupa.design.Sheet
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.tupaText
import one.tupa.records.RecordProblem
import one.tupa.records.RecordStore
import one.tupa.trip.Formats
import one.tupa.trip.LinkContent
import one.tupa.trip.LinkProblem
import one.tupa.trip.StopInput
import one.tupa.trip.Trip
import one.tupa.trip.add
import one.tupa.trip.bring
import one.tupa.trip.plan

/** Opens a link that someone pasted. */
val LocalOpenLink = staticCompositionLocalOf<(String) -> Unit> { {} }

/**
 * What an assistant or a friend put into a link. Nothing is saved before the person says so. [onAdded]
 * gets the trip that has it now, and the page that shows it.
 */
@Composable
fun ImportSheet(
  link: String,
  trips: List<Trip>,
  store: RecordStore,
  onClosed: () -> Unit,
  onAdded: (trip: String, part: TripPart?) -> Unit,
) {
  val t = LocalFormats.current.t
  val opened = remember(link) {
    try {
      Result.success(LinkContent.read(link))
    } catch (problem: LinkProblem) {
      Result.failure(problem)
    }
  }
  val content = opened.getOrNull()
  if (content != null) return Contents(content, trips.filter { !it.readOnly }, store, onClosed, onAdded)
  val problem = opened.exceptionOrNull() as LinkProblem
  Sheet(t("import.sorry"), t("common.close"), onClosed) { dismiss ->
    Text(t("import." + problem.id), Modifier.fillMaxWidth().padding(bottom = 20.dp), style = tupaText(17))
    PrimaryButton(t("import.close"), onClick = dismiss)
  }
}

private class Found(val title: String, val icon: TupaIcon, val facts: List<String?>)

private fun Formats.rows(stops: List<StopInput>) =
  stops.map {
    val day = it.day
    Found(
      it.title,
      it.kind.icon,
      listOf(
        if (day == null) t("import.idea") else days.short(day),
        it.time?.let(days::clock),
        it.place.takeIf { place -> place != it.title },
      ),
    )
  }

@Composable
private fun Contents(
  content: LinkContent,
  trips: List<Trip>,
  store: RecordStore,
  onClosed: () -> Unit,
  onAdded: (String, TripPart?) -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val notices = LocalNotices.current
  val own = LocalSession.current.account.signIn.collectAsStateWithLifecycle().value?.user?.name
  var chosen by remember { mutableStateOf<String?>(null) }
  val addition = content as? LinkContent.Addition
  val target = trips.find { it.id == chosen } ?: addition?.hint?.pick(trips)
  val nowhere = addition != null && target == null

  fun save() {
    if (content is LinkContent.OfTrip) {
      val made = store.bring(content, t("form.me"), own)
      notices.show(t("import.made", "title" to content.title))
      return onAdded(made.id, null)
    }
    val plan = target?.let { store.plan(it.id, store.content.value) } ?: return
    val count =
      when (content) {
        is LinkContent.Stops -> store.add(plan, content.stops)
        is LinkContent.Costs -> store.add(plan, content.costs, own)
        is LinkContent.OfTrip -> 0
      }
    notices.show(if (count > 0) t("import.added", "count" to count) else t("import.known"))
    onAdded(plan.trip.id, TripPart.Money.takeIf { content is LinkContent.Costs })
  }

  val title =
    when (content) {
      is LinkContent.OfTrip -> ""
      is LinkContent.Stops -> t("import.plans", "count" to content.stops.size)
      is LinkContent.Costs -> t("import.expenses", "count" to content.costs.size)
    }
  var saved by remember { mutableStateOf(false) }
  Sheet(
    title,
    t("common.close"),
    onClosed,
    foot = {
      PrimaryButton(t(if (addition == null) "import.addTrip" else "common.add"), enabled = !nowhere) {
        // A second tap while the sheet goes would add it twice.
        if (saved) return@PrimaryButton
        saved = true
        try {
          save()
          onClosed()
        } catch (_: RecordProblem) {
          saved = false
          notices.show(t("common.saveFailed"))
        }
      }
    },
  ) {
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(18.dp)) {
      if (content is LinkContent.OfTrip) {
        Column(Modifier.padding(horizontal = 4.dp), Arrangement.spacedBy(4.dp)) {
          Text(content.title, Modifier.semantics { heading() }, style = tupaText(28, 700))
          val start = content.start
          val dates = if (start == null) t("import.noDates") else formats.days.range(start, content.end ?: start)
          Text(
            (listOf(dates) + content.people).joinToString(" · "),
            style = tupaText(17, color = Tupa.colors.muted),
          )
        }
      } else if (target == null) {
        Text(t("import.nowhere"), style = tupaText(17))
      } else {
        FormGroup {
          PickRow(t("import.into"), trips.map { it.id to it.title }, target.id) { chosen = it }
        }
      }
      val rows =
        when (content) {
          is LinkContent.OfTrip -> formats.rows(content.stops)
          is LinkContent.Stops -> formats.rows(content.stops)
          is LinkContent.Costs ->
            content.costs.map {
              Found(
                it.title,
                TupaIcon.Receipt,
                listOf(it.day?.let(formats.days::short), formats.money(it.minor, it.currency)),
              )
            }
        }
      if (rows.isNotEmpty()) FormGroup {
        rows.forEachIndexed { index, row ->
          if (index > 0) {
            Box(Modifier.padding(start = 56.dp).fillMaxWidth().height(1.dp).background(Tupa.colors.line))
          }
          Line(row)
        }
      }
    }
  }
}

@Composable
private fun Line(row: Found) {
  Row(
    Modifier.fillMaxWidth()
      .semantics(mergeDescendants = true) {}
      .padding(horizontal = 16.dp, vertical = 11.dp),
    Arrangement.spacedBy(16.dp),
    Alignment.CenterVertically,
  ) {
    Icon(row.icon)
    Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
      Text(row.title, style = tupaText(17, 600))
      Text(
        row.facts.filterNotNull().joinToString(" · "),
        style = tupaText(14, color = Tupa.colors.muted),
      )
    }
  }
}
