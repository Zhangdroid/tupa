package one.tupa.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.core.graphics.createBitmap
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import one.tupa.account.Crop
import one.tupa.design.PrimaryButton
import one.tupa.design.QuietButton
import one.tupa.design.Sheet
import one.tupa.design.Tupa
import one.tupa.design.tupaText

/**
 * Cuts a round face out of a photo, on a sheet of its own. For people other than the one who is
 * signed in, who has [PersonSheet]. [onSave] gets a square JPEG.
 */
@Composable
fun CropSheet(title: String, photo: OwnPicture, onClosed: () -> Unit, onSave: (ByteArray) -> Unit) {
  val words = LocalSpeech.current.account
  val scope = rememberCoroutineScope()
  var own by remember { mutableStateOf(photo) }
  val picture = remember(own) { BitmapFactory.decodeByteArray(own.file, 0, own.file.size) }
  var crop by remember(own) { mutableStateOf(Crop.first(own.width, own.height)) }
  var problem by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }
  val pick = rememberPicturePicker { next ->
    problem = if (next == null) words("This photo cannot be opened. Try another.") else null
    if (next != null) own = next
  }
  Sheet(title, words("Cancel"), onClosed) { dismiss ->
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(18.dp), Alignment.CenterHorizontally) {
      CropPhoto(picture, crop, title, busy, { crop = it }, pick) {
        busy = true
        scope.launch {
          onSave(cut(picture, crop))
          dismiss()
        }
      }
      Problem(problem)
    }
  }
}

/** The photo under a round window, with what can be done about it. */
@Composable
internal fun CropPhoto(
  picture: Bitmap,
  crop: Crop,
  label: String,
  busy: Boolean,
  onChange: (Crop) -> Unit,
  onAnother: () -> Unit,
  onSave: () -> Unit,
) {
  val words = LocalSpeech.current.account
  CropFrame(picture, crop, label, onChange)
  Text(
    words("Drag and pinch until it fits."),
    textAlign = TextAlign.Center,
    style = tupaText(15, color = Tupa.colors.muted),
  )
  Column(horizontalAlignment = Alignment.CenterHorizontally) {
    PrimaryButton(words("Save"), busy = busy, onClick = onSave)
    QuietButton(words("Choose another"), Modifier.padding(top = 6.dp), enabled = !busy, onClick = onAnother)
  }
}

/** The picture under a round window. */
@Composable
private fun CropFrame(picture: Bitmap, crop: Crop, label: String, onChange: (Crop) -> Unit) {
  val image = remember(picture) { picture.asImageBitmap() }
  val now by rememberUpdatedState(crop)
  Canvas(
    Modifier.size(240.dp)
      .clip(CircleShape)
      .semantics { contentDescription = label }
      .pointerInput(picture) {
        detectTransformGestures { _, way, zoom, _ ->
          val (w, h) = picture.width to picture.height
          onChange(
            now
              .copy(zoom = now.zoom * zoom)
              .inside(w, h)
              .moved(way.x / size.width, way.y / size.height, w, h)
          )
        }
      }
  ) {
    val side = crop.side(picture.width, picture.height)
    drawImage(
      image,
      IntOffset(
        (crop.x * picture.width - side / 2).roundToInt(),
        (crop.y * picture.height - side / 2).roundToInt(),
      ),
      IntSize(side.roundToInt(), side.roundToInt()),
      dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()),
    )
  }
}

/** Sharp at the largest size on any screen, and about 40 KB. */
internal suspend fun cut(picture: Bitmap, crop: Crop): ByteArray =
  withContext(Dispatchers.Default) {
    val side = crop.side(picture.width, picture.height)
    val left = crop.x * picture.width - side / 2
    val top = crop.y * picture.height - side / 2
    val out = createBitmap(PHOTO, PHOTO)
    val scale = PHOTO / side
    android.graphics.Canvas(out).apply {
      scale(scale, scale)
      translate(-left, -top)
      drawBitmap(picture, 0f, 0f, android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG))
    }
    ByteArrayOutputStream().also { out.compress(Bitmap.CompressFormat.JPEG, 86, it) }.toByteArray()
  }

private const val PHOTO = 384
