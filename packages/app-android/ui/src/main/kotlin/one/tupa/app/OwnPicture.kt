package one.tupa.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import androidx.core.graphics.createBitmap
import androidx.core.graphics.scale
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** A picture that is ready to keep, with what a record says about it. */
class OwnPicture(
  val file: ByteArray,
  val width: Int,
  val height: Int,
  /** Stands in while the picture loads. */
  val color: String,
)

/** Wide enough for a large screen, and small enough to send over a phone network. */
private const val LONGEST = 2400

/** Drawing it again also drops where and when it was taken. Null when it can't be read. */
suspend fun preparePicture(context: Context, address: Uri): OwnPicture? =
  withContext(Dispatchers.IO) {
    runCatching {
        val source = ImageDecoder.createSource(context.contentResolver, address)
        val picture =
          ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val longest = max(info.size.width, info.size.height)
            if (longest > LONGEST) {
              val scale = LONGEST.toFloat() / longest
              decoder.setTargetSize(
                (info.size.width * scale).roundToInt().coerceAtLeast(1),
                (info.size.height * scale).roundToInt().coerceAtLeast(1),
              )
            }
          }
        // JPEG has no transparency and would show black.
        val paper = createBitmap(picture.width, picture.height)
        Canvas(paper).apply {
          drawColor(Color.WHITE)
          drawBitmap(picture, 0f, 0f, null)
        }
        val file = ByteArrayOutputStream()
        check(paper.compress(Bitmap.CompressFormat.JPEG, 84, file))
        // Halving it again and again gives the average of all points.
        var dot = paper
        while (dot.width > 1 || dot.height > 1) {
          dot = dot.scale(max(1, dot.width / 2), max(1, dot.height / 2))
        }
        val color = "#%06x".format(dot.getPixel(0, 0) and 0xFFFFFF)
        OwnPicture(file.toByteArray(), paper.width, paper.height, color)
      }
      .getOrNull()
  }

/**
 * Opens the photos of the phone to choose one. The app sees only that one, so it asks for no
 * permission. [onPicked] gets null when the picture can't be read, and nothing when someone turns
 * back.
 */
@Composable
fun rememberPicturePicker(onPicked: (OwnPicture?) -> Unit): () -> Unit {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val picker =
    rememberLauncherForActivityResult(PickVisualMedia()) { address ->
      if (address != null) scope.launch { onPicked(preparePicture(context, address)) }
    }
  return { picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly)) }
}
