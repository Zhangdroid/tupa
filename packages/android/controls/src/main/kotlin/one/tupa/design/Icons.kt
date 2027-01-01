package one.tupa.design

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

internal val LocalOnGlass = staticCompositionLocalOf { false }

/** What is inside floats over the page, so its icons look like glass. Over a photo they always do. */
@Composable
fun OnGlass(content: @Composable () -> Unit) =
  CompositionLocalProvider(LocalOnGlass provides true, content = content)

private val paths = mutableMapOf<String, Path>()

private fun known(data: String) =
  paths.getOrPut(data) { TupaIcon.path(data).apply { fillType = PathFillType.EvenOdd } }

/** The part of a thing that shows when its outside moves away: an edge of the glass. */
private fun edge(icon: TupaIcon, by: Offset) =
  paths.getOrPut("$by " + icon.outside) {
    val cover = Path().apply { addPath(known(icon.outside!!), by) }
    Path.combine(PathOperation.Difference, known(icon.solid!!), cover)
  }

/** From the upper right, as in our pictures. */
private fun fall(stops: Array<Pair<Float, Color>>) =
  Brush.linearGradient(*stops, start = Offset(16f, 2f), end = Offset(8f, 22f))

private fun DrawScope.spread(
  path: Path,
  stops: Array<Pair<Float, Color>>,
  x: Float,
  y: Float,
  radius: Float,
  on: Float,
) = drawPath(path, Brush.radialGradient(*stops, center = Offset(x, y), radius = radius), on)

/**
 * An icon in the color of the words around it. Give a [label] when no words say the same.
 * On glass a thing has thickness and catches the light, see [OnGlass].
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
  val light = lerp(color.copy(alpha = color.alpha * 0.72f), Tupa.colors.lit, on)
  val named = if (label == null) modifier else modifier.semantics { contentDescription = label }
  val glass = (LocalOnGlass.current || Tupa.standsOnPhoto) && icon.outside != null
  Canvas(named.size(size)) {
    scale(this.size.width / 24, pivot = Offset.Zero) {
      icon.solid?.let { drawPath(known(it), color) }
      if (glass) {
        val solid = known(icon.solid!!)
        val (x, y, half) = icon.lamp!!
        drawPath(solid, fall(Gloss.body))
        spread(solid, Gloss.glow, x, y, half + Gloss.REACH, on)
        drawPath(edge(icon, Gloss.farBy), fall(Gloss.far))
        drawPath(edge(icon, Gloss.nearBy), fall(Gloss.near))
      }
      icon.lit?.let { drawPath(known(it), light) }
      if (glass) {
        val (x, y, half) = icon.lamp!!
        spread(known(icon.lit!!), Gloss.lamp, x + half * 0.1f, y - half * 0.2f, half * 1.5f, on)
      }
      icon.line?.let {
        drawPath(known(it), color, style = Stroke(1.9f, cap = StrokeCap.Round, join = StrokeJoin.Round))
      }
    }
  }
}
