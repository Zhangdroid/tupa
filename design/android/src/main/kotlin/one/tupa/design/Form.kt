package one.tupa.design

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import java.time.LocalTime
import kotlinx.coroutines.delay

/** The texts that every form shares. */
class FormLabels(val cancel: String, val save: String, val delete: String, val failed: String)

/**
 * A form in a sheet, with the same buttons in every app. [save] returns null once everything is
 * stored, or what is wrong. A form that failed stays open with everything in it. The main button is
 * dim until the form is [ready], and still says what is missing.
 */
@Composable
fun FormSheet(
  title: String,
  labels: FormLabels,
  onClosed: () -> Unit,
  save: () -> String?,
  ready: Boolean = true,
  /** Why nothing can be changed, or null if it can. */
  locked: String? = null,
  delete: (() -> Unit)? = null,
  /** A picture that the form begins with. */
  cover: (@Composable () -> Unit)? = null,
  content: @Composable ColumnScope.(dismiss: () -> Unit) -> Unit,
) {
  var problem by remember { mutableStateOf<String?>(null) }
  // Counts the problems shown, so each one stays for its own time.
  var told by remember { mutableStateOf(0) }
  val people = LocalAccessibilityManager.current
  LaunchedEffect(told) {
    delay(people.enough(5000))
    problem = null
  }
  val action =
    @Composable { dismiss: () -> Unit ->
      if (locked == null) {
        SaveButton(labels.save, ready) {
          // A failure to write must not lose what someone typed.
          problem = runCatching(save).getOrElse { labels.failed }
          if (problem == null) dismiss() else told += 1
        }
      }
    }
  val body: @Composable ColumnScope.(() -> Unit) -> Unit = { dismiss ->
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
      if (locked != null) {
        Text(locked, Modifier.padding(horizontal = 8.dp), style = tupaText(15, color = Tupa.colors.muted))
      }
      content(dismiss)
      if (delete != null && locked == null) {
        // The app offers to take it back, so one tap is enough.
        SoftButton(labels.delete, Modifier.fillMaxWidth(), removes = true) {
          dismiss()
          delete()
        }
      }
    }
  }
  val foot = @Composable { Problem(problem) }
  if (cover == null) Sheet(title, labels.cancel, onClosed, action, foot, body)
  else CoverSheet(title, labels.cancel, onClosed, cover, action, foot, content = body)
}

@Composable
internal fun SaveButton(label: String, ready: Boolean, onClick: () -> Unit) {
  val colors = Tupa.colors
  val fill by
    animateFloatAsState(if (ready) 1f else 0.1f, TupaTokens.Motion.lead(), label = "ready")
  val sign by
    animateColorAsState(if (ready) colors.onInk else colors.muted, TupaTokens.Motion.lead(), label = "")
  Box(
    Modifier.pressable(depth = 0.92f, onClick = onClick)
      .background(colors.ink.copy(alpha = fill), CircleShape)
      .size(TupaTokens.Size.Control),
    Alignment.Center,
  ) {
    Icon(TupaIcon.Check, label = label, color = sign)
  }
}

@Composable
internal fun Problem(text: String?) {
  // It keeps its words while it leaves.
  var words by remember { mutableStateOf("") }
  if (text != null) words = text
  AnimatedVisibility(text != null, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
    Text(
      words,
      Modifier.fillMaxWidth()
        .padding(horizontal = 16.dp, vertical = 8.dp)
        .navigationBarsPadding()
        .background(Tupa.colors.floating, RoundedCornerShape(TupaTokens.Radius.Field))
        .padding(horizontal = 20.dp, vertical = 14.dp)
        .semantics { liveRegion = LiveRegionMode.Assertive },
      style = tupaText(15, 600, Tupa.colors.danger),
    )
  }
}

/** What the parts of a form lie on. */
val formFill
  @Composable @ReadOnlyComposable
  get() = if (Tupa.standsOnPhoto) Tupa.colors.field else Tupa.colors.surface

/**
 * A strip that scrolls sideways goes from edge to edge of its sheet, and its ends begin where the
 * other parts begin.
 */
fun Modifier.edgeToEdge(margin: Dp = 16.dp) = layout { part, room ->
  val more = margin.roundToPx() * 2
  val wide = part.measure(room.copy(minWidth = room.maxWidth + more, maxWidth = room.maxWidth + more))
  layout(room.maxWidth, wide.height) { wide.place(-more / 2, 0) }
}

/** Rows of a form that belong together. Rows that come or go move the ones below. */
@Composable
fun FormGroup(
  modifier: Modifier = Modifier,
  title: String? = null,
  content: @Composable ColumnScope.() -> Unit,
) {
  Column(modifier, Arrangement.spacedBy(8.dp)) {
    if (title != null) {
      Text(title, Modifier.padding(horizontal = 20.dp), style = tupaText(14, 600, Tupa.colors.muted))
    }
    Column(
      Modifier.fillMaxWidth()
        // The light of a filled row ends at the round corners too.
        .clip(RoundedCornerShape(TupaTokens.Radius.Card))
        .background(formFill)
        .padding(vertical = 6.dp)
        .animateContentSize(TupaTokens.Motion.morph()),
      content = content,
    )
  }
}

/** The row lights up for a moment when something else than the person fills it in. */
@Composable
fun Modifier.took(on: Boolean): Modifier {
  val light = remember { Animatable(0f) }
  LaunchedEffect(on) {
    if (!on) return@LaunchedEffect
    light.snapTo(1f)
    light.animateTo(0f, tween(1100, 100))
  }
  val color = Tupa.colors.ink
  return drawBehind { drawRect(color.copy(alpha = 0.18f * light.value)) }
}

private fun Modifier.row() =
  fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = 20.dp, vertical = 8.dp)

/** A line of a form to type in: what it is at the left, and what someone wrote at the right. */
@Composable
fun LineRow(
  label: String,
  value: String,
  onChange: (String) -> Unit,
  modifier: Modifier = Modifier,
  example: String = "",
  options: KeyboardOptions = KeyboardOptions.Default,
  after: @Composable () -> Unit = {},
) {
  Row(modifier.row(), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
    Typed(value, onChange, label, example, Modifier.weight(1f).heightIn(min = 36.dp), options, atEnd = true)
    after()
  }
}

/** A part of a form that holds words of any length. */
@Composable
fun TextRow(
  label: String,
  value: String,
  onChange: (String) -> Unit,
  modifier: Modifier = Modifier,
  example: String = label,
  lines: Int = 1,
  options: KeyboardOptions = KeyboardOptions.Default,
  actions: KeyboardActions = KeyboardActions.Default,
) {
  Box(modifier.row(), if (lines > 1) Alignment.TopStart else Alignment.CenterStart) {
    Typed(value, onChange, label, example, Modifier.fillMaxWidth(), options, actions, lines = lines)
  }
}

@Composable
private fun Typed(
  value: String,
  onChange: (String) -> Unit,
  label: String,
  example: String,
  modifier: Modifier,
  options: KeyboardOptions,
  actions: KeyboardActions = KeyboardActions.Default,
  atEnd: Boolean = false,
  lines: Int = 1,
) {
  val align = if (atEnd) TextAlign.End else TextAlign.Start
  var latest by remember { mutableStateOf(TextFieldValue(value, TextRange(value.length))) }
  var wide by remember { mutableFloatStateOf(0f) }
  var before by remember { mutableStateOf(false) }
  BasicTextField(
    if (latest.text == value) latest else latest.copy(text = value),
    { next ->
      // Whoever taps the name or the space beside it wants to write on, not in front of what is there.
      latest = if (before && next.text == value) next.copy(selection = TextRange(value.length)) else next
      before = false
      if (next.text != value) onChange(next.text)
    },
    modifier.semantics { contentDescription = label },
    textStyle = tupaText(17, color = Tupa.colors.ink).copy(textAlign = align),
    keyboardOptions = options,
    keyboardActions = actions,
    singleLine = lines == 1,
    minLines = lines,
    maxLines = if (lines == 1) 1 else 8,
    onTextLayout = { wide = it.getLineRight(0) - it.getLineLeft(0) },
    cursorBrush = SolidColor(Tupa.colors.ink),
  ) { field ->
    val words =
      @Composable {
        if (value.isEmpty()) {
          Text(example, style = tupaText(17, color = Tupa.colors.muted).copy(textAlign = align))
        }
        field()
      }
    if (!atEnd) {
      Box { words() }
      return@BasicTextField
    }
    // Its name belongs to the field, so a tap on the name begins to write too.
    val taps =
      Modifier.pointerInput(Unit) {
        awaitEachGesture {
          before = awaitFirstDown(false, PointerEventPass.Initial).position.x < size.width - wide - 12.dp.toPx()
        }
      }
    Row(taps, Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
      Text(label, Modifier.widthIn(max = 190.dp).clearAndSetSemantics {}, style = tupaText(17))
      Box(Modifier.weight(1f), Alignment.CenterEnd) { words() }
    }
  }
}

/** One of several things, from a menu. */
@Composable
fun <T> PickRow(
  label: String,
  options: List<Pair<T, String>>,
  selected: T,
  modifier: Modifier = Modifier,
  onSelect: (T) -> Unit,
) {
  Box(modifier) {
    var open by remember { mutableStateOf(false) }
    val now = options.find { it.first == selected }?.second.orEmpty()
    ValueRow(label, now, muted = false) { open = true }
    Box(Modifier.align(Alignment.BottomEnd).padding(end = 12.dp)) {
      Choices(open, options, selected, { open = false }, onSelect)
    }
  }
}

/** What a tap can choose from. The one that is chosen now has a mark. */
@Composable
fun <T> Choices(
  open: Boolean,
  options: List<Pair<T, String>>,
  selected: T,
  onClosed: () -> Unit,
  onSelect: (T) -> Unit,
) {
  DropdownMenu(
    open,
    onClosed,
    Modifier.heightIn(max = 420.dp),
    shape = RoundedCornerShape(TupaTokens.Radius.Field),
    containerColor = Tupa.colors.floating,
    tonalElevation = 0.dp,
  ) {
    for ((value, words) in options) {
      DropdownMenuItem(
        { Text(words, style = tupaText(16, if (value == selected) 600 else 400)) },
        onClick = {
          onClosed()
          onSelect(value)
        },
        trailingIcon = {
          Icon(TupaIcon.Check, Modifier.alpha(if (value == selected) 1f else 0f), size = 20.dp)
        },
      )
    }
  }
}

/** What stands in a line of a form, and opens something to change it. */
@Composable
fun ValueRow(label: String, value: String, muted: Boolean = false, onClick: () -> Unit) {
  Row(
    Modifier.clickable(role = Role.Button, onClick = onClick).row(),
    Arrangement.spacedBy(16.dp),
    Alignment.CenterVertically,
  ) {
    Text(label, Modifier.weight(1f), style = tupaText(17))
    val color = if (muted) Tupa.colors.muted else Tupa.colors.ink
    Text(value, style = tupaText(17, if (muted) 400 else 600, color, digits = true), textAlign = TextAlign.End)
    Icon(TupaIcon.Down, size = 18.dp, color = Tupa.colors.muted)
  }
}

/** The words of a time that is optional: [none] while it is open, and what the two buttons say. */
class TimeLabels(val none: String, val clear: String, val done: String)

/** An hour of the day on a clock face. Nothing is chosen until someone says so. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TimeRow(
  label: String,
  time: LocalTime?,
  suggestion: LocalTime,
  labels: TimeLabels,
  halfDays: Boolean,
  written: (LocalTime) -> String,
  modifier: Modifier = Modifier,
  onChange: (LocalTime?) -> Unit,
) {
  var open by remember { mutableStateOf(false) }
  Box(modifier) {
    ValueRow(label, time?.let(written) ?: labels.none, muted = time == null) { open = true }
  }
  if (!open) return
  val start = time ?: suggestion
  val state = rememberTimePickerState(start.hour, start.minute, is24Hour = !halfDays)
  val colors = Tupa.colors
  AlertDialog(
    onDismissRequest = { open = false },
    confirmButton = {
      QuietButton(labels.done) {
        open = false
        onChange(LocalTime.of(state.hour, state.minute))
      }
    },
    dismissButton = {
      QuietButton(labels.clear, weight = 500) {
        open = false
        onChange(null)
      }
    },
    title = { Text(label, style = tupaText(17, 600)) },
    text = {
      TimePicker(
        state,
        colors =
          TimePickerDefaults.colors(
            clockDialColor = colors.field,
            clockDialSelectedContentColor = colors.onInk,
            clockDialContentColor = colors.ink,
            selectorColor = colors.ink,
            periodSelectorBorderColor = colors.outline,
            periodSelectorSelectedContainerColor = colors.ink,
            periodSelectorContainerColor = colors.field,
            periodSelectorSelectedContentColor = colors.onInk,
            periodSelectorContentColor = colors.ink,
            timeSelectorSelectedContainerColor = colors.ink,
            timeSelectorContainerColor = colors.field,
            timeSelectorSelectedContentColor = colors.onInk,
            timeSelectorContentColor = colors.ink,
          ),
      )
    },
    shape = RoundedCornerShape(TupaTokens.Radius.Card),
    containerColor = colors.page,
    tonalElevation = 0.dp,
  )
}

/** Something in a list that is in or out. */
@Composable
fun TickRow(
  on: Boolean,
  onChange: (Boolean) -> Unit,
  modifier: Modifier = Modifier,
  content: @Composable () -> Unit,
) {
  val full by animateFloatAsState(if (on) 1f else 0f, TupaTokens.Motion.lead(), label = "on")
  Row(
    modifier.toggleable(on, role = Role.Checkbox, onValueChange = onChange).row(),
    Arrangement.spacedBy(12.dp),
    Alignment.CenterVertically,
  ) {
    Box(Modifier.weight(1f).alpha(0.6f + 0.4f * full)) { content() }
    val colors = Tupa.colors
    Box(
      Modifier.size(24.dp).background(colors.ink.copy(alpha = 0.12f), CircleShape),
      Alignment.Center,
    ) {
      Box(Modifier.size(24.dp).scale(0.3f + 0.7f * full).alpha(full).background(colors.ink, CircleShape))
      Icon(TupaIcon.Check, Modifier.alpha(full), size = 16.dp, color = colors.onInk)
    }
  }
}

/** One of a few things, with its picture. Pass [lit] while none is chosen; then only the chosen one is. */
@Composable
fun KindTile(
  icon: TupaIcon,
  text: String,
  on: Boolean,
  modifier: Modifier = Modifier,
  lit: Boolean = on,
  onClick: () -> Unit,
) {
  val colors = Tupa.colors
  val quiet = formFill
  // A word that changes before its ground cannot be read, so they change at once.
  val words = if (on) colors.onInk else colors.ink
  Column(
    modifier
      .pressable(depth = 0.95f, onClick = onClick)
      .background(if (on) colors.ink else quiet, RoundedCornerShape(22.dp))
      .heightIn(min = 68.dp)
      .padding(horizontal = 4.dp, vertical = 9.dp)
      .semantics { selected = on },
    Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
    Alignment.CenterHorizontally,
  ) {
    Icon(icon, size = 26.dp, lit = lit, color = words)
    Text(text, style = tupaText(13, 600, words), textAlign = TextAlign.Center)
  }
}
