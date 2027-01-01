package one.tupa.account

import kotlin.math.max
import kotlin.math.min

/**
 * Which square of a picture to keep. [x] and [y] are its middle, as parts of the picture. With a
 * [zoom] of 1 it is the largest square that fits. `packages/web/account/src/crop.ts` does the same on
 * the web.
 */
data class Crop(val x: Float, val y: Float, val zoom: Float = 1f) {
  /** The side of the square, in points of the picture. */
  fun side(width: Int, height: Int) = min(width, height) / zoom

  /** The nearest square that does not reach over an edge. */
  fun inside(width: Int, height: Int): Crop {
    val next = copy(zoom = min(MOST, max(1f, zoom)))
    val half = next.side(width, height) / 2
    val (w, h) = half / width to half / height
    return next.copy(x = min(1 - w, max(w, x)), y = min(1 - h, max(h, y)))
  }

  /** Moves the picture under the frame. The distance is in parts of the frame. */
  fun moved(right: Float, down: Float, width: Int, height: Int): Crop {
    val side = side(width, height)
    return copy(x = x - right * side / width, y = y - down * side / height).inside(width, height)
  }

  companion object {
    private const val MOST = 4f

    /** Faces are above the middle of a tall picture. */
    fun first(width: Int, height: Int) = Crop(0.5f, 0.4f).inside(width, height)
  }
}
