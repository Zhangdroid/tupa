package one.tupa.app

import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

import kotlin.math.PI
import kotlin.math.pow
import kotlin.math.sin
import kotlinx.coroutines.delay
import one.tupa.account.usesFahrenheit
import one.tupa.design.Tupa
import one.tupa.design.arrives
import one.tupa.messages.Messages
import one.tupa.messages.wordsOf
import one.tupa.world.WeatherCondition
import one.tupa.world.degreesText
import one.tupa.world.warmth

/** How an emoji moves. It says what the thing does: a hand waves, a plane is in the air. */
enum class Move(
  /** Seconds before it starts, and how long it takes. */
  private val wait: Double,
  private val time: Double,
  internal val anchor: TransformOrigin = TransformOrigin.Center,
) {
  Wave(0.5, 1.9, TransformOrigin(0.7f, 0.82f)),
  Spin(0.4, 7.0),
  Drift(0.3, 5.2),
  Rain(0.3, 5.2),
  Snow(0.3, 5.6),
  Glint(0.4, 3.6),
  Hop(0.5, 4.6),
  Shake(0.6, 1.5, TransformOrigin(0.5f, 0.9f));

  internal val length = wait + time

  internal class Pose(val angle: Double = 0.0, val x: Double = 0.0, val y: Double = 0.0)

  /**
   * Every way is one smooth curve that starts and ends at rest where it began, so nothing jerks or
   * jumps back. `packages/app-web/src/moment/moves.ts` has the same.
   */
  internal fun pose(seconds: Double): Pose {
    val part = (seconds - wait) / time
    if (part <= 0 || part >= 1) return Pose()
    val turn = 2 * PI * part
    // Swells and settles, slowest at both ends.
    val swell = sin(PI * part).pow(2)
    return when (this) {
      Wave -> Pose(18 * swell * sin(3 * turn))
      // One whole turn. After half of one, the light on the sun would jump.
      Spin -> Pose(360 * part.pow(3) * (part * (6 * part - 15) + 10))
      Drift -> Pose(x = 0.16 * swell * sin(turn))
      Rain -> Pose(x = 0.1 * swell * sin(turn))
      Snow -> Pose(26 * swell * sin(turn), y = 0.1 * swell)
      Glint -> Pose(-8 * swell)
      // Its nose goes up as it climbs and down as it sinks.
      Hop -> Pose(-7 * swell * sin(turn), 0.12 * swell, -0.2 * swell)
      Shake -> Pose(7 * swell * sin(4 * turn))
    }
  }
}

/**
 * An emoji with a small life of its own. It plays when it appears, when it is touched, and again
 * after a pause. It is a detail in a sentence, never a button or an icon.
 */
@Composable
fun Living(emoji: String, move: Move, style: TextStyle = LocalTextStyle.current) {
  val calm = Tupa.reduceMotion
  var seconds by remember { mutableDoubleStateOf(0.0) }
  var touched by remember { mutableIntStateOf(0) }
  LaunchedEffect(move, touched, calm) {
    while (!calm) {
      val start = withFrameNanos { it }
      while (seconds < move.length) seconds = withFrameNanos { (it - start) / 1e9 }
      seconds = 0.0
      delay(5000)
    }
  }
  Text(
    emoji,
    Modifier.clearAndSetSemantics {}
      .pointerInput(Unit) { detectTapGestures { touched++ } }
      .graphicsLayer {
        val pose = move.pose(seconds)
        rotationZ = pose.angle.toFloat()
        translationX = pose.x.toFloat() * size.height
        translationY = pose.y.toFloat() * size.height
        transformOrigin = move.anchor
      },
    style = style,
  )
}

/** What the sky looks like there, by day or by night. Null shows only the time of day. */
fun skyOf(condition: WeatherCondition?, daylight: Boolean): Pair<String, Move> =
  when (condition) {
    WeatherCondition.PartlyCloudy -> (if (daylight) "⛅️" else "☁️") to Move.Drift
    WeatherCondition.Cloudy -> "☁️" to Move.Drift
    WeatherCondition.Fog -> "🌫️" to Move.Drift
    WeatherCondition.Drizzle -> "🌦️" to Move.Rain
    WeatherCondition.Rain -> "🌧️" to Move.Rain
    WeatherCondition.Snow -> "❄️" to Move.Snow
    WeatherCondition.Thunder -> "⛈️" to Move.Rain
    WeatherCondition.Clear,
    null -> if (daylight) "☀️" to Move.Spin else "🌙" to Move.Glint
  }

/** In the unit that this person reads. */
@Composable
fun degrees(celsius: Double): String =
  degreesText(celsius, LocalSpeech.current.choices.usesFahrenheit(LocalLocale.current.platformLocale))

/** A temperature whose color says how it feels. */
@Composable
fun Degrees(celsius: Double, style: TextStyle = LocalTextStyle.current) {
  val feel = warmth(celsius)
  val color =
    if (feel < 0) Tupa.colors.cool else if (feel > 0) Tupa.colors.warm else Tupa.colors.ink
  Text(degrees(celsius), style = style.merge(color = color, fontWeight = FontWeight.Bold))
}

/**
 * A sentence with living things in it. The words in `b` are bold. [detail] draws what a tag without
 * words stands for, and [spoken] says what it reads as.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Sentence(
  pieces: List<Messages.Piece>,
  style: TextStyle,
  modifier: Modifier = Modifier,
  order: Int = 0,
  shown: Boolean = true,
  spoken: @Composable (tag: String) -> String = { "" },
  detail: @Composable (tag: String) -> Unit = {},
) {
  val lines = remember(pieces) {
    // What may not be parted by the end of a line stays in one group.
    val groups = mutableListOf(mutableListOf<one.tupa.messages.Word>())
    val words = wordsOf(pieces)
    words.forEachIndexed { index, word ->
      groups.last().add(word)
      // A last sign, such as an emoji, never stands alone on a line.
      val held = index == words.size - 2 && words.last().text.isEmpty()
      if (word.breaks && !held && index < words.lastIndex) groups.add(mutableListOf())
    }
    groups
  }
  val says = pieces.map { if (it.text.isEmpty()) spoken(it.tag.orEmpty()) else it.text }.joinToString("")
  FlowRow(
    modifier.clearAndSetSemantics { contentDescription = says },
    itemVerticalAlignment = Alignment.CenterVertically,
  ) {
    lines.forEachIndexed { index, group ->
      Row(Modifier.arrives(order + index / 2, shown), Arrangement.Start, Alignment.CenterVertically) {
        for (word in group) {
          val space = if (word.space) " " else ""
          val tag = word.tag
          if (word.text.isEmpty() && tag != null) {
            detail(tag)
            if (word.space) Text(space, style = style)
          } else if (tag == "b" || tag == "go") {
            Text(
              word.text + space,
              style = style.merge(color = Tupa.colors.ink, fontWeight = FontWeight.Bold),
            )
          } else Text(word.text + space, style = style)
        }
      }
    }
  }
}
