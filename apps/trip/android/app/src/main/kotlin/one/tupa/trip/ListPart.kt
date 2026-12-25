package one.tupa.trip.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import one.tupa.app.Living
import one.tupa.app.LocalNotices
import one.tupa.app.Move
import one.tupa.design.Card
import one.tupa.design.Icon
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.arrives
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.trip.TripPlan
import one.tupa.trip.TripTask
import one.tupa.trip.addTask
import one.tupa.trip.itemsIn
import one.tupa.trip.remove
import one.tupa.trip.rename
import one.tupa.trip.setTask

private val sentence = KeyboardOptions(KeyboardCapitalization.Sentences, imeAction = ImeAction.Done)

/** Things to do before leaving. The field stays ready, so several can be typed in a row. */
@Composable
fun ListPart(plan: TripPlan, store: RecordStore) {
  val t = LocalFormats.current.t
  val trip = plan.trip
  val notices = LocalNotices.current
  // What was done when the list opened folds up, so no line moves under the finger.
  val done = remember { plan.tasks.filter { it.done }.map { it.id }.toSet() }
  val (folded, open) = plan.tasks.partition { it.id in done }
  var unfolded by remember { mutableStateOf(false) }
  val remove = { task: TripTask ->
    notices.show(t("common.deleted"), t("common.undo"), store.remove(trip, task.id))
  }
  Card(Modifier.arrives(1)) {
    Column(
      Modifier.animateContentSize(TupaTokens.Motion.morph()),
      Arrangement.spacedBy(12.dp),
    ) {
      val left = plan.tasks.count { !it.done }
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        val words =
          if (plan.tasks.isNotEmpty()) t("list.left", "count" to left)
          else t(if (trip.readOnly) "trip.nothingYet" else "list.empty")
        Text(words, Modifier.semantics { heading() }, style = tupaText(20, 600))
        if (plan.tasks.isNotEmpty() && left == 0) Living("✨", Move.Glint, tupaText(20))
      }
      if (plan.tasks.isEmpty() && !trip.readOnly) {
        Text(t("list.emptyBody"), style = tupaText(16, color = Tupa.colors.muted))
      }
      Column {
        for (task in open) key(task.id) { TaskRow(plan, task, store) { remove(task) } }
        if (folded.isNotEmpty()) {
          val turn by animateFloatAsState(if (unfolded) 180f else 0f, label = "turn")
          Row(
            Modifier.clickable(role = Role.Button) { unfolded = !unfolded }.heightIn(min = 48.dp),
            Arrangement.spacedBy(6.dp),
            Alignment.CenterVertically,
          ) {
            Text(t("list.done", "count" to folded.size), style = tupaText(15, 600, Tupa.colors.muted))
            Icon(TupaIcon.Down, Modifier.rotate(turn), size = 16.dp, color = Tupa.colors.muted)
          }
          AnimatedVisibility(
            unfolded,
            enter = fadeIn() + expandVertically(),
            exit = fadeOut() + shrinkVertically(),
          ) {
            Column { for (task in folded) key(task.id) { TaskRow(plan, task, store) { remove(task) } } }
          }
        }
      }
      if (!trip.readOnly) Entry { for (one in itemsIn(it)) store.addTask(trip, one) }
    }
  }
}

@Composable
private fun Entry(onAdd: (String) -> Unit) {
  val t = LocalFormats.current.t
  val colors = Tupa.colors
  var text by remember { mutableStateOf("") }
  val add = {
    if (text.isNotBlank()) onAdd(text)
    text = ""
  }
  val ready by animateFloatAsState(if (text.isBlank()) 0f else 1f, TupaTokens.Motion.lift(), label = "ready")
  Row(
    Modifier.fillMaxWidth()
      .background(colors.field, RoundedCornerShape(TupaTokens.Radius.Field))
      .heightIn(min = 56.dp)
      .padding(start = 20.dp, end = 6.dp),
    Arrangement.spacedBy(8.dp),
    Alignment.CenterVertically,
  ) {
    BasicTextField(
      text,
      { text = it },
      Modifier.weight(1f).semantics { contentDescription = t("list.placeholder") },
      textStyle = tupaText(17, color = colors.ink),
      keyboardOptions = sentence,
      // The keyboard stays for the next one.
      keyboardActions = KeyboardActions(onDone = { add() }),
      singleLine = true,
      cursorBrush = SolidColor(colors.ink),
    ) { field ->
      Box {
        if (text.isEmpty()) Text(t("list.placeholder"), style = tupaText(17, color = colors.muted))
        field()
      }
    }
    Box(
      Modifier.pressable(enabled = text.isNotBlank(), depth = 0.9f, onClick = add)
        .size(TupaTokens.Size.Touch),
      Alignment.Center,
    ) {
      Box(
        Modifier.alpha(0.25f + 0.75f * ready.coerceIn(0f, 1f))
          .scale(0.86f + 0.14f * ready)
          .size(32.dp)
          .background(colors.ink, CircleShape),
        Alignment.Center,
      ) {
        Icon(TupaIcon.ArrowUp, size = 18.dp, label = t("common.add"), color = colors.onInk)
      }
    }
  }
}

/** The circle ticks it off, the words can be changed where they stand, and a swipe deletes it. */
@Composable
private fun TaskRow(plan: TripPlan, task: TripTask, store: RecordStore, onRemove: () -> Unit) {
  val t = LocalFormats.current.t
  val trip = plan.trip
  val haptics = LocalHapticFeedback.current
  val focus = LocalFocusManager.current
  var editing by remember { mutableStateOf(false) }
  var words by remember(task.title) { mutableStateOf(task.title) }
  val swipe = rememberSwipeToDismissBoxState()
  val colors = Tupa.colors
  SwipeToDismissBox(
    swipe,
    backgroundContent = {
      Box(
        Modifier.fillMaxSize().padding(horizontal = 12.dp),
        if (swipe.dismissDirection == SwipeToDismissBoxValue.StartToEnd) Alignment.CenterStart
        else Alignment.CenterEnd,
      ) {
        if (swipe.dismissDirection != SwipeToDismissBoxValue.Settled) {
          Icon(TupaIcon.Trash, size = 22.dp, color = colors.danger)
        }
      }
    },
    modifier = Modifier.clipToBounds(),
    gesturesEnabled = !trip.readOnly && !editing,
    onDismiss = { onRemove() },
  ) {
    Row(verticalAlignment = Alignment.CenterVertically) {
      val full by animateFloatAsState(if (task.done) 1f else 0f, TupaTokens.Motion.lift(), label = "done")
      Box(
        Modifier.toggleable(
            task.done,
            enabled = !trip.readOnly,
            role = Role.Checkbox,
            interactionSource = null,
            indication = null,
          ) {
            if (it) haptics.performHapticFeedback(HapticFeedbackType.Confirm)
            store.setTask(trip, task, it)
          }
          .semantics { contentDescription = task.title }
          .size(48.dp, 52.dp),
        Alignment.CenterStart,
      ) {
        val on = full.coerceIn(0f, 1f)
        Box(
          Modifier.size(26.dp)
            .border(1.5.dp, colors.ink.copy(alpha = 0.5f + 0.5f * on), CircleShape)
            .background(colors.ink.copy(alpha = on), CircleShape),
          Alignment.Center,
        ) {
          Icon(TupaIcon.Check, Modifier.alpha(on).scale(0.6f + 0.4f * full), size = 16.dp, color = colors.onInk)
        }
      }
      val style =
        tupaText(17, color = if (task.done) colors.muted else colors.ink)
          .copy(textDecoration = if (task.done && !editing) TextDecoration.LineThrough else null)
      val label = t("list.edit", "title" to task.title)
      val delete = t("common.delete")
      if (editing) {
        val asked = remember { FocusRequester() }
        var had by remember { mutableStateOf(false) }
        LaunchedEffect(Unit) { asked.requestFocus() }
        BasicTextField(
          words,
          { words = it },
          Modifier.weight(1f)
            .focusRequester(asked)
            .onFocusChanged {
              // What was typed counts without another tap.
              if (had && !it.isFocused) {
                store.rename(trip, task, words)
                editing = false
              }
              had = had || it.isFocused
            }
            .semantics { contentDescription = label },
          textStyle = style,
          keyboardOptions = sentence,
          keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
          cursorBrush = SolidColor(colors.ink),
        )
      } else {
        Box(
          Modifier.weight(1f)
            .heightIn(min = 52.dp)
            .clickable(enabled = !trip.readOnly, onClickLabel = label) { editing = true }
            .semantics {
              if (!trip.readOnly) {
                customActions =
                  listOf(
                    CustomAccessibilityAction(delete) {
                      onRemove()
                      true
                    }
                  )
              }
            }
            .padding(vertical = 8.dp),
          Alignment.CenterStart,
        ) {
          Text(task.title, style = style)
        }
      }
    }
  }
}
