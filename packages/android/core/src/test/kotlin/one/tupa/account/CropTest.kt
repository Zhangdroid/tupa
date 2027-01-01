package one.tupa.account

import kotlin.test.Test
import kotlin.test.assertEquals

class CropTest {
  @Test
  fun `starts with the largest square, above the middle of a tall picture`() {
    val crop = Crop.first(100, 200)
    assertEquals(100f, crop.side(100, 200))
    assertEquals(Crop(0.5f, 0.4f), crop)
  }

  @Test
  fun `never reaches over an edge`() {
    assertEquals(Crop(0.5f, 0.75f), Crop(0.5f, 0.4f).moved(0f, -3f, 100, 200))
    assertEquals(Crop(0.5f, 0.25f), Crop(3f, -3f, 0.2f).inside(100, 200))
  }

  @Test
  fun `the picture follows the finger at every zoom`() {
    assertEquals(Crop(0.375f, 0.5f, 2f), Crop(0.5f, 0.5f, 2f).moved(0.25f, 0f, 100, 100))
  }
}
