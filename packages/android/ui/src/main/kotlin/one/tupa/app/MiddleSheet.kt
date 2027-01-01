package one.tupa.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.drag
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import one.tupa.account.PicturePart
import one.tupa.design.PrimaryButton
import one.tupa.design.Sheet
import one.tupa.design.Tupa
import one.tupa.design.tupaText

/** What [MiddleSheet] says. */
class MiddleWords(
  val title: String,
  val middle: String,
  val point: String,
  val wide: String,
  val tall: String,
  val cancel: String,
  val save: String,
)

/**
 * Someone touches what matters in their photo, and sees at once what each screen shows of it.
 * [picture] is the whole one, also when a part of it was kept before.
 */
@Composable
fun MiddleSheet(
  picture: OwnPicture,
  words: MiddleWords,
  onClosed: () -> Unit,
  onSave: (OwnPicture) -> Unit,
) {
  val scope = rememberCoroutineScope()
  val bitmap = remember(picture) { BitmapFactory.decodeByteArray(picture.file, 0, picture.file.size) }
  val image = remember(bitmap) { bitmap.asImageBitmap() }
  var part by remember { mutableStateOf(PicturePart.around(0.5f, 0.5f)) }
  var busy by remember { mutableStateOf(false) }
  Sheet(words.title, words.cancel, onClosed) { dismiss ->
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(18.dp), Alignment.CenterHorizontally) {
      Text(
        words.middle,
        textAlign = TextAlign.Center,
        style = tupaText(15, color = Tupa.colors.muted),
      )
      Whole(image, words.point, part) { x, y -> part = PicturePart.around(x, y) }
      Row(horizontalArrangement = Arrangement.spacedBy(24.dp), verticalAlignment = Alignment.Bottom) {
        Window(image, part, words.wide, 187.dp, 110.dp)
        Window(image, part, words.tall, 55.dp, 110.dp)
      }
      PrimaryButton(words.save, busy = busy) {
        busy = true
        scope.launch {
          onSave(cut(bitmap, part, picture.color))
          dismiss()
        }
      }
    }
  }
}

@Composable
private fun Whole(image: ImageBitmap, label: String, part: PicturePart, onTouch: (Float, Float) -> Unit) {
  Canvas(
    Modifier.heightIn(max = 340.dp)
      .aspectRatio(image.width / image.height.toFloat())
      .clip(RoundedCornerShape(20.dp))
      .semantics { contentDescription = label }
      .pointerInput(image) {
        val touch = { at: Offset -> onTouch(at.x / size.width, at.y / size.height) }
        awaitEachGesture {
          val down = awaitFirstDown()
          down.consume()
          touch(down.position)
          drag(down.id) {
            it.consume()
            touch(it.position)
          }
        }
      }
  ) {
    drawImage(image, dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()))
    val middle = Offset(part.x * size.width, part.y * size.height)
    // A dark edge, since it lies on any photo.
    drawCircle(Color.Black.copy(alpha = 0.35f), 22.dp.toPx(), middle, style = Stroke(5.dp.toPx()))
    drawCircle(Color.White, 22.dp.toPx(), middle, style = Stroke(3.dp.toPx()))
  }
}

@Composable
private fun Window(image: ImageBitmap, part: PicturePart, name: String, wide: Dp, high: Dp) =
  Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Canvas(Modifier.size(wide, high).clip(RoundedCornerShape(12.dp))) {
      val scale = part.scale(image.width, image.height, size.width, size.height)
      drawImage(
        image,
        dstOffset =
          IntOffset(
            (size.width / 2 - part.x * image.width * scale).roundToInt(),
            (size.height / 2 - part.y * image.height * scale).roundToInt(),
          ),
        dstSize = IntSize((image.width * scale).roundToInt(), (image.height * scale).roundToInt()),
      )
    }
    Text(name, style = tupaText(14, color = Tupa.colors.muted))
  }

private suspend fun cut(picture: Bitmap, part: PicturePart, color: String): OwnPicture =
  withContext(Dispatchers.Default) {
    val left = (part.left * picture.width).toInt()
    val top = (part.top * picture.height).toInt()
    val width = (part.width * picture.width).toInt().coerceIn(1, picture.width - left)
    val height = (part.height * picture.height).toInt().coerceIn(1, picture.height - top)
    val out = Bitmap.createBitmap(picture, left, top, width, height)
    val file = ByteArrayOutputStream()
    out.compress(Bitmap.CompressFormat.JPEG, 84, file)
    OwnPicture(file.toByteArray(), width, height, color)
  }
