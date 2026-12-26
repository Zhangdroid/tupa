package one.tupa.design

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogWindowProvider
import kotlinx.coroutines.launch

/** The system would lay a bar of its own color behind its three buttons. The sheet goes on there. */
@Composable
private fun ReachesTheEnd() {
  val window = (LocalView.current.parent as? DialogWindowProvider)?.window
  SideEffect { window?.isNavigationBarContrastEnforced = false }
}

/**
 * A sheet to read or to change small things in at once. A pull, a tap beside it or back close it.
 * [action] stands at its top right, and [foot] stays in view above the keyboard.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(
  title: String,
  close: String,
  onClosed: () -> Unit,
  action: @Composable (dismiss: () -> Unit) -> Unit = {},
  foot: (@Composable () -> Unit)? = null,
  content: @Composable ColumnScope.(dismiss: () -> Unit) -> Unit,
) {
  val colors = Tupa.colors
  val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
  val scope = rememberCoroutineScope()
  val dismiss: () -> Unit = {
    scope.launch { state.hide() }.invokeOnCompletion { if (!state.isVisible) onClosed() }
  }
  ModalBottomSheet(
    onDismissRequest = onClosed,
    sheetState = state,
    shape = RoundedCornerShape(topStart = TupaTokens.Radius.Sheet, topEnd = TupaTokens.Radius.Sheet),
    containerColor = colors.page,
    contentColor = colors.ink,
    tonalElevation = 0.dp,
    scrimColor = colors.shade.copy(alpha = 0.4f),
    dragHandle = {
      Box(
        Modifier.padding(top = 10.dp)
          .size(36.dp, 5.dp)
          .background(colors.ink.copy(alpha = 0.2f), CircleShape)
      )
    },
  ) {
    OnGlass {
      ReachesTheEnd()
      Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
        RoundButton(TupaIcon.Close, close, onClick = dismiss)
        Text(
          title,
          // Between the two buttons.
          Modifier.align(Alignment.Center).padding(horizontal = 56.dp).semantics { heading() },
          style = tupaText(17, 600),
          textAlign = TextAlign.Center,
        )
        Box(Modifier.align(Alignment.CenterEnd)) { action(dismiss) }
      }
      Column(Modifier.imePadding()) {
        Column(
          Modifier.weight(1f, fill = false)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp)
            .padding(top = 8.dp, bottom = 20.dp)
            .then(if (foot == null) Modifier.navigationBarsPadding() else Modifier),
        ) {
          content(dismiss)
        }
        foot?.let {
          Box(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp).navigationBarsPadding()) {
            it()
          }
        }
      }
    }
  }
}

/**
 * A sheet that begins with a picture as wide as itself. Its buttons lie over the picture. Before the
 * words at the foot of the picture slide under them, they stand on the page and carry the [title].
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CoverSheet(
  title: String,
  close: String,
  onClosed: () -> Unit,
  cover: @Composable () -> Unit,
  action: @Composable (dismiss: () -> Unit) -> Unit = {},
  foot: @Composable () -> Unit = {},
  scroll: ScrollState = rememberScrollState(),
  content: @Composable ColumnScope.(dismiss: () -> Unit) -> Unit,
) {
  val colors = Tupa.colors
  val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
  val scope = rememberCoroutineScope()
  val dismiss: () -> Unit = {
    scope.launch { state.hide() }.invokeOnCompletion { if (!state.isVisible) onClosed() }
  }
  ModalBottomSheet(
    onDismissRequest = onClosed,
    sheetState = state,
    shape = RoundedCornerShape(topStart = TupaTokens.Radius.Sheet, topEnd = TupaTokens.Radius.Sheet),
    containerColor = colors.page,
    contentColor = colors.ink,
    tonalElevation = 0.dp,
    scrimColor = colors.shade.copy(alpha = 0.4f),
    dragHandle = null,
  ) {
    OnGlass {
      ReachesTheEnd()
      var height by remember { mutableIntStateOf(0) }
      // The buttons, and the words in the picture below them.
      val bar = with(LocalDensity.current) { (72 + 110).dp.roundToPx() }
      val gone by remember { derivedStateOf { height > 0 && scroll.value > height - bar } }
      val page by animateFloatAsState(if (gone) 1f else 0f, tween(200), label = "gone")
      Box(Modifier.imePadding()) {
        Column(Modifier.verticalScroll(scroll)) {
          Box(Modifier.onSizeChanged { height = it.height }) { OnPhoto(cover) }
          Column(Modifier.padding(horizontal = 16.dp, vertical = 20.dp).navigationBarsPadding()) {
            content(dismiss)
          }
        }
        Box(
          Modifier.fillMaxWidth()
            .background(colors.page.copy(alpha = page))
            .padding(horizontal = 16.dp)
            .padding(top = 16.dp, bottom = 6.dp)
        ) {
          val buttons =
            @Composable {
              RoundButton(TupaIcon.Close, close, onClick = dismiss)
              Box(Modifier.align(Alignment.CenterEnd)) { action(dismiss) }
            }
          if (gone) buttons() else OnPhoto(buttons)
          Text(
            title,
            Modifier.align(Alignment.Center)
              .padding(horizontal = 56.dp)
              .alpha(page)
              .semantics { heading() },
            style = tupaText(17, 600),
            textAlign = TextAlign.Center,
          )
        }
        Box(
          Modifier.align(Alignment.TopCenter)
            .padding(top = 8.dp)
            .size(36.dp, 5.dp)
            .background(
              if (gone) colors.ink.copy(alpha = 0.2f) else colors.onPhoto.copy(alpha = 0.6f),
              CircleShape,
            )
        )
        Box(Modifier.align(Alignment.BottomCenter)) { foot() }
      }
    }
  }
}

/** One of so many that people look for it by name. It opens on a sheet of its own. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun <T> LongChoice(
  title: String,
  close: String,
  options: List<Pair<T, String>>,
  selected: T,
  onClosed: () -> Unit,
  onSelect: (T) -> Unit,
) {
  val colors = Tupa.colors
  val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
  val scope = rememberCoroutineScope()
  val dismiss: () -> Unit = {
    scope.launch { state.hide() }.invokeOnCompletion { if (!state.isVisible) onClosed() }
  }
  var words by remember { mutableStateOf("") }
  // The chosen one is in sight at once.
  val shown =
    remember(words, options) {
      if (words.isBlank()) options.sortedByDescending { it.first == selected }
      else options.filter { it.second.contains(words.trim(), ignoreCase = true) }
    }
  ModalBottomSheet(
    onDismissRequest = onClosed,
    sheetState = state,
    shape = RoundedCornerShape(topStart = TupaTokens.Radius.Sheet, topEnd = TupaTokens.Radius.Sheet),
    containerColor = colors.page,
    contentColor = colors.ink,
    tonalElevation = 0.dp,
    scrimColor = colors.shade.copy(alpha = 0.4f),
    dragHandle = null,
  ) {
    OnGlass {
      ReachesTheEnd()
      Column(Modifier.fillMaxHeight(0.9f).imePadding()) {
        Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 16.dp, bottom = 10.dp)) {
          RoundButton(TupaIcon.Close, close, onClick = dismiss)
          Text(
            title,
            Modifier.align(Alignment.Center).padding(horizontal = 56.dp).semantics { heading() },
            style = tupaText(17, 600),
            textAlign = TextAlign.Center,
          )
        }
        FormGroup(Modifier.padding(horizontal = 16.dp)) { TextRow(title, words, { words = it }) }
        LazyColumn(
          Modifier.fillMaxWidth().padding(top = 8.dp),
          contentPadding = PaddingValues(bottom = 24.dp),
        ) {
          items(shown) { (value, name) ->
            Row(
              Modifier.fillMaxWidth()
                .selectable(value == selected, role = Role.RadioButton) {
                  onSelect(value)
                  dismiss()
                }
                .heightIn(min = 52.dp)
                .padding(horizontal = 36.dp, vertical = 8.dp),
              Arrangement.spacedBy(12.dp),
              Alignment.CenterVertically,
            ) {
              Text(name, Modifier.weight(1f), style = tupaText(17, if (value == selected) 600 else 400))
              if (value == selected) Icon(TupaIcon.Check, size = 20.dp)
            }
          }
        }
      }
    }
  }
}
