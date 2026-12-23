package one.tupa.design

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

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
  foot: @Composable () -> Unit = {},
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
          .navigationBarsPadding(),
      ) {
        content(dismiss)
      }
      foot()
    }
  }
}
