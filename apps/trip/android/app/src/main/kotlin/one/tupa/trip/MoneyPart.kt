package one.tupa.trip.app

import android.content.Intent
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Instant
import java.time.LocalDate
import kotlin.math.abs
import one.tupa.app.Face
import one.tupa.app.LocalNotices
import one.tupa.app.LocalOpen
import one.tupa.app.LocalSession
import one.tupa.app.PersonLook
import one.tupa.app.isOwnWord
import one.tupa.design.Card
import one.tupa.design.FittingText
import one.tupa.design.Icon
import one.tupa.design.Smooth
import one.tupa.design.SoftButton
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.arrives
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.time.daysUntil
import one.tupa.time.day
import one.tupa.trip.Expense
import one.tupa.trip.Formats
import one.tupa.trip.Phase
import one.tupa.trip.Purchase
import one.tupa.trip.Rates
import one.tupa.trip.Repaid
import one.tupa.trip.Settlement
import one.tupa.trip.Transfer
import one.tupa.trip.TripPlan
import one.tupa.trip.convert
import one.tupa.trip.papersOf
import one.tupa.trip.repaid
import one.tupa.trip.settle
import one.tupa.trip.standing
import one.tupa.trip.takeBack

/** What was spent, who owes whom, and every expense by day. */
@Composable
fun MoneyPart(plan: TripPlan, store: RecordStore, now: Instant, onSheet: (TripSheet) -> Unit) {
  val formats = LocalFormats.current
  val t = formats.t
  val trip = plan.trip
  if (plan.expenses.isEmpty()) {
    if (trip.readOnly) return EmptyNote(t("trip.nothingYet"), null, null) {}
    return EmptyNote(t("money.empty"), t("money.emptyBody"), t("money.add")) {
      onSheet(TripSheet.Add(kind = one.tupa.trip.AddKind.Expense))
    }
  }
  val notices = LocalNotices.current
  val world = LocalOpen.current.world
  val known by world.known.collectAsStateWithLifecycle()
  val target = trip.details.settleCurrency
  val needs = target?.let(plan::rateNeeds).orEmpty()
  LaunchedEffect(needs) { world.updateRates(needs) }
  val found = Rates { from, day -> target?.let { known.rate(from, it, day) } }
  val settled = remember(plan, known) { plan.settlement(found) }
  Card(Modifier.arrives(1)) { Total(plan, settled, found, now) }
  if (trip.people.size > 1 || settled.spent.size > 1 || target != null) {
    Card(Modifier.arrives(2)) { Owed(plan, settled, store, now, onSheet) }
  }
  plan.expenses.groupBy { it.purchase.day }.entries.forEachIndexed { index, (day, expenses) ->
    Card(Modifier.arrives(minOf(3 + index, 8))) {
      Row(Modifier.padding(bottom = 6.dp), Arrangement.spacedBy(12.dp)) {
        val style = tupaText(15, 600, Tupa.colors.muted, digits = true)
        Text(formats.dayOf(plan, day, now), Modifier.weight(1f).semantics { heading() }, style = style)
        sum(expenses)?.let { (minor, currency) -> Text(formats.money(minor, currency), style = style) }
      }
      for (expense in expenses) {
        ExpenseRow(plan, expense) { onSheet(TripSheet.Cost(expense.id)) }
      }
    }
  }
  val back = repaid(plan.payments)
  if (back.isNotEmpty()) {
    Card {
      Text(
        t("money.repaid"),
        Modifier.padding(bottom = 6.dp).semantics { heading() },
        style = tupaText(15, 600, Tupa.colors.muted),
      )
      for (one in back) {
        RepaidRow(plan, one, now) {
          // It would still say that this is paid, and offer to undo it.
          notices.hide()
          store.takeBack(trip, one.payments, now.day(trip.timeZone))
        }
      }
    }
  }
}

internal fun Formats.dayOf(plan: TripPlan, day: LocalDate, now: Instant, short: Boolean = false) =
  days.relative(day, now.day(plan.trip.timeZone)) ?: if (short) days.short(day) else days.long(day)

/** What a day cost, when all of it was paid in one currency. */
private fun sum(expenses: List<Expense>): Pair<Long, String>? {
  val currency = expenses.map { it.purchase.currency }.distinct().singleOrNull() ?: return null
  return if (expenses.size < 2) null else expenses.sumOf { it.purchase.totalMinor } to currency
}

@Composable
private fun Total(plan: TripPlan, settled: Settlement, found: Rates, now: Instant) {
  val formats = LocalFormats.current
  val t = formats.t
  val trip = plan.trip
  val muted = tupaText(15, color = Tupa.colors.muted, digits = true)
  val (currency, minor) = settled.spent.first()
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(t("money.spent"), style = muted)
    FittingText(formats.money(minor, currency), tupaText(44, 700, tight = true, digits = true))
    val others = settled.spent.drop(1)
    if (others.isNotEmpty()) {
      val amounts = others.joinToString(" + ") { formats.money(it.second, it.first) }
      Text(t("money.otherCurrency", "amounts" to amounts), style = tupaText(17, 600, digits = true))
    }
    val me = trip.me
    // Alone it is everything, which needs no words.
    if (me != null && trip.people.size > 1) {
      plan.share(me.id, currency, found)?.let {
        Text(t("money.yourShare", "amount" to formats.money(it, currency)), style = tupaText(17, 600, digits = true))
      }
    }
    budget(plan, currency, found, now)?.let { budget ->
      // The bar fills when the page opens.
      var filled by remember { mutableStateOf(false) }
      LaunchedEffect(Unit) { filled = true }
      val part by
        animateFloatAsState(
          if (filled || Tupa.reduceMotion) minor.toFloat() / budget else 0f,
          tween(900, 350, Smooth),
          label = "budget",
        )
      Box(Modifier.padding(top = 8.dp)) { BudgetBar(part) }
      val left = budget - minor
      FlowRow(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
        Text(t("money.budget", "amount" to formats.money(budget, currency)), Modifier.padding(end = 12.dp), style = muted)
        val key = if (left < 0) "money.over" else "money.left"
        Text(t(key, "amount" to formats.money(abs(left), currency)), style = muted)
      }
      val today = now.day(trip.timeZone)
      val days = if (trip.phase == Phase.Past) 0 else plan.days.count { it.day >= today }
      if (days > 1 && left > 0) {
        Text(
          t("money.perDay", "amount" to formats.money(left / days, currency), "count" to days),
          style = tupaText(15, 600, digits = true),
        )
      }
    }
    val length = trip.details.startDay?.let { it.daysUntil(trip.details.endDay ?: it) + 1 } ?: 0
    if (trip.phase == Phase.Past && length > 1) {
      Text(t("money.aDay", "amount" to formats.money(minor / length, currency)), style = muted)
    }
    if (settled.converted) Text(t("money.converted"), style = muted)
  }
}

/** The budget is in the money of the place, so it follows the total into another one. */
private fun budget(plan: TripPlan, currency: String, found: Rates, now: Instant): Long? {
  val details = plan.trip.details
  val budget = details.budgetMinor?.takeIf { it > 0 } ?: return null
  val own = details.currency ?: return null
  if (own == currency) return budget
  val rate = details.rates?.get(own) ?: found.of(own, now.day(plan.trip.timeZone)) ?: return null
  return convert(budget, own, currency, rate)
}

@Composable
private fun Owed(
  plan: TripPlan,
  settled: Settlement,
  store: RecordStore,
  now: Instant,
  onSheet: (TripSheet) -> Unit,
) {
  val formats = LocalFormats.current
  val t = formats.t
  val trip = plan.trip
  val notices = LocalNotices.current
  Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
    if (trip.people.size > 1) {
      val mine = trip.me?.let { standing(settled.owed, it.id) }.orEmpty()
      Column(Modifier.semantics(mergeDescendants = true) { heading() }) {
        val style = tupaText(20, 700, digits = true)
        if (mine.isEmpty()) {
          Text(t(if (settled.owed.isEmpty()) "money.settled" else "money.owing"), style = style)
        }
        // One line for what comes in and one for what goes out, in any number of currencies.
        for (way in listOf("trip.owedToYou", "trip.youOwe")) {
          val sums = mine.filter { (_, minor) -> (minor > 0) == (way == "trip.owedToYou") }
          if (sums.isEmpty()) continue
          val amount = sums.joinToString(" + ") { (currency, minor) -> formats.money(abs(minor), currency) }
          Text(t(way, "amount" to amount), style = style)
        }
      }
    }
    // What the person who reads has to do or to get comes first.
    for (transfer in settled.owed.sortedByDescending { trip.me?.id in listOf(it.from, it.to) }) {
      val row: @Composable RowScope.() -> Unit = {
        // The amount leads to the expenses that it comes from.
        Row(
          Modifier.weight(1f).clickable { onSheet(TripSheet.Debt(transfer)) },
          Arrangement.spacedBy(10.dp),
          Alignment.CenterVertically,
        ) {
          Pair(plan, transfer.from, transfer.to)
          Column {
            Text(formats.owing(plan, transfer), style = tupaText(14, color = Tupa.colors.muted))
            FittingText(
              formats.money(transfer.minor, transfer.currency),
              tupaText(20, 700, digits = true).copy(textDecoration = TextDecoration.Underline),
            )
          }
        }
        if (!trip.readOnly) {
          SoftButton(t("money.settle")) {
            val today = now.day(trip.timeZone)
            val payments = store.settle(trip, transfer, today)
            notices.show(t("money.settledNow"), t("common.undo")) { store.takeBack(trip, payments, today) }
          }
        }
      }
      val space = Arrangement.spacedBy(10.dp)
      // The button stays beside the words: they wrap, and a long amount gets smaller. Only very large text
      // sends it below.
      if (Tupa.largeText)
        FlowRow(Modifier.fillMaxWidth(), space, Arrangement.spacedBy(6.dp), Alignment.CenterVertically, content = row)
      else Row(Modifier.fillMaxWidth(), space, Alignment.CenterVertically, content = row)
    }
    if (settled.unknown.isNotEmpty()) {
      Text(
        t("money.needRate", "currencies" to settled.unknown.joinToString(formats.comma)),
        style = tupaText(15, color = Tupa.colors.muted),
      )
    }
    if (trip.people.size > 1 && settled.owed.isNotEmpty()) {
      val context = LocalContext.current
      val user = LocalSession.current.account.signIn.collectAsStateWithLifecycle().value?.user
      More(TupaIcon.Share, t("money.sendDebts")) {
        val send =
          Intent(Intent.ACTION_SEND)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, formats.debts(plan, settled.owed, user?.name))
        context.startActivity(Intent.createChooser(send, null))
      }
    }
    if (!trip.readOnly) {
      val words =
        trip.details.settleCurrency?.let { t("money.settleIn", "currency" to it) }
          ?: t(if (settled.spent.size > 1) "money.settleOne" else "money.converter")
      More(TupaIcon.Coin, words) { onSheet(TripSheet.Settle) }
    }
  }
}

@Composable
private fun More(icon: TupaIcon, words: String, onClick: () -> Unit) {
  Row(
    Modifier.fillMaxWidth()
      .clickable(role = Role.Button, onClick = onClick)
      .heightIn(min = TupaTokens.Size.Touch),
    Arrangement.spacedBy(12.dp),
    Alignment.CenterVertically,
  ) {
    Icon(icon, size = 22.dp)
    Text(words, Modifier.weight(1f), style = tupaText(15, 600))
    Icon(TupaIcon.Right, size = 18.dp, color = Tupa.colors.muted)
  }
}

/** Who owes whom, for those who do not use Tupa. They would not know who “you” or “Me” is. */
private fun Formats.debts(plan: TripPlan, owed: List<Transfer>, own: String?): String {
  val name = { id: String ->
    val known = plan.trip.name(id)
    if (id == plan.trip.me?.id && isOwnWord(known) && !own.isNullOrEmpty()) own else known
  }
  val lines =
    owed.map {
      t(
        "money.debt",
        "from" to name(it.from),
        "to" to name(it.to),
        "amount" to money(it.minor, it.currency),
      )
    }
  return (listOf(plan.trip.title) + lines).joinToString("\n")
}

/** Who owes whom, which speaks to the person who reads it. */
internal fun Formats.owing(plan: TripPlan, debt: Transfer) =
  between(plan, debt.from, debt.to, "money.owes", "money.youOwe", "money.owesYou")

/** A sentence about two people: about others, about what one gives, and about what one gets. */
private fun Formats.between(
  plan: TripPlan,
  from: String,
  to: String,
  others: String,
  given: String,
  got: String,
): String {
  val me = plan.trip.me?.id
  val key = if (from == me) given else if (to == me) got else others
  return t(key, "from" to plan.trip.name(from), "to" to plan.trip.name(to))
}

@Composable
private fun PersonOf(plan: TripPlan, person: String) {
  val index = plan.trip.people.indexOfFirst { it.id == person }
  Face(plan.trip.looks.getOrNull(index) ?: PersonLook("?", null, null, ""), maxOf(0, index), 38.dp)
}

@Composable
private fun Pair(plan: TripPlan, from: String, to: String) {
  Row(horizontalArrangement = Arrangement.spacedBy((-10).dp)) {
    PersonOf(plan, from)
    PersonOf(plan, to)
  }
}

@Composable
private fun RepaidRow(plan: TripPlan, repaid: Repaid, now: Instant, onTakeBack: () -> Unit) {
  val formats = LocalFormats.current
  val amount = formats.money(repaid.minor, repaid.currency)
  // Beside two faces and the way back, a narrow phone has no room for the names and the amount.
  val below = Tupa.largeText || LocalConfiguration.current.screenWidthDp < 400
  TapRow(null) {
    Pair(plan, repaid.from, repaid.to)
    Column(Modifier.weight(1f)) {
      Text(
        formats.between(plan, repaid.from, repaid.to, "money.repaidTo", "money.repaidByYou", "money.repaidToYou"),
        style = tupaText(17, 600),
      )
      Text(formats.dayOf(plan, repaid.day, now), style = tupaText(14, color = Tupa.colors.muted))
      if (below) Text(amount, style = tupaText(17, 600, digits = true))
    }
    if (!below) Text(amount, style = tupaText(17, 600, digits = true))
    if (!plan.trip.readOnly) {
      Box(Modifier.pressable(depth = 0.9f, onClick = onTakeBack).size(TupaTokens.Size.Touch), Alignment.Center) {
        val label = formats.t("money.takeBack", "amount" to amount)
        Icon(TupaIcon.Close, size = 18.dp, label = label, color = Tupa.colors.muted)
      }
    }
  }
}

@Composable
private fun ExpenseRow(plan: TripPlan, expense: Expense, onOpen: () -> Unit) {
  val formats = LocalFormats.current
  val t = formats.t
  val purchase = expense.purchase
  val several = plan.trip.people.size > 1
  val amount: @Composable () -> Unit = {
    Text(formats.money(purchase.totalMinor, purchase.currency), style = tupaText(17, 600, digits = true))
  }
  TapRow(onOpen.takeUnless { plan.trip.readOnly }) {
    if (several) purchase.payer?.let { PersonOf(plan, it) }
    Column(Modifier.weight(1f)) {
      Text(purchase.title.orEmpty(), style = tupaText(17, 600))
      if (several) {
        val payer =
          purchase.payer?.let {
            if (it == plan.trip.me?.id) t("money.paidByMe")
            else t("money.paidBy", "name" to plan.trip.name(it))
          }
        Text(
          listOfNotNull(payer, formats.part(plan, purchase)).joinToString(" · "),
          style = tupaText(14, color = Tupa.colors.muted, digits = true),
        )
      }
      if (plan.papersOf(expense.id).isNotEmpty()) {
        Icon(TupaIcon.Receipt, size = 18.dp, label = t("money.hasReceipt"), color = Tupa.colors.muted)
      }
      if (Tupa.largeText) amount()
    }
    if (!Tupa.largeText) amount()
  }
}

/** What the person who reads owes of one expense, or among how many it is split. */
private fun Formats.part(plan: TripPlan, purchase: Purchase): String {
  val own = purchase.shares.find { it.participant == plan.trip.me?.id }
  if (own != null && purchase.shares.size > 1) {
    return t("money.yourShare", "amount" to money(own.minor, purchase.currency))
  }
  return t("money.split", "count" to purchase.shares.size)
}
