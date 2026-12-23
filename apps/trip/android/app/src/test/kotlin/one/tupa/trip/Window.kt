package one.tupa.trip.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.compose.ui.test.onFirst
import org.robolectric.shadows.ShadowDialog

/** What a person sees: the page, and the sheet over it. */
internal fun ComposeTestRule.screen(): Bitmap {
  val page = onAllNodes(isRoot()).onFirst().captureToImage().asAndroidBitmap()
  val picture = page.copy(Bitmap.Config.ARGB_8888, true)
  // A sheet is a window of its own, which the capture above leaves out.
  ShadowDialog.getLatestDialog()?.takeIf { it.isShowing }?.window?.let { window ->
    runOnUiThread { window.decorView.draw(Canvas(picture)) }
  }
  return picture
}
