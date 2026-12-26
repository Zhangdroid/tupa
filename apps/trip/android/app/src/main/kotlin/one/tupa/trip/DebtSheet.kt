package one.tupa.trip.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Instant
import one.tupa.app.LocalOpen
import one.tupa.design.FittingText
import one.tupa.design.Sheet
import one.tupa.design.Tupa
import one.tupa.design.tupaText
import one.tupa.trip.Rates
import one.tupa.trip.Transfer
import one.tupa.trip.TripPlan

/** The expenses that one line of who owes whom comes from. */
@Composable
fun DebtSheet(plan: TripPlan, debt: Transfer, onOpen: (String) -> Unit, onClosed: () -> Unit) {
  val formats = LocalFormats.current
  val t = formats.t
  val known by LocalOpen.current.world.known.collectAsStateWithLifecycle()
  val target = plan.trip.details.settleCurrency
  val settled = plan.settlement(Rates { from, day -> target?.let { known.rate(from, it, day) } })
  // An expense that changes on another device may turn the debt around, or end it.
  val now =
    settled.owed.find {
      it.currency == debt.currency && setOf(it.from, it.to) == setOf(debt.from, debt.to)
    }
  val from = (now ?: debt).from
  val parts =
    now
      ?.debts
      .orEmpty()
      .mapNotNull { part -> plan.expenses.find { it.id == part.purchaseId }?.let { it to part } }
      .sortedByDescending { (expense) -> expense.purchase.day }
  val muted = tupaText(14, color = Tupa.colors.muted, digits = true)
  Sheet(formats.owing(plan, now ?: debt), t("common.close"), onClosed) {
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(4.dp)) {
      FittingText(
        now?.let { formats.money(it.minor, it.currency) } ?: t("money.settled"),
        tupaText(32, 700, digits = true),
      )
      if (now != null && parts.any { (_, part) -> part.currency != now.currency }) {
        Text(t("money.converted"), style = muted)
      }
      for ((expense, part) in parts) {
        val purchase = expense.purchase
        TapRow({ onOpen(expense.id) }.takeUnless { plan.trip.readOnly }) {
          Column(Modifier.weight(1f)) {
            Text(purchase.title.orEmpty(), style = tupaText(17, 600))
            val whole = t("money.ofTotal", "amount" to formats.money(purchase.totalMinor, purchase.currency))
            Text("${formats.dayOf(plan, purchase.day, Instant.now(), short = true)} · $whole", style = muted)
          }
          // What goes the other way makes it smaller.
          val sign = if (part.from == from) "" else "\u2212"
          Text(sign + formats.money(part.minor, part.currency), style = tupaText(17, 600, digits = true))
        }
      }
    }
  }
}
