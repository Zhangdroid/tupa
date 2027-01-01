package one.tupa.design

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp

/** Starts at once and settles slowly. */
val Smooth = CubicBezierEasing(0.22f, 0.8f, 0.3f, 1f)

/** Where the next page lies, seen from this one. */
enum class PageStep(internal val shift: Int) {
  Deeper(28),
  Back(-28),
  Beside(0),
}

/** The old words leave at once, the new ones glide a short way, as `packages/shared/design/language.md` says. */
@Composable
fun pageChange(step: PageStep): ContentTransform {
  if (Tupa.reduceMotion) return fadeIn(tween(120)) togetherWith fadeOut(tween(120))
  val shift = with(LocalDensity.current) { step.shift.dp.roundToPx() }
  val enter: EnterTransition =
    fadeIn(tween(300, 100, LinearOutSlowInEasing)) +
      slideInHorizontally(tween(300, 100, LinearOutSlowInEasing)) { shift }
  val exit: ExitTransition = fadeOut(tween(140))
  return ContentTransform(enter, exit, sizeTransform = SizeTransform(clip = false) { _, _ -> TupaTokens.Motion.morph() })
}

/**
 * The parts of a screen that has just opened come in one after another. With [shown] they wait for
 * something else first.
 */
@Composable
fun Modifier.arrives(order: Int, shown: Boolean = true): Modifier {
  val calm = Tupa.reduceMotion
  // Someone who comes back finds everything in its place.
  var been by rememberSaveable { mutableStateOf(false) }
  val here = remember { Animatable(if (been) 1f else 0f) }
  LaunchedEffect(shown) {
    if (!shown) return@LaunchedEffect
    been = true
    here.animateTo(1f, tween(if (calm) 120 else 560, if (calm) 0 else 60 + order * 60, Smooth))
  }
  return graphicsLayer {
    alpha = here.value
    if (!calm) translationY = (1 - here.value) * 20.dp.toPx()
  }
}
