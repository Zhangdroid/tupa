package one.tupa.account

import kotlin.math.max
import kotlin.math.min

/**
 * The largest part of a picture that has one point in its middle, in parts of the picture. Every
 * screen cuts a picture around its middle, a phone more at the sides and a computer more above and
 * below, so the point is in sight on all of them. `packages/app-web/src/photo/middle.ts` does the
 * same.
 */
data class PicturePart(val left: Float, val top: Float, val width: Float, val height: Float) {
  val x
    get() = left + width / 2

  val y
    get() = top + height / 2

  /** How much larger a picture is shown in a window that is full of this part, in its points. */
  fun scale(pictureWidth: Int, pictureHeight: Int, windowWidth: Float, windowHeight: Float) =
    max(windowWidth / (width * pictureWidth), windowHeight / (height * pictureHeight))

  companion object {
    /** Closer to an edge, too little of the picture would be left. */
    private const val EDGE = 0.2f

    fun around(x: Float, y: Float): PicturePart {
      val (right, down) = x.coerceIn(EDGE, 1 - EDGE) to y.coerceIn(EDGE, 1 - EDGE)
      val (w, h) = min(right, 1 - right) to min(down, 1 - down)
      return PicturePart(right - w, down - h, 2 * w, 2 * h)
    }
  }
}
