package one.tupa.design

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.IndicationNodeFactory
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.drawscope.ContentDrawScope
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.node.DelegatableNode
import androidx.compose.ui.node.DrawModifierNode
import androidx.compose.ui.node.invalidateDraw
import androidx.compose.ui.node.requireGraphicsContext
import androidx.compose.ui.semantics.Role
import kotlinx.coroutines.launch

/** A row dims while a finger is on it. */
internal object Dimming : IndicationNodeFactory {
  override fun create(interactionSource: InteractionSource): DelegatableNode = Node(interactionSource)

  override fun hashCode() = -1

  override fun equals(other: Any?) = other === this

  private class Node(private val source: InteractionSource) : Modifier.Node(), DrawModifierNode {
    private val strength = Animatable(1f)

    override fun onAttach() {
      coroutineScope.launch {
        source.interactions.collect {
          val target = if (it is PressInteraction.Press) 0.5f else 1f
          launch { strength.animateTo(target, TupaTokens.Motion.lead()) { invalidateDraw() } }
        }
      }
    }

    override fun ContentDrawScope.draw() {
      if (strength.value >= 1f) return drawContent()
      val graphics = requireGraphicsContext()
      val layer = graphics.createGraphicsLayer()
      layer.record { this@draw.drawContent() }
      layer.alpha = strength.value
      drawLayer(layer)
      graphics.releaseGraphicsLayer(layer)
    }
  }
}

/** Gives way a little under the finger, as a card, a picture or a button does. */
@Composable
fun Modifier.pressable(
  label: String? = null,
  enabled: Boolean = true,
  depth: Float = 0.975f,
  role: Role = Role.Button,
  onClick: () -> Unit,
): Modifier {
  val source = remember { MutableInteractionSource() }
  val pressed by source.collectIsPressedAsState()
  val size by
    animateFloatAsState(
      if (pressed && !Tupa.reduceMotion) depth else 1f,
      TupaTokens.Motion.lift(),
      label = "press",
    )
  return scale(size)
    .clickable(source, indication = null, enabled, onClickLabel = label, role, onClick = onClick)
}
