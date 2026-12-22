package one.tupa.design

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private val paths = mutableMapOf<String, Path>()

private fun known(data: String) =
  paths.getOrPut(data) { TupaIcon.path(data).apply { fillType = PathFillType.EvenOdd } }

/** An icon in the color of the words around it. Give a [label] when no words say the same. */
@Composable
fun Icon(
  icon: TupaIcon,
  modifier: Modifier = Modifier,
  size: Dp = 24.dp,
  label: String? = null,
  color: Color = LocalContentColor.current,
) {
  val light = Tupa.colors.lit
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
