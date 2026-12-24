package one.tupa.trip.app

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import java.time.Instant
import one.tupa.app.LocalNotices
import one.tupa.app.SyncNote
import one.tupa.app.SystemBars
import one.tupa.design.Card
import one.tupa.design.DockRoom
import one.tupa.design.FittingText
import one.tupa.design.Icon
import one.tupa.design.NoticeBar
import one.tupa.design.OnPhoto
import one.tupa.design.Plus
import one.tupa.design.QuietButton
import one.tupa.design.RoundButton
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.arrives
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.records.SyncState
import one.tupa.trip.AddKind
import one.tupa.trip.TripPlan

/** What a trip keeps beside its days. */
enum class TripPart(val id: String, val icon: TupaIcon) {
  Money("money", TupaIcon.Coin),
  Ideas("ideas", TupaIcon.Idea),
  List("list", TupaIcon.List),
}

/** The way to the money, the ideas and the list, with the one number that says how each stands. */
@Composable
fun Tiles(plan: TripPlan, modifier: Modifier = Modifier, onOpen: (TripPart) -> Unit) {
  val formats = LocalFormats.current
  Row(modifier.fillMaxWidth().height(IntrinsicSize.Min), Arrangement.spacedBy(10.dp)) {
    for (part in TripPart.entries) {
      val main = plan.spent.firstOrNull()
      // What is still open is the number that asks for something.
      val left = plan.tasks.count { !it.done }
      val value =
        when (part) {
          TripPart.Money -> main?.let { formats.sum(it.second, it.first) }
          TripPart.Ideas -> plan.ideas.size.takeIf { it > 0 }?.toString()
          TripPart.List -> left.takeIf { it > 0 }?.toString()
        }
      Card(
        Modifier.weight(1f).fillMaxHeight().pressable { onOpen(part) },
        PaddingValues(horizontal = 15.dp, vertical = 13.dp),
      ) {
        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
          Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(part.icon, size = 20.dp)
            FittingText(formats.t("trip." + part.id), tupaText(14, 600, Tupa.colors.muted))
          }
          val none = if (part == TripPart.Ideas) "trip.noIdeas" else "trip.noExpenses"
          if (part == TripPart.List && left == 0 && plan.tasks.isNotEmpty())
            Icon(TupaIcon.Check, size = 24.dp, label = formats.t("trip.tasksDone"))
          else FittingText(value ?: formats.t(none), tupaText(if (value == null) 15 else 19, 600, digits = true))
          val budget = plan.trip.details.budgetMinor
          if (part == TripPart.Money && main != null && budget != null && budget > 0) {
            if (main.first == plan.trip.details.currency) BudgetBar(main.second.toFloat() / budget, 5.dp)
          }
        }
      }
    }
  }
}

@Composable
fun BudgetBar(part: Float, height: Dp = 8.dp) {
  val colors = Tupa.colors
  Box(Modifier.fillMaxWidth().height(height).background(colors.ink.copy(alpha = 0.14f), CircleShape)) {
    Box(
      Modifier.fillMaxWidth(part.coerceIn(0f, 1f))
        .fillMaxHeight()
        .background(if (part > 1) colors.danger else colors.ink, CircleShape)
    )
  }
}

/** The money, the ideas or the list of a trip, over the same photo as its days. */
@Composable
fun PartPage(
  plan: TripPlan,
  part: TripPart,
  store: RecordStore,
  sync: SyncState,
  now: Instant,
  onBack: () -> Unit,
) = OnPhoto {
  val formats = LocalFormats.current
  val shade = Tupa.colors.shade
  val scroll = rememberScrollState()
  var sheet by remember { mutableStateOf<TripSheet?>(null) }
  SystemBars(light = true)
  Box(Modifier.fillMaxSize().background(shade)) {
    TripPicture(plan.trip, Modifier.fillMaxSize())
    // The words of a list need more calm than a photo has.
    Box(Modifier.fillMaxSize().background(shade.copy(alpha = 0.72f)))
    Column(
      Modifier.align(Alignment.TopCenter)
        .widthIn(max = 640.dp)
        .fillMaxSize()
        .imePadding()
        .verticalScroll(scroll, overscrollEffect = null)
        .statusBarsPadding()
        .navigationBarsPadding()
        .padding(horizontal = 16.dp)
        .padding(top = 68.dp, bottom = DockRoom),
      Arrangement.spacedBy(16.dp),
    ) {
      Row(
        Modifier.padding(horizontal = 6.dp).arrives(0),
        Arrangement.spacedBy(12.dp),
        Alignment.CenterVertically,
      ) {
        Icon(part.icon, size = 30.dp)
        Text(
          formats.t("trip." + part.id),
          Modifier.semantics { heading() },
          style = tupaText(30, 700, tight = true),
        )
      }
      when (part) {
        TripPart.Money -> MoneyPart(plan, store, now) { sheet = it }
        TripPart.Ideas -> IdeasPart(plan, store, now) { sheet = it }
        TripPart.List -> ListPart(plan, store)
      }
      SyncNote(sync, Modifier.fillMaxWidth(), TextAlign.Center)
    }
    Box(
      Modifier.fillMaxWidth()
        .graphicsLayer { alpha = (scroll.value / 40.dp.toPx()).coerceIn(0f, 1f) }
        .background(Brush.verticalGradient(0.7f to shade.copy(alpha = 0.92f), 1f to shade.copy(alpha = 0f)))
        .statusBarsPadding()
        .height(76.dp)
    )
    // A list has its own field to type in.
    if (!plan.trip.readOnly && part != TripPart.List) {
      Plus(formats.t(if (part == TripPart.Money) "money.add" else "ideas.add"), behind = shade) {
        sheet = part.adding()
      }
    }
    NoticeBar(LocalNotices.current)
    Box(Modifier.statusBarsPadding().height(56.dp).padding(horizontal = 16.dp), Alignment.CenterStart) {
      RoundButton(TupaIcon.Left, formats.t("trip.backToPlan"), onClick = onBack)
    }
  }
  TripSheets(plan, store, sheet) { sheet = it }
}

private fun TripPart.adding() =
  TripSheet.Add(kind = if (this == TripPart.Money) AddKind.Expense else null)

/** What a page says while it is empty, with the one thing to do about it. */
@Composable
fun EmptyNote(title: String, body: String?, action: String?, onAct: () -> Unit) {
  Card(Modifier.arrives(1)) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
      Text(title, Modifier.semantics { heading() }, style = tupaText(20, 700))
      if (body != null) Text(body, style = tupaText(16, color = Tupa.colors.muted))
      if (action != null) QuietButton(action, Modifier.fillMaxWidth(), onClick = onAct)
    }
  }
}

/** A line of a card that opens something. */
@Composable
fun TapRow(onClick: (() -> Unit)?, content: @Composable RowScope.() -> Unit) {
  Row(
    Modifier.fillMaxWidth()
      .then(if (onClick == null) Modifier else Modifier.clickable(onClick = onClick))
      .padding(vertical = 8.dp)
      .animateContentSize(TupaTokens.Motion.morph()),
    Arrangement.spacedBy(14.dp),
    Alignment.CenterVertically,
  ) {
    content()
  }
}
