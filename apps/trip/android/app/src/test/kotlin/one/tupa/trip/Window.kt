package one.tupa.trip.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.compose.ui.test.onFirst
import androidx.core.graphics.createBitmap
import java.nio.ByteBuffer
import org.robolectric.shadows.ShadowDialog

/** What a person sees: the page, and the sheets over it. */
internal fun ComposeTestRule.screen(): Bitmap {
  val page = onAllNodes(isRoot()).onFirst().captureToImage().asAndroidBitmap()
  val picture = page.copy(Bitmap.Config.ARGB_8888, true)
  // A sheet is a window of its own, which the capture above leaves out.
  for (sheet in ShadowDialog.getShownDialogs().filter { it.isShowing }) {
    runOnUiThread { sheet.window?.decorView?.draw(Canvas(picture)) }
  }
  return picture
}

/**
 * Pictures load on several threads, and the first two of them can meet while Robolectric looks up its Java
 * classes. Then the whole test process aborts with "Class not found: java/nio/FloatBuffer". Copying one pixel
 * before any page is up does that lookup alone.
 */
internal fun warmUpGraphics() {
  createBitmap(1, 1).copyPixelsFromBuffer(ByteBuffer.allocate(4))
}

/**
 * Hands what changed to the pages. Compose does so itself, but keeps in one place for the whole process whether
 * that is on its way. When a test ends just then, it never arrives, and no tap in the next test shows anything.
 */
internal fun deliverChanges() = Snapshot.sendApplyNotifications()
