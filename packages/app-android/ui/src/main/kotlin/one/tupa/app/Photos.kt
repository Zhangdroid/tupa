package one.tupa.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.material3.Text
import androidx.compose.ui.text.style.TextAlign
import androidx.core.graphics.toColorInt
import coil3.compose.AsyncImage
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.request.ImageRequest
import coil3.request.crossfade
import one.tupa.design.Tupa
import one.tupa.design.tupaText
import one.tupa.world.WorldPhoto

/** One size for every place, so that a card and the page it opens share the same picture. */
private const val WIDTH = 1200

/**
 * A photo that fills its place. Its color stands in while it loads. [fallback] shows when there is
 * no photo, or no connection to load it.
 */
@Composable
fun PhotoPicture(photo: WorldPhoto?, modifier: Modifier = Modifier, fallback: @Composable () -> Unit) {
  var failed by remember(photo?.id) { mutableStateOf(false) }
  if (photo == null || failed) return Box(modifier) { fallback() }
  val color = runCatching { Color(photo.color.toColorInt()) }.getOrDefault(Tupa.colors.stone)
  AsyncImage(
    ImageRequest.Builder(LocalContext.current).data(photo.address(WIDTH)).crossfade(true).build(),
    contentDescription = null,
    modifier = modifier.background(color).fillMaxSize(),
    alignment = Alignment.Center,
    contentScale = ContentScale.Crop,
    onError = { failed = true },
  )
}

/** Wikimedia, where most pictures of places are, sends nothing to a program that does not say who it is. */
private val whoAsks = NetworkHeaders.Builder().set("User-Agent", "Tupa (https://tupa.one)").build()

/** A picture at an address. Its place stays empty until it is here. */
@Composable
fun WebPicture(address: String, modifier: Modifier = Modifier) {
  AsyncImage(
    ImageRequest.Builder(LocalContext.current)
      .data(address)
      .httpHeaders(whoAsks)
      .crossfade(true)
      .build(),
    contentDescription = null,
    modifier = modifier.background(Tupa.colors.field),
    contentScale = ContentScale.Crop,
  )
}

/** Whom to thank for a photo, at the very end of its page. */
@Composable
fun PhotoCredit(photo: WorldPhoto, modifier: Modifier = Modifier) {
  val t = LocalSpeech.current.t
  val links = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
  val text = buildAnnotatedString {
    for (piece in
      t.pieces("photo.credit", mapOf("author" to photo.author, "source" to photo.source))) {
      val address =
        when (piece.tag) {
          "person" -> photo.authorUrl
          "site" -> photo.sourceUrl
          else -> null
        }
      if (address == null) append(piece.text)
      else withLink(LinkAnnotation.Url(address, links)) { append(piece.text) }
    }
  }
  Text(text, modifier, style = tupaText(13, color = Tupa.colors.muted), textAlign = TextAlign.Center)
}
