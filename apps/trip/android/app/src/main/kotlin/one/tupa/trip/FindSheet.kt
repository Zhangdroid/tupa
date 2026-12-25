package one.tupa.trip.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import one.tupa.design.Field
import one.tupa.design.Icon
import one.tupa.design.RoundButton
import one.tupa.design.Sheet
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.tupaText
import one.tupa.time.clock
import one.tupa.trip.Hit
import one.tupa.trip.TripPlan
import one.tupa.trip.find
import one.tupa.trip.meantWords

/** Looks for words in the whole trip. It opens with [text] again after something found was read. */
@Composable
fun FindSheet(
  plan: TripPlan,
  text: String,
  onOpen: (TripSheet) -> Unit,
  onList: () -> Unit,
  onClosed: () -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  var words by remember { mutableStateOf(text) }
  val asked = remember { FocusRequester() }
  Sheet(t("find.title"), t("common.close"), onClosed) { dismiss ->
    LaunchedEffect(Unit) { if (text.isEmpty()) asked.requestFocus() }
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
      Field(words, { words = it }, t("find.label"), Modifier.weight(1f).focusRequester(asked))
      if (words.isNotEmpty()) {
        RoundButton(TupaIcon.Close, t("find.clear")) {
          words = ""
          asked.requestFocus()
        }
      }
    }
    val (meant, hits) =
      remember(plan, words) {
        val direct = plan.find(words)
        val meant = if (direct.isEmpty() && words.isNotBlank()) plan.meantWords(words) else null
        meant to (meant?.let(plan::find) ?: direct)
      }
    Column(Modifier.padding(top = 8.dp)) {
      if (meant != null && hits.isNotEmpty()) {
        Text(
          t("find.meant", "words" to words.trim(), "meant" to meant),
          Modifier.padding(vertical = 8.dp),
          style = tupaText(16, color = Tupa.colors.muted),
        )
      }
      for (hit in hits) {
        when (hit) {
          is Hit.Plan -> {
            val stop = hit.stop
            val time = formats.days.clock(stop.start.clock(stop.timeZone)).takeUnless { stop.anytime }
            val about = listOfNotNull(formats.days.short(stop.day), time).joinToString(" · ")
            Found(stop.title, about, hit.why, { KindMark(stop.kind) }) {
              onOpen(TripSheet.View(stop.id, found = words))
            }
          }
          is Hit.Thought ->
            Found(
              hit.idea.name,
              t("trip.ideas"),
              hit.why,
              { KindMark(hit.idea.kind) },
              { onOpen(TripSheet.EditIdea(hit.idea.id)) }.takeUnless { plan.trip.readOnly },
            )
          is Hit.Cost -> {
            val purchase = hit.expense.purchase
            val amount = formats.money(purchase.totalMinor, purchase.currency)
            Found(
              purchase.title.orEmpty(),
              "${formats.days.short(purchase.day)} · $amount",
              hit.why,
              { Icon(TupaIcon.Coin, Modifier.padding(9.dp), size = 22.dp) },
              { onOpen(TripSheet.Cost(hit.expense.id)) }.takeUnless { plan.trip.readOnly },
            )
          }
          is Hit.ToDo ->
            Found(
              hit.task.title,
              t("trip.list"),
              hit.why,
              { Icon(TupaIcon.Check, Modifier.padding(9.dp), size = 22.dp) },
            ) {
              dismiss()
              onList()
            }
        }
      }
      if (words.isNotBlank() && hits.isEmpty()) {
        Text(
          t("find.none"),
          Modifier.padding(vertical = 12.dp),
          style = tupaText(16, color = Tupa.colors.muted),
        )
      }
    }
  }
}

@Composable
private fun Found(
  title: String,
  about: String,
  why: String?,
  mark: @Composable () -> Unit,
  onOpen: (() -> Unit)?,
) =
  TapRow(onOpen) {
    mark()
    Column(Modifier.weight(1f)) {
      Text(title, style = tupaText(17, 600))
      val small = tupaText(14, color = Tupa.colors.muted, digits = true)
      Text(about, style = small)
      if (why != null) Text(why, maxLines = 2, overflow = TextOverflow.Ellipsis, style = small)
    }
  }
