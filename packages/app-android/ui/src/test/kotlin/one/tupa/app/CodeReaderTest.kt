package one.tupa.app

import com.google.zxing.BarcodeFormat
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.qrcode.QRCodeWriter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CodeReaderTest {
  private val link = "https://my.example.com/pair#pair_" + "0123456789abcdef".repeat(4)

  /** A camera picture, wider than high, with rows longer than the picture. */
  private fun picture(dark: Int, bright: Int, draws: (Int, Int) -> Boolean): PlanarYUVLuminanceSource {
    val (row, width, height) = Triple(704, 640, 480)
    val bytes = ByteArray(row * height) { at ->
      (if (draws(at % row, at / row)) dark else bright).toByte()
    }
    return PlanarYUVLuminanceSource(bytes, row, height, 0, 0, width, height, false)
  }

  private val code = QRCodeWriter().encode(link, BarcodeFormat.QR_CODE, 300, 300)

  private fun on(x: Int, y: Int) = x - 170 in 0..<300 && y - 90 in 0..<300 && code[x - 170, y - 90]

  @Test
  fun `reads a sign-in code`() = assertEquals(link, CodeReader().read(picture(20, 230, ::on)))

  @Test
  fun `reads it from a phone that is held sideways`() =
    assertEquals(link, CodeReader().read(picture(20, 230) { x, y -> on(y + 80, 639 - 80 - x) }))

  @Test
  fun `reads it from a dark page`() =
    assertEquals(link, CodeReader().read(picture(230, 20, ::on)))

  @Test
  fun `finds nothing in a picture without a code`() {
    val reader = CodeReader()
    assertNull(reader.read(picture(20, 230) { x, y -> (x / 9 + y / 7) % 3 == 0 }))
    // And goes on to the next picture.
    assertEquals(link, reader.read(picture(20, 230, ::on)))
  }
}
