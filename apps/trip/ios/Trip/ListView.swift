import SwiftUI
import TripCore
import TupaRecords
import TupaTokens
import TupaUI

/// Things to do before leaving. The field stays ready, so several can be typed in a row.
struct ListView: View {
  let plan: TripPlan
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(Toasts.self) private var toasts
  @State private var text = ""
  @FocusState private var typing: Bool

  var body: some View {
    let left = plan.tasks.filter { !$0.done }.count
    VStack(alignment: .leading, spacing: 14) {
      Text(plan.tasks.isEmpty ? t("list.empty") : t("list.left", ["count": left]))
        .font(tupaFont(21, .semibold, relativeTo: .title3)).accessibilityAddTraits(.isHeader)
      if plan.tasks.isEmpty {
        Text(t("list.emptyBody")).font(tupaFont(16, relativeTo: .callout)).foregroundStyle(.muted)
      }
      VStack(spacing: 0) { ForEach(plan.tasks) { row($0) } }
      HStack {
        TextField(t("list.placeholder"), text: $text)
          .focused($typing).submitLabel(.done).onSubmit(add)
        Button(t("common.add"), systemImage: "arrow.up.circle.fill", action: add)
          .labelStyle(.iconOnly).font(.system(size: 28))
          .disabled(blank).opacity(blank ? 0.25 : 1)
      }
      .padding(.horizontal, 20)
      .frame(minHeight: TupaTokens.Size.field)
      .background(.recess, in: .rect(cornerRadius: TupaTokens.Radius.field, style: .continuous))
    }
    .animation(TupaTokens.Motion.morph, value: plan.tasks)
    .onChange(of: router.addingTask, initial: true) {
      guard router.addingTask else { return }
      typing = true
      router.addingTask = false
    }
  }

  private func row(_ task: TripTask) -> some View {
    HStack(spacing: 0) {
      Button {
        attempt { try store.setTask(task, done: !task.done, in: plan.trip) }
      } label: {
        HStack(spacing: 14) {
          Image(systemName: task.done ? "checkmark.circle.fill" : "circle")
            .font(.system(size: 24, weight: .light))
            .contentTransition(.symbolEffect(.replace))
          Text(task.title).strikethrough(task.done).multilineTextAlignment(.leading)
        }
        .foregroundStyle(task.done ? .muted : .ink)
        .frame(minHeight: 52)
      }
      .buttonStyle(RowButton())
      .accessibilityAddTraits(task.done ? .isSelected : [])
      .sensoryFeedback(.success, trigger: task.done) { !$0 && $1 }
      Button(t("list.remove", ["title": task.title]), systemImage: "xmark") {
        attempt {
          let undo = try store.remove(task.id, from: plan.trip)
          toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
        }
      }
      .labelStyle(.iconOnly).font(.system(size: 14)).foregroundStyle(.muted)
      .frame(width: 44, height: 44)
    }
  }

  private var blank: Bool { text.trimmingCharacters(in: .whitespaces).isEmpty }

  private func add() {
    let title = text.trimmingCharacters(in: .whitespaces)
    if title.isEmpty { return }
    attempt {
      try store.addTask(title, to: plan.trip)
      text = ""
      typing = true
    }
  }
  private func attempt(_ action: () throws -> Void) {
    do { try action() } catch { toasts.show(t("common.saveFailed")) }
  }
}
