package one.tupa.design

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.isSpecified
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

/** The one main action of a screen. */
@Composable
fun PrimaryButton(
  text: String,
  modifier: Modifier = Modifier,
  enabled: Boolean = true,
  busy: Boolean = false,
  onClick: () -> Unit,
) {
  val colors = Tupa.colors
  val full = enabled || busy
  val strength by animateFloatAsState(if (full) 1f else 0.1f, TupaTokens.Motion.lead(), label = "on")
  val words by
    animateColorAsState(if (full) colors.onInk else colors.muted, TupaTokens.Motion.lead(), label = "")
  Box(
    modifier
      .fillMaxWidth()
      .pressable(enabled = enabled && !busy, depth = 0.97f, onClick = onClick)
      .background(colors.ink.copy(alpha = strength), CircleShape)
      .heightIn(min = TupaTokens.Size.Control + 4.dp)
      .padding(horizontal = 26.dp, vertical = 8.dp),
    contentAlignment = Alignment.Center,
  ) {
    // Its words can be read before it can be used.
    ButtonWords(text, tupaText(17, TupaTokens.Weight.Emphasis, words), Modifier.alpha(if (busy) 0f else 1f))
    if (busy) CircularProgressIndicator(Modifier.size(24.dp), colors.onInk, strokeWidth = 2.5.dp)
  }
}

/** One line that gets smaller, down to [least], before any of it would be cut off. */
@Composable
fun FittingText(text: String, style: TextStyle, modifier: Modifier = Modifier, least: TextUnit = 12.sp) =
  FittingText(AnnotatedString(text), style, modifier, least)

@Composable
fun FittingText(text: AnnotatedString, style: TextStyle, modifier: Modifier = Modifier, least: TextUnit = 12.sp) {
  BasicText(
    text,
    modifier,
    style.merge(color = if (style.color.isSpecified) style.color else LocalContentColor.current),
    maxLines = 1,
    softWrap = false,
    autoSize = TextAutoSize.StepBased(minFontSize = least, maxFontSize = style.fontSize, stepSize = 0.5.sp),
  )
}

/**
 * The words of a button: one line that gets a little smaller before it is cut. Only with the large text sizes
 * of accessibility may they take a second line.
 */
@Composable
fun ButtonWords(text: String, style: TextStyle, modifier: Modifier = Modifier) {
  if (Tupa.largeText)
    Text(text, modifier, style = style, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
  else FittingText(text, style.merge(textAlign = TextAlign.Center), modifier, style.fontSize * 0.7f)
}

/** A small action that belongs to the words beside it. */
@Composable
fun SoftButton(
  text: String,
  modifier: Modifier = Modifier,
  enabled: Boolean = true,
  /** It takes something away. */
  removes: Boolean = false,
  onClick: () -> Unit,
) {
  Box(
    modifier
      .pressable(enabled = enabled, depth = 0.95f, onClick = onClick)
      .alpha(if (enabled) 1f else 0.4f)
      .background(Tupa.colors.field, CircleShape)
      .heightIn(min = TupaTokens.Size.Touch)
      .padding(horizontal = 16.dp),
    contentAlignment = Alignment.Center,
  ) {
    val color = if (removes) Tupa.colors.danger else Tupa.colors.ink
    ButtonWords(text, tupaText(16, TupaTokens.Weight.Label, color))
  }
}

/** Text that can be tapped, as tall as a finger. */
@Composable
fun QuietButton(
  text: String,
  modifier: Modifier = Modifier,
  enabled: Boolean = true,
  weight: Int = TupaTokens.Weight.Label,
  onClick: () -> Unit,
) {
  Box(
    modifier
      .clip(CircleShape)
      .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
      .heightIn(min = TupaTokens.Size.Touch)
      .padding(horizontal = 16.dp),
    contentAlignment = Alignment.Center,
  ) {
    val color = if (weight >= TupaTokens.Weight.Label) Tupa.colors.ink else Tupa.colors.muted
    ButtonWords(text, tupaText(16, weight, color))
  }
}

/** A round button with an icon, on the page or over a photo. */
@Composable
fun RoundButton(
  icon: TupaIcon,
  label: String,
  modifier: Modifier = Modifier,
  onClick: () -> Unit,
) {
  val colors = Tupa.colors
  val fill = if (Tupa.standsOnPhoto) colors.shade.copy(alpha = 0.42f) else colors.field
  Box(
    modifier
      .size(TupaTokens.Size.Touch + 4.dp)
      .pressable(depth = 0.92f, onClick = onClick)
      .background(fill, CircleShape),
    contentAlignment = Alignment.Center,
  ) {
    Icon(icon, label = label)
  }
}

/** One line to type in. The [label] stands in it until there is something, or an [example]. */
@Composable
fun Field(
  value: String,
  onChange: (String) -> Unit,
  label: String,
  modifier: Modifier = Modifier,
  example: String? = null,
  enabled: Boolean = true,
  options: KeyboardOptions = KeyboardOptions.Default,
  actions: KeyboardActions = KeyboardActions.Default,
  hides: VisualTransformation = VisualTransformation.None,
  /** What a password manager may fill in. */
  fills: ContentType? = null,
) {
  val colors = Tupa.colors
  val source = remember { MutableInteractionSource() }
  val focused by source.collectIsFocusedAsState()
  val edge by animateFloatAsState(if (focused) 1f else 0f, TupaTokens.Motion.lead(), label = "")
  val shape = RoundedCornerShape(TupaTokens.Radius.Field)
  BasicTextField(
    value,
    onChange,
    modifier.fillMaxWidth().semantics {
      contentDescription = label
      if (fills != null) contentType = fills
    },
    enabled = enabled,
    textStyle = tupaText(17, color = colors.ink),
    keyboardOptions = options,
    keyboardActions = actions,
    singleLine = true,
    visualTransformation = hides,
    interactionSource = source,
    cursorBrush = SolidColor(colors.ink),
  ) { field ->
    Box(
      Modifier.background(colors.field, shape)
        .border(1.5.dp, colors.outline.copy(alpha = colors.outline.alpha * edge), shape)
        .heightIn(min = TupaTokens.Size.Field)
        .padding(horizontal = 20.dp),
      contentAlignment = Alignment.CenterStart,
    ) {
      if (value.isEmpty()) Text(example ?: label, style = tupaText(17, color = colors.muted))
      field()
    }
  }
}

/** Something that lies on a page or a sheet and lets a little of it through. */
@Composable
fun Card(
  modifier: Modifier = Modifier,
  padding: PaddingValues = PaddingValues(20.dp),
  content: @Composable ColumnScope.() -> Unit,
) {
  val colors = Tupa.colors
  val fill = if (Tupa.standsOnPhoto) colors.shade.copy(alpha = 0.62f) else colors.surface
  Column(
    modifier
      .fillMaxWidth()
      .clip(RoundedCornerShape(TupaTokens.Radius.Card))
      .background(fill)
      .padding(padding),
    content = content,
  )
}

/**
 * One line of the settings: what it is, how it stands, and what can be done. The light in the icon
 * is on while [lit]. A long [action], as in German or with large text, goes below the words.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingRow(
  title: String,
  modifier: Modifier = Modifier,
  detail: String? = null,
  icon: TupaIcon? = null,
  lit: Boolean = true,
  /** The [detail] says what went wrong. */
  isProblem: Boolean = false,
  action: (@Composable () -> Unit)? = null,
) {
  Row(
    modifier.fillMaxWidth().heightIn(min = TupaTokens.Size.Control),
    Arrangement.spacedBy(14.dp),
    Alignment.CenterVertically,
  ) {
    icon?.let { Icon(it, size = 28.dp, lit = lit) }
    FlowRow(
      Modifier.weight(1f),
      Arrangement.spacedBy(14.dp),
      Arrangement.spacedBy(10.dp),
      Alignment.CenterVertically,
    ) {
      Column(Modifier.weight(1f).widthIn(min = 120.dp), Arrangement.spacedBy(TupaTokens.Space.Detail)) {
        Text(title, style = tupaText(17, TupaTokens.Weight.Label, leading = TupaTokens.Leading.Label))
        detail?.let {
          val color = if (isProblem) Tupa.colors.danger else Tupa.colors.muted
          Text(it, style = tupaText(14, color = color, leading = TupaTokens.Leading.Body))
        }
      }
      action?.invoke()
    }
  }
}

/** One line of the settings that opens. What people need once in a while waits behind it. */
@Composable
fun Fold(
  title: String,
  summary: String,
  icon: TupaIcon,
  modifier: Modifier = Modifier,
  content: @Composable ColumnScope.() -> Unit,
) {
  var open by rememberSaveable { mutableStateOf(false) }
  val turn by animateFloatAsState(if (open) 180f else 0f, TupaTokens.Motion.morph(), label = "turn")
  Column(modifier.fillMaxWidth().animateContentSize(TupaTokens.Motion.morph())) {
    SettingRow(
      title,
      Modifier.pressable(depth = 1f) { open = !open }.padding(vertical = 4.dp),
      detail = summary,
      icon = icon,
    ) {
      Icon(TupaIcon.Down, Modifier.graphicsLayer { rotationZ = turn }, 20.dp)
    }
    if (open) {
      Column(
        Modifier.padding(top = 6.dp, bottom = 14.dp),
        Arrangement.spacedBy(12.dp),
        content = content,
      )
    }
  }
}

/** On or off. The knob is always white. */
@Composable
fun Toggle(on: Boolean, label: String, onChange: (Boolean) -> Unit) {
  val colors = Tupa.colors
  Switch(
    on,
    onChange,
    Modifier.semantics { contentDescription = label },
    colors =
      SwitchDefaults.colors(
        checkedThumbColor = colors.onPhoto,
        checkedTrackColor = colors.stone,
        uncheckedThumbColor = colors.onPhoto,
        uncheckedTrackColor = colors.ink.copy(alpha = 0.24f),
        uncheckedBorderColor = colors.ink.copy(alpha = 0f),
      ),
  )
}

/** Starts where the words of a [SettingRow] with an icon start. */
fun Modifier.besideIcon() = padding(start = 42.dp)

/** A few choices side by side. The mark of the chosen one glides to the next. */
@Composable
fun <T> Segments(
  options: List<Pair<T, String>>,
  selected: T,
  modifier: Modifier = Modifier,
  onSelect: (T) -> Unit,
) {
  val colors = Tupa.colors
  val haptics = LocalHapticFeedback.current
  BoxWithConstraints(
    modifier
      .fillMaxWidth()
      .background(colors.field, CircleShape)
      .padding(4.dp)
      .selectableGroup()
  ) {
    val width = maxWidth / options.size
    val at by
      animateDpAsState(
        width * options.indexOfFirst { it.first == selected }.coerceAtLeast(0),
        TupaTokens.Motion.trail(),
        label = "chosen",
      )
    Box(
      Modifier.offset(x = at)
        .width(width)
        .height(TupaTokens.Size.Touch)
        .background(colors.raised, CircleShape)
    )
    Row {
      for ((value, name) in options) {
        val on = value == selected
        Box(
          Modifier.width(width)
            .height(TupaTokens.Size.Touch)
            .clip(CircleShape)
            .selectable(on, role = Role.RadioButton) {
              if (!on) haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
              onSelect(value)
            },
          contentAlignment = Alignment.Center,
        ) {
          val color = if (on) colors.ink else colors.muted
          ButtonWords(name, tupaText(15, TupaTokens.Weight.Label, color), Modifier.padding(horizontal = 6.dp))
        }
      }
    }
  }
}

private const val HOLD = 900

/** An action that cannot be undone and needs a long press. The button fills while it is held. */
@Composable
fun HoldButton(
  text: String,
  modifier: Modifier = Modifier,
  /** Beside words, instead of across the card. */
  small: Boolean = false,
  onHeld: () -> Unit,
) {
  val colors = Tupa.colors
  val haptics = LocalHapticFeedback.current
  val scope = rememberCoroutineScope()
  val full = remember { Animatable(0f) }
  val act by rememberUpdatedState(onHeld)
  Box(
    modifier
      .then(if (small) Modifier else Modifier.fillMaxWidth())
      .clip(CircleShape)
      .background(colors.field)
      .heightIn(min = if (small) TupaTokens.Size.Touch else TupaTokens.Size.Control)
      .pointerInput(Unit) {
        awaitEachGesture {
          val _ = awaitFirstDown()
          val fill =
            scope.launch {
              full.animateTo(1f, tween(HOLD, easing = LinearEasing))
              haptics.performHapticFeedback(HapticFeedbackType.Confirm)
              act()
              full.animateTo(0f, TupaTokens.Motion.lead())
            }
          val _ = waitForUpOrCancellation()
          if (full.value < 1f) {
            fill.cancel()
            scope.launch { full.animateTo(0f, TupaTokens.Motion.lead()) }
          }
        }
      }
      // Whoever uses a screen reader confirms by a double tap.
      .clearAndSetSemantics {
        contentDescription = text
        role = Role.Button
        onClick {
          act()
          true
        }
      },
    contentAlignment = Alignment.Center,
  ) {
    val words = @Composable { color: androidx.compose.ui.graphics.Color ->
      val space = Modifier.padding(16.dp, 8.dp)
      // Across the card it may say in two lines what to do.
      if (small) ButtonWords(text, tupaText(15, 600, color), space)
      else Text(text, space, style = tupaText(16, 600, color), textAlign = TextAlign.Center)
    }
    words(colors.danger)
    Box(
      Modifier.matchParentSize()
        .drawWithContent {
          clipRect(right = size.width * full.value) { this@drawWithContent.drawContent() }
        }
        .background(colors.dangerFill),
      contentAlignment = Alignment.Center,
    ) {
      words(colors.onPhoto)
    }
  }
}
