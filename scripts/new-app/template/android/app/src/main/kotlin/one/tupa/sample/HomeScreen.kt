package one.tupa.sample.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.LocalDate
import java.time.ZoneId
import one.tupa.app.AccountButton
import one.tupa.app.Brand
import one.tupa.app.LocalNotices
import one.tupa.app.LocalSpeech
import one.tupa.app.Sentence
import one.tupa.app.SettingsSheet
import one.tupa.app.SyncNote
import one.tupa.app.SystemBars
import one.tupa.app.everyMinute
import one.tupa.design.Card
import one.tupa.design.DockRoom
import one.tupa.design.NoticeBar
import one.tupa.design.Plus
import one.tupa.design.SceneCover
import one.tupa.design.Tupa
import one.tupa.design.TupaTokens
import one.tupa.design.arrives
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.sample.Item
import one.tupa.time.day

/** What the form is open for. A new item has no id yet. */
private const val NEW = ""

@Composable
fun HomeScreen(store: RecordStore) {
  val speech = LocalSpeech.current
  val content by store.content.collectAsStateWithLifecycle()
  val items = remember(content.records) { Item.all(content.records) }
  val now by everyMinute()
  val today = now.day(ZoneId.systemDefault())
  // Only names are kept while the system stops the app.
  var form by rememberSaveable { mutableStateOf<String?>(null) }
  var settings by rememberSaveable { mutableStateOf(false) }
  SystemBars(light = Tupa.colors.isDark)
  Box(Modifier.fillMaxSize().background(Tupa.colors.page), Alignment.TopCenter) {
    Column(
      Modifier.widthIn(max = 640.dp)
        .fillMaxSize()
        .verticalScroll(rememberScrollState(), overscrollEffect = null)
        .statusBarsPadding()
        .navigationBarsPadding()
        .padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = DockRoom),
      Arrangement.spacedBy(28.dp),
    ) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Brand(Modifier.weight(1f), speech.days.long(today), speech.t("home.title"))
        AccountButton { settings = true }
      }
      if (items.isNotEmpty()) Items(items, today) { form = it.id }
      else if (content.display.allowsEmpty) Empty()
      SyncNote(content, empty = items.isEmpty())
    }
    Plus(speech.t("nav.item")) { form = NEW }
    NoticeBar(LocalNotices.current)
  }
  form?.let { id ->
    val item = items.find { it.id == id }
    // Another device may have removed it.
    if (item != null || id == NEW) ItemForm(item, store) { form = null }
  }
  if (settings) SettingsSheet { settings = false }
}

@Composable
private fun Items(items: List<Item>, today: LocalDate, onOpen: (Item) -> Unit) {
  val speech = LocalSpeech.current
  // Every app greets with something true. Replace this line with yours.
  val count = items.count { it.day == today }
  Sentence(
    remember(speech, count) { speech.t.pieces("home.count", mapOf("count" to count)) },
    tupaText(20, color = Tupa.colors.muted),
  )
  for ((index, group) in Item.byDay(items).withIndex()) {
    val (day, inDay) = group
    Column(Modifier.arrives(index + 1), Arrangement.spacedBy(12.dp)) {
      if (day != null) {
        Text(
          speech.days.relative(day, today) ?: speech.days.long(day),
          Modifier.semantics { heading() },
          style = tupaText(20, 600),
        )
      }
      for (item in inDay) {
        Card(Modifier.pressable(depth = 0.985f) { onOpen(item) }) {
          Text(item.title, style = tupaText(17, 600))
          if (item.notes.isNotEmpty()) {
            Text(
              item.notes,
              Modifier.padding(top = 4.dp),
              style = tupaText(16, color = Tupa.colors.muted),
            )
          }
        }
      }
    }
  }
}

@Composable
private fun Empty() {
  val t = LocalSpeech.current.t
  val screen = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() }
  // It gives way on a small phone, so that the words stay in full view.
  SceneCover(
    "arch",
    Modifier.fillMaxWidth()
      .height(screen * 0.46f)
      .clip(RoundedCornerShape(TupaTokens.Radius.Card))
      .arrives(1),
  )
  Column(Modifier.arrives(2), Arrangement.spacedBy(8.dp)) {
    Text(
      t("home.empty"),
      Modifier.semantics { heading() },
      style = tupaText(34, 700, tight = true),
    )
    Text(t("home.emptyBody"), style = tupaText(17, color = Tupa.colors.muted))
  }
}
