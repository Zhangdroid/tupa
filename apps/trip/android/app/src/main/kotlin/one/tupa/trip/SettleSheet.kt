package one.tupa.trip.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.math.BigDecimal
import java.math.MathContext
import java.time.Instant
import one.tupa.app.LocalOpen
import one.tupa.design.FormGroup
import one.tupa.design.LineRow
import one.tupa.design.Segments
import one.tupa.design.Sheet
import one.tupa.design.Tupa
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.time.day
import one.tupa.trip.TripPlan
import one.tupa.trip.convert
import one.tupa.trip.exampleAmount
import one.tupa.trip.parseAmount
import one.tupa.trip.settle
import one.tupa.world.WorldRateNeed

private val decimal = KeyboardOptions(keyboardType = KeyboardType.Decimal)

/** Which currency people settle in, at which rates, and what an amount is worth. */
@Composable
fun SettleSheet(plan: TripPlan, store: RecordStore, onClosed: () -> Unit) {
  val t = LocalFormats.current.t
  val world = LocalOpen.current.world
  val known by world.known.collectAsStateWithLifecycle()
  val home = homeCurrency()
  val details = plan.trip.details
  val settle = details.settleCurrency
  val needs = settle?.let(plan::rateNeeds).orEmpty()
  LaunchedEffect(needs) { world.updateRates(needs) }
  Sheet(t("settle.title"), t("common.close"), onClosed) {
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
      Segments(listOf(false to t("settle.original"), true to t("settle.one")), settle != null) {
        store.settle(plan.trip, if (it) settle ?: details.currency ?: home else null)
      }
      Text(
        t(if (settle == null) "settle.originalHint" else "settle.oneHint"),
        Modifier.padding(horizontal = 20.dp),
        style = tupaText(15, color = Tupa.colors.muted),
      )
      AnimatedVisibility(
        settle != null,
        enter = fadeIn() + expandVertically(),
        exit = fadeOut() + shrinkVertically(),
      ) {
        FormGroup {
          Labelled(t("settle.in")) {
            CurrencyButton(settle.orEmpty(), listOf(details.currency), Modifier.offset(x = 16.dp)) {
              store.settle(plan.trip, it)
            }
          }
          for (need in needs) {
            RateRow(need, known.rate(need.from, need.to, need.end), details.rates?.get(need.from)) { rate ->
              val rates = details.rates.orEmpty() - need.from
              store.settle(plan.trip, need.to, if (rate == null) rates else rates + (need.from to rate))
            }
          }
        }
      }
      Converter(plan, home)
    }
  }
}

@Composable
private fun Labelled(label: String, value: @Composable () -> Unit) {
  Row(
    Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = 20.dp),
    Arrangement.spacedBy(12.dp),
    Alignment.CenterVertically,
  ) {
    Text(label, Modifier.weight(1f), style = tupaText(17))
    value()
  }
}

/** Without needless digits, and never as a bare 0. */
private fun short(rate: Double) =
  BigDecimal(rate).round(MathContext(5)).stripTrailingZeros().toPlainString()

/** What one unit is worth. Typing takes the place of the rate that was found. */
@Composable
private fun RateRow(need: WorldRateNeed, found: Double?, typed: Double?, onChange: (Double?) -> Unit) {
  val t = LocalFormats.current.t
  // A rate that arrives later fills the field.
  var text by remember(need.from, need.to, found) { mutableStateOf((typed ?: found)?.let(::short).orEmpty()) }
  val value = text.trim().replace(',', '.').toDoubleOrNull()?.takeIf { it > 0 && it.isFinite() }
  val wrong = text.isNotBlank() && value == null
  val label = t("settle.rate", "from" to need.from, "to" to need.to)
  Column {
    LineRow(
      label,
      text,
      {
        text = it
        val next = it.trim().replace(',', '.').toDoubleOrNull()?.takeIf { rate -> rate > 0 && rate.isFinite() }
        // An empty field goes back to the rate that was found.
        if (it.isBlank()) onChange(null)
        else if (next != null) onChange(next.takeUnless { found != null && short(found) == short(next) })
      },
      example = found?.let(::short) ?: "0",
      options = decimal,
    )
    val state =
      if (wrong) "wrong" else if (typed != null) "typed" else if (found == null) "missing" else "found"
    Text(
      t("settle.$state"),
      Modifier.padding(horizontal = 20.dp).padding(bottom = 10.dp),
      style = tupaText(14, color = if (wrong) Tupa.colors.danger else Tupa.colors.muted),
    )
  }
}

/** What a price in the shop is in the money of home. */
@Composable
private fun Converter(plan: TripPlan, home: String) {
  val formats = LocalFormats.current
  val t = formats.t
  val world = LocalOpen.current.world
  val known by world.known.collectAsStateWithLifecycle()
  val own = plan.trip.details.currency
  var from by remember { mutableStateOf(own ?: "USD") }
  var to by remember { mutableStateOf(if (home != from) home else if (from == "USD") "EUR" else "USD") }
  var text by remember { mutableStateOf("") }
  val today = Instant.now().day(plan.trip.timeZone)
  LaunchedEffect(from, to) { world.updateRates(listOf(WorldRateNeed(from, to, today, today))) }
  val rate = known.rate(from, to, today)
  val example = exampleAmount(rate)
  val minor = parseAmount(text.ifEmpty { example }, from)
  FormGroup(title = t("settle.convert")) {
    LineRow(t("settle.amount"), text, { text = it }, example = example, options = decimal) {
      CurrencyButton(from, listOf(own), Modifier.offset(x = 16.dp)) { from = it }
    }
    Labelled(t("settle.to")) {
      CurrencyButton(to, listOf(own), Modifier.offset(x = 16.dp)) { to = it }
    }
    Row(
      Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = 20.dp),
      Arrangement.spacedBy(8.dp),
      Alignment.CenterVertically,
    ) {
      val muted = tupaText(17, color = Tupa.colors.muted, digits = true)
      if (rate == null) Text(t("settle.noRate"), style = muted)
      else if (minor != null) {
        Text(formats.money(minor, from) + " =", Modifier.weight(1f), style = muted)
        Text(formats.money(convert(minor, from, to, rate), to), style = tupaText(24, 700, digits = true))
      }
    }
  }
}
