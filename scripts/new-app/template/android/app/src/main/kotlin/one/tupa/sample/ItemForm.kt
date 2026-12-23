package one.tupa.sample.app

import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import one.tupa.app.DayRow
import one.tupa.app.LocalNotices
import one.tupa.app.LocalSpeech
import one.tupa.design.FormGroup
import one.tupa.design.FormLabels
import one.tupa.design.FormSheet
import one.tupa.design.TextRow
import one.tupa.records.RecordStore
import one.tupa.sample.Item
import one.tupa.sample.ItemInput
import one.tupa.sample.removeItem
import one.tupa.sample.restoreItem
import one.tupa.sample.saveItem

@Composable
fun ItemForm(item: Item?, store: RecordStore, onClosed: () -> Unit) {
  val t = LocalSpeech.current.t
  val notices = LocalNotices.current
  var input by remember { mutableStateOf(item?.let(::ItemInput) ?: ItemInput()) }

  fun save(): String? {
    if (input.title.isBlank()) return t("error.title")
    store.saveItem(input, item)
    return null
  }

  FormSheet(
    t(if (item == null) "form.new" else "form.edit"),
    FormLabels(
      cancel = t("common.cancel"),
      save = t("common.save"),
      delete = t("common.delete"),
      failed = t("common.saveFailed"),
    ),
    onClosed,
    save = ::save,
    ready = input.title.isNotBlank(),
    delete =
      item?.let {
        {
          store.removeItem(it)
          notices.show(t("common.deleted"), t("common.undo")) { store.restoreItem(it) }
        }
      },
  ) {
    FormGroup {
      TextRow(
        t("form.title"),
        input.title,
        { input = input.copy(title = it) },
        example = t("form.titleExample"),
        options =
          KeyboardOptions(
            capitalization = KeyboardCapitalization.Sentences,
            imeAction = ImeAction.Done,
          ),
      )
      DayRow(t("form.day"), input.day) { input = input.copy(day = it) }
    }
    FormGroup(title = t("form.notes")) {
      TextRow(
        t("form.notes"),
        input.notes,
        { input = input.copy(notes = it) },
        example = t("form.notesExample"),
        lines = 3,
        options = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
      )
    }
  }
}
