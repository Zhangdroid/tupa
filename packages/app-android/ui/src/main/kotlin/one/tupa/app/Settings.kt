package one.tupa.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import one.tupa.account.Preferences
import one.tupa.design.Card
import one.tupa.design.HoldButton
import one.tupa.design.PrimaryButton
import one.tupa.design.Segments
import one.tupa.design.Sheet
import one.tupa.design.Tupa
import one.tupa.design.tupaText
import one.tupa.records.SyncState

/** Who is signed in and how their apps look. The same in every app. */
@Composable
fun SettingsSheet(onClosed: () -> Unit) {
  val session = LocalSession.current
  val open = LocalOpen.current
  val speech = LocalSpeech.current
  val words = speech.account
  val scope = rememberCoroutineScope()
  val signIn by session.account.signIn.collectAsStateWithLifecycle()
  Sheet(speech.t("settings.title"), speech.t("common.close"), onClosed) { dismiss ->
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
      Card {
        val user = signIn?.user
        if (open.isDemo || user == null) {
          Text(speech.t("session.demo"), style = tupaText(20, 600))
          Text(
            speech.t("session.demoBody"),
            Modifier.padding(top = 4.dp, bottom = 16.dp),
            style = tupaText(16, color = Tupa.colors.muted),
          )
          PrimaryButton(speech.t("session.leaveDemo")) {
            dismiss()
            session.leaveSamples()
          }
        } else {
          Row(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically,
          ) {
            AccountAvatar(size = 64.dp)
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
              Text(user.name, style = tupaText(22, 700))
              Text(user.email, style = tupaText(15, color = Tupa.colors.muted))
              open.store?.let {
                val content by it.content.collectAsStateWithLifecycle()
                ServerNote(content.sync.isWell, Modifier.padding(top = 4.dp))
              }
            }
          }
        }
      }
      Card {
        Text(words("Colors"), Modifier.padding(bottom = 12.dp), style = tupaText(17, 600))
        Segments(
          listOf(null to words("Auto"), "light" to words("Light"), "dark" to words("Dark")),
          speech.choices[Preferences.Key.Colors],
        ) {
          session.preferences[Preferences.Key.Colors] = it
        }
      }
      if (signIn != null) {
        HoldButton(words("Hold to sign out")) {
          dismiss()
          scope.launch { session.account.signOut() }
        }
      }
    }
  }
}

val SyncState.isWell
  get() = this == SyncState.Synced || this == SyncState.Syncing

/** Quiet while all is well. Says so when changes are waiting or the records are samples. */
@Composable
fun SyncNote(state: SyncState, modifier: Modifier = Modifier) {
  if (state.isWell) return
  val text = LocalSpeech.current.t("sync." + state.id)
  Text(text, modifier, style = tupaText(14, color = Tupa.colors.muted))
}
