package one.tupa.account

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class MiddleTest {
  @Test
  fun `A point in the middle keeps the whole picture`() =
    assertEquals(PicturePart(0f, 0f, 1f, 1f), PicturePart.around(0.5f, 0.5f))

  @Test
  fun `Another point becomes the middle, and nothing reaches over an edge`() {
    val part = PicturePart.around(0.7f, 0.25f)
    assertEquals(0.7f, part.x, 0.001f)
    assertEquals(0.6f, part.width, 0.001f)
    assertEquals(0.5f, part.height, 0.001f)
    assertEquals(0f, part.top, 0.001f)
    // A corner leaves at least two fifths of each side.
    assertEquals(0.4f, PicturePart.around(0f, 1f).width, 0.001f)
  }

  @Test
  fun `A window is full of the picture`() {
    val part = PicturePart.around(0.7f, 0.5f)
    for ((wide, high) in listOf(60f to 120f, 204f to 120f)) {
      val scale = part.scale(400, 300, wide, high)
      assertTrue(part.width * 400 * scale >= wide - 0.01f)
      assertTrue(part.height * 300 * scale >= high - 0.01f)
    }
  }
}
