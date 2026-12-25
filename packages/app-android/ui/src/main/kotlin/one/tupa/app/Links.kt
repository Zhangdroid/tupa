package one.tupa.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import one.tupa.messages.linked

/** What someone wrote, where a tap on a web address opens it. */
@Composable
fun withLinks(text: String): AnnotatedString =
  remember(text) {
    val style = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
    buildAnnotatedString {
      for ((part, address) in linked(text))
        if (address == null) append(part) else withLink(LinkAnnotation.Url(address, style)) { append(part) }
    }
  }
