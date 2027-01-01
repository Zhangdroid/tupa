package one.tupa.design

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** What was shown once is there at once when its page opens. */
private val covers = java.util.concurrent.ConcurrentHashMap<String, ImageBitmap>()

/** A still picture of a scene, such as `arch`, where a photo would stand. */
@Composable
fun SceneCover(
  scene: String,
  modifier: Modifier = Modifier,
  tall: Boolean = true,
  alignment: Alignment = Alignment.Center,
) {
  val file = "tupa/$scene-${if (tall) "tall" else "wide"}.webp"
  val assets = LocalContext.current.assets
  val picture by
    produceState(covers[file], file) {
      value =
        covers[file]
          ?: withContext(Dispatchers.IO) {
            assets.open(file).use(BitmapFactory::decodeStream).asImageBitmap()
          }
            .also { covers[file] = it }
    }
  Box(modifier.clipToBounds().background(Tupa.colors.stone)) {
    picture?.let {
      Image(it, null, Modifier.fillMaxSize(), alignment, ContentScale.Crop)
    }
  }
}

/** Main words, between asterisks, stand out. `packages/shared/design/language.md` says how to choose them. */
@Composable
fun Headline(words: String, modifier: Modifier = Modifier, size: Int = 42) {
  val ink = Tupa.colors.ink
  val parts = words.split("*")
  val text: AnnotatedString = buildAnnotatedString {
    parts.forEachIndexed { index, part ->
      // A name alone stands out as a whole.
      val strong = parts.size == 1 || index % 2 == 1
      withStyle(
        SpanStyle(
          if (strong) ink else ink.copy(alpha = 0.6f),
          fontWeight = if (strong) FontWeight.ExtraBold else FontWeight.Normal,
        )
      ) {
        append(part)
      }
    }
  }
  Text(text, modifier.semantics { heading() }, style = tupaText(size, tight = true))
}
