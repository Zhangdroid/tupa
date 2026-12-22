import SampleCore
import SwiftUI
import TupaAppUI
import TupaRecords
import TupaTime
import TupaUI

struct ItemForm: View {
  let item: Item?
  @State private var input: ItemInput
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts

  init(item: Item?) {
    self.item = item
    _input = State(initialValue: item.map(ItemInput.init) ?? ItemInput())
  }

  var body: some View {
    FormSheet(
      t(item == nil ? "form.new" : "form.edit"), labels: FormLabels(t), save: save,
      delete: item.map { item in { remove(item) } }
    ) {
      Section {
        TextField(t("form.title"), text: $input.title, prompt: example("form.titleExample"))
          // VoiceOver would read the example as the name of the field.
          .accessibilityLabel(t("form.title"))
          .submitLabel(.done)
        DatePicker(
          t("form.day"),
          // Days are read and written in UTC.
          selection: Binding { input.day.date } set: { input.day = Day(utc: $0) },
          displayedComponents: .date
        )
        .environment(\.timeZone, .gmt)
      }
      Section(t("form.notes")) {
        TextField(
          t("form.notes"), text: $input.notes, prompt: example("form.notesExample"), axis: .vertical
        )
        .accessibilityLabel(t("form.notes"))
        .lineLimit(3...)
      }
    }
  }

  /// The color of the system is too faint to read.
  private func example(_ key: String) -> Text { Text(t(key)).foregroundStyle(Color.muted) }

  /// Returns what is wrong, or nil once it is saved.
  private func save() throws -> String? {
    if input.title.allSatisfy(\.isWhitespace) { return t("error.title") }
    try store.saveItem(input, before: item)
    return nil
  }

  private func remove(_ item: Item) {
    do { try store.removeItem(item) } catch { return toasts.show(t("common.saveFailed")) }
    toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? store.restoreItem(item) }
  }
}
