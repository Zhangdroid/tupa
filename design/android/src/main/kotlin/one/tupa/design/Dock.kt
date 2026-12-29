package one.tupa.design

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.AccessibilityManager
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

/** How much room the plus takes at the end of a page. */
val DockRoom = 92.dp

/**
 * The one plus of an app, at the bottom right. The page fades out into [behind] below it, so no line
 * loses its end there.
 */
@Composable
fun BoxScope.Plus(label: String, behind: Color = Tupa.colors.page, onClick: () -> Unit) {
  Box(
    Modifier.align(Alignment.BottomCenter)
      .fillMaxWidth()
      .background(Brush.verticalGradient(0f to behind.copy(alpha = 0f), 0.6f to behind.copy(alpha = 0.94f)))
      .navigationBarsPadding()
      .height(DockRoom),
    Alignment.Center,
  ) {
    Box(Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(end = 20.dp), Alignment.CenterEnd) {
      val colors = Tupa.colors
      Box(
        Modifier.pressable(depth = 0.92f, onClick = onClick)
          .shadow(10.dp, CircleShape, ambientColor = colors.shade, spotColor = colors.shade)
          .background(colors.ink, CircleShape)
          .size(60.dp),
        Alignment.Center,
      ) {
        Icon(TupaIcon.Plus, size = 26.dp, label = label, color = colors.onInk)
      }
    }
  }
}

/** Says for a moment what has just happened, and offers to take it back. */
@Stable
class Notices {
  internal class Notice(val text: String, val undoLabel: String?, val undo: () -> Unit)

  internal var now by mutableStateOf<Notice?>(null)

  fun show(text: String, undoLabel: String? = null, undo: () -> Unit = {}) {
    now = Notice(text, undoLabel, undo)
  }

  /** What it says is no longer true. */
  fun hide() {
    now = null
  }
}

/** Android can be told that its owner needs longer to read or to tap. */
internal fun AccessibilityManager?.enough(usual: Long, hasButton: Boolean = false): Long =
  this?.calculateRecommendedTimeoutMillis(usual, containsText = true, containsControls = hasButton) ?: usual

/** Where [notices] appear: at the bottom, beside the plus. */
@Composable
fun BoxScope.NoticeBar(notices: Notices) {
  val shown = notices.now
  val people = LocalAccessibilityManager.current
  LaunchedEffect(shown) {
    if (shown == null) return@LaunchedEffect
    // Taking something back needs time to think.
    val usual = if (shown.undoLabel == null) 2600L else 6000L
    delay(people.enough(usual, hasButton = shown.undoLabel != null))
    if (notices.now == shown) notices.now = null
  }
  // Beside the plus, or above it where a narrow phone or large text would break the words into three lines.
  val narrow = LocalConfiguration.current.run { screenWidthDp / fontScale } <= 360
  AnimatedContent(
    shown,
    Modifier.align(Alignment.BottomStart)
      // Above the keyboard too: what goes away while someone writes can be taken back as well.
      .imePadding()
      .navigationBarsPadding()
      .padding(start = 16.dp, end = if (narrow) 16.dp else 92.dp, bottom = if (narrow) 88.dp else 20.dp),
    transitionSpec = {
      ContentTransform(
        fadeIn(tween(240)) + slideInVertically(tween(320, easing = Smooth)) { it / 2 },
        fadeOut(tween(160)) + slideOutVertically(tween(200)) { it / 3 },
      )
    },
    label = "notice",
  ) { notice ->
    if (notice != null) {
      Row(
        // As round as one line of it is high.
        Modifier.shadow(12.dp, RoundedCornerShape(26.dp))
          .background(Tupa.colors.floating, RoundedCornerShape(26.dp))
          .heightIn(min = 52.dp)
          .padding(start = 20.dp, end = if (notice.undoLabel == null) 20.dp else 6.dp)
          .semantics { liveRegion = LiveRegionMode.Polite },
        Arrangement.spacedBy(4.dp),
        Alignment.CenterVertically,
      ) {
        Text(notice.text, Modifier.weight(1f, fill = false).padding(vertical = 10.dp), style = tupaText(15, 600))
        notice.undoLabel?.let {
          QuietButton(it) {
            notices.now = null
            notice.undo()
          }
        }
      }
    }
  }
}
