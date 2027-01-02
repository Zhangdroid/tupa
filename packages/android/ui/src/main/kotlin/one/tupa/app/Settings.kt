package one.tupa.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.delay
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import one.tupa.account.AccountUser
import one.tupa.design.Card
import one.tupa.design.Icon
import one.tupa.design.PrimaryButton
import one.tupa.design.SettingRow
import one.tupa.design.Sheet
import one.tupa.design.SoftButton
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.besideIcon
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.records.SyncState

/**
 * The settings of every app, in a sheet: the person, what this app adds, their preferences, sync,
 * data and devices. [more] holds a card for each thing of this app alone. An app that reads
 * sentences sets [readsSentences], so that people know who reads them.
 */
@Composable
fun SettingsSheet(
  more: @Composable () -> Unit = {},
  readsSentences: Boolean = false,
  onClosed: () -> Unit,
) {
  val session = LocalSession.current
  val open = LocalOpen.current
  val speech = LocalSpeech.current
  val words = speech.account
  val scope = rememberCoroutineScope()
  val signIn by session.account.signIn.collectAsStateWithLifecycle()
  Sheet(speech.t("settings.title"), speech.t("common.close"), onClosed) { dismiss ->
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
      val user = signIn?.user
      if (open.isDemo || user == null) {
        Card {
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
        }
      } else PersonCard(user)
      more()
      PreferencesCard()
      if (readsSentences) ReaderCard()
      signIn?.let {
        ServerCard(it.server.display, open.store)
        AccountDetails(
          onSignOut = {
            dismiss()
            scope.launch { session.account.signOut() }
          },
          onDeleted = onClosed,
        )
      }
    }
  }
}

/** The person: face, name and address. The card opens them. */
@Composable
private fun PersonCard(user: AccountUser) {
  val words = LocalSpeech.current.account
  var isOpen by rememberSaveable { mutableStateOf(false) }
  Card(Modifier.pressable(label = words("About you")) { isOpen = true }) {
    BoxWithConstraints {
      // Keep the full name and address readable at large font scales and in split screen.
      if (maxWidth < 196.dp * LocalDensity.current.fontScale) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
          Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            AccountAvatar(size = 68.dp)
            Icon(TupaIcon.Edit, size = 22.dp, color = Tupa.colors.muted)
          }
          PersonDetails(user)
        }
      } else {
        Row(
          horizontalArrangement = Arrangement.spacedBy(16.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          AccountAvatar(size = 68.dp)
          PersonDetails(user, Modifier.weight(1f))
          Icon(TupaIcon.Edit, size = 22.dp, color = Tupa.colors.muted)
        }
      }
    }
  }
  if (isOpen) PersonSheet { isOpen = false }
}

@Composable
private fun PersonDetails(user: AccountUser, modifier: Modifier = Modifier) {
  Column(modifier, Arrangement.spacedBy(4.dp)) {
    Text(user.name, style = tupaText(23, 700))
    Text(user.email, style = tupaText(15, color = Tupa.colors.muted))
  }
}

/** Who reads the sentences that fill a form. Nothing while nobody does. */
@Composable
private fun ReaderCard() {
  val t = LocalSpeech.current.t
  val reader by LocalOpen.current.understanding.reader.collectAsStateWithLifecycle()
  val host = (reader ?: return).host
  Card {
    CardTitle(
      t("settings.reads.title"),
      if (host == null) t("settings.reads.server") else t("settings.reads.host", "host" to host),
    )
  }
}

/** Where the records are, and whether everything has arrived there. The house is lit once it has. */
@Composable
private fun ServerCard(address: String, store: RecordStore?) {
  val speech = LocalSpeech.current
  val content = store?.content?.collectAsStateWithLifecycle()?.value
  Card {
    SettingRow(
      speech.account("Your data is kept here"),
      detail = speech.account("Everything from your Tupa apps is on this server."),
      icon = TupaIcon.Server,
      lit = content?.sync == SyncState.Synced && content.pending == 0,
    )
    SelectionContainer(Modifier.besideIcon().padding(top = 8.dp)) {
      Text(address, style = tupaText(15, 500))
    }
    if (store == null || content == null) return@Card
    val feedback = rememberSyncFeedback(store, content)
    SettingRow(
      feedback.label,
      Modifier.besideIcon().padding(top = 8.dp),
      detail =
        if (content.pending > 0) {
          val count = speech.t("sync.pending", "count" to content.pending)
          val last = content.lastSync?.let {
            val whenText = java.text.DateFormat.getDateTimeInstance().format(java.util.Date(it))
            speech.t("sync.last", "when" to whenText)
          }
          listOfNotNull(count, last).joinToString("\n")
        } else null,
    ) {
      if (content.display.allowsSync || content.sync == SyncState.Syncing) feedback.Action()
    }
  }
}

private class SyncFeedback(
  val label: String,
  val action: String,
  val busy: Boolean,
  val run: () -> Unit,
) {
  @Composable
  fun Action() {
    SoftButton(action, enabled = !busy, onClick = run)
  }
}

/** The same manual action in settings and next to the records. Polling stays silent. */
@Composable
private fun rememberSyncFeedback(store: RecordStore, content: RecordStore.Content): SyncFeedback {
  val scope = rememberCoroutineScope()
  val speech = LocalSpeech.current
  val retry = content.display.offersRetry
  var busy by remember(store) { mutableStateOf(false) }
  var tried by remember(store, retry) { mutableStateOf(false) }
  val message = if (tried && retry) "stillOffline" else content.blockedBy?.id ?: content.sync.id
  val command = if (busy) "syncing" else if (retry) "retry" else "now"
  return SyncFeedback(speech.t("sync.$message"), speech.t("sync.$command"), busy || !content.display.allowsSync) {
    if (!busy) {
      busy = true
      scope.launch {
        try {
          store.sync()
          tried = retry && store.content.value.display.offersRetry
        } finally {
          busy = false
        }
      }
    }
  }
}

@Composable
fun LoadingNote(text: String, modifier: Modifier = Modifier) {
  var visible by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) {
    delay(800)
    visible = true
  }
  if (visible) {
    Text(
      text, modifier.semantics { liveRegion = LiveRegionMode.Polite },
      style = tupaText(14, color = Tupa.colors.muted),
    )
  }
}

/** Local content stays usable while the server catches up. */
@Composable
fun SyncNote(
  content: RecordStore.Content,
  modifier: Modifier = Modifier,
  align: TextAlign = TextAlign.Start,
  empty: Boolean = false,
) {
  val display = content.display
  if (empty && display.waiting) {
    LoadingNote(LocalSpeech.current.t("sync.syncing"), modifier)
    return
  }
  if (!display.showsNotice) return
  val store = LocalOpen.current.store ?: return
  val feedback = rememberSyncFeedback(store, content)
  Column(
    modifier,
    verticalArrangement = Arrangement.spacedBy(8.dp),
    horizontalAlignment = if (align == TextAlign.Center) Alignment.CenterHorizontally else Alignment.Start,
  ) {
    Text(
      feedback.label,
      Modifier.semantics { liveRegion = LiveRegionMode.Polite },
      style = tupaText(14, color = Tupa.colors.muted),
      textAlign = align,
    )
    if (display.offersRetry) feedback.Action()
  }
}
