package one.tupa.design

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private val paths = mutableMapOf<String, Path>()

private fun known(data: String) =
  paths.getOrPut(data) { TupaIcon.path(data).apply { fillType = PathFillType.EvenOdd } }

/**
 * An icon in the color of the words around it. Give a [label] when no words say the same.
 * Without [lit] the light in the thing is off, for something that is not in use.
 */
@Composable
fun Icon(
  icon: TupaIcon,
  modifier: Modifier = Modifier,
  size: Dp = 24.dp,
  label: String? = null,
  color: Color = LocalContentColor.current,
  lit: Boolean = true,
) {
  val on by animateFloatAsState(if (lit) 1f else 0f, tween(500), label = "light")
  val light = lerp(Tupa.colors.page.copy(alpha = 0.32f), Tupa.colors.lit, on)
  val named = if (label == null) modifier else modifier.semantics { contentDescription = label }
  Canvas(named.size(size)) {
    scale(this.size.width / 24, pivot = androidx.compose.ui.geometry.Offset.Zero) {
      icon.solid?.let { drawPath(known(it), color) }
      icon.lit?.let { drawPath(known(it), light) }
      icon.line?.let {
        drawPath(known(it), color, style = Stroke(1.9f, cap = StrokeCap.Round, join = StrokeJoin.Round))
      }
    }
  }
}
