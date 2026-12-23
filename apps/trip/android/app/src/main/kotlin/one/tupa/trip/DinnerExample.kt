package one.tupa.trip.app

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import one.tupa.app.Faces
import one.tupa.app.LocalSpeech
import one.tupa.app.PersonLook
import one.tupa.design.Icon
import one.tupa.design.Segments
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.tupaText

/** One dinner on the first pages, as a plan and as a cost, to try before there is any trip. */
@Composable
fun DinnerExample() {
  val t = LocalSpeech.current.t
  var showsCost by rememberSaveable { mutableStateOf(false) }
  Column(
    Modifier.background(Tupa.colors.floating, RoundedCornerShape(TupaTokens.Radius.Card)).padding(14.dp),
    Arrangement.spacedBy(14.dp),
  ) {
    Segments(listOf(false to t("intro.example.plan"), true to t("intro.example.money")), showsCost) {
      showsCost = it
    }
    Row(
      Modifier.padding(horizontal = 4.dp),
      Arrangement.spacedBy(12.dp),
      Alignment.CenterVertically,
    ) {
      Icon(TupaIcon.Bowl, Modifier.size(30.dp))
      Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
        Text(t("intro.example.title"), style = tupaText(17, 600))
        Crossfade(showsCost, label = "says") {
          Text(
            t(if (it) "intro.example.split" else "intro.example.when"),
            style = tupaText(15, color = Tupa.colors.muted),
          )
        }
      }
      Crossfade(showsCost, label = "shows") {
        Box(contentAlignment = Alignment.CenterEnd) {
          if (it) {
            Text(
              t("intro.example.each"),
              Modifier.widthIn(max = 92.dp),
              style = tupaText(16, 700),
              textAlign = TextAlign.End,
            )
          } else Faces(listOf("Sam", "Mia", "Jo").map { PersonLook(it, null, null, "") }, "Sam, Mia, Jo")
        }
      }
    }
  }
}
