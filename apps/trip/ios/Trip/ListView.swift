import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// Things to do before leaving. The field stays ready, so several can be typed in a row.
struct ListView: View {
  let plan: TripPlan
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(Toasts.self) private var toasts
  @Environment(\.colorScheme) private var scheme
  @State private var text = ""
  /// What was done when the list opened. It goes to the end, and no line moves under the finger.
  @State private var done: Set<String>
  @FocusState private var typing: Bool

  init(plan: TripPlan) {
    self.plan = plan
    _done = State(initialValue: Set(plan.tasks.filter(\.done).map(\.id)))
  }

  var body: some View {
    let tasks =
      plan.tasks.filter { !done.contains($0.id) } + plan.tasks.filter { done.contains($0.id) }
    let left = plan.tasks.filter { !$0.done }.count
    VStack(alignment: .leading, spacing: 14) {
      HStack(spacing: 8) {
        Text(
          plan.tasks.isEmpty
            ? t(plan.readOnly ? "trip.nothingYet" : "list.empty") : t("list.left", ["count": left])
        )
        .contentTransition(.numericText()).accessibilityAddTraits(.isHeader)
        if !plan.tasks.isEmpty, left == 0 { Living("✨", .glint, size: 20) }
      }
      .font(tupaFont(20, .semibold, relativeTo: .title3))
      if plan.tasks.isEmpty, !plan.readOnly {
        Text(t("list.emptyBody")).font(tupaFont(16, relativeTo: .callout)).foregroundStyle(.muted)
      }
      VStack(spacing: 0) { ForEach(tasks) { row($0).transition(.opacity) } }
        // A row that is swiped aside ends where the card does.
        .padding(.horizontal, 20).clipped().padding(.horizontal, -20)
      if !plan.readOnly { entry }
    }
    .padding(20).pageCard()
    .animation(TupaTokens.Motion.morph, value: plan.tasks)
    .onChange(of: router.addingTask, initial: true) {
      guard router.addingTask else { return }
      typing = true
      router.addingTask = false
    }
  }

  private var entry: some View {
    HStack {
      TextField(t("list.placeholder"), text: $text, prompt: hint("list.placeholder"))
        .focused($typing).submitLabel(.done).onSubmit(add)
      Button(action: add) {
        IconLabel(t("common.add"), .arrowUp, size: 18).foregroundStyle(.onInk)
          .frame(width: 32, height: 32).background(.ink, in: .circle)
      }
      .disabled(blank).opacity(blank ? 0.25 : 1).scaleEffect(blank ? 0.86 : 1)
      .animation(TupaTokens.Motion.lift, value: blank)
    }
    .padding(.horizontal, 20)
    .frame(minHeight: TupaTokens.Size.field)
    .background(.field, in: .rect(cornerRadius: TupaTokens.Radius.field, style: .continuous))
  }

  private func row(_ task: TripTask) -> some View {
    HStack(spacing: 0) {
      Button {
        attempt { try store.setTask(task, done: !task.done, in: plan.trip) }
      } label: {
        HStack(spacing: 14) {
          ZStack {
            Circle().strokeBorder(.ink.opacity(0.5), lineWidth: 1.5)
            Circle().fill(.ink).opacity(task.done ? 1 : 0)
            TupaIconView(.check).frame(width: 15).foregroundStyle(.onInk)
              .opacity(task.done ? 1 : 0).scaleEffect(task.done ? 1 : 0.6)
          }
          .frame(width: 24, height: 24)
          .animation(.spring(duration: 0.34, bounce: 0.42), value: task.done)
          Text(task.title)
            .strikethrough(task.done, color: .muted.opacity(0.5)).multilineTextAlignment(.leading)
        }
        .foregroundStyle(task.done ? .muted : .ink)
        .frame(minHeight: 52)
      }
      .buttonStyle(RowButton())
      .accessibilityAddTraits(task.done ? .isSelected : [])
      .sensoryFeedback(.success, trigger: task.done) { !$0 && $1 }
      Spacer(minLength: 0)
      if !Self.swipes, !plan.readOnly {
        Button {
          remove(task)
        } label: {
          IconLabel(t("list.remove", ["title": task.title]), .close, size: 18)
            .frame(width: 44, height: 44).contentShape(.rect)
        }
        .foregroundStyle(.muted)
      }
    }
    .contentShape(.rect).allowsHitTesting(!plan.readOnly)
    .contextMenu {
      Button(role: .destructive) {
        remove(task)
      } label: {
        MenuLabel(t("common.delete"), .trash, scheme)
      }
    }
    .swipeActions {
      Button(role: .destructive) {
        remove(task)
      } label: {
        IconLabel(t("common.delete"), .trash, size: 22)
      }
    }
    .accessibilityAction(named: Text(t("common.delete"))) { remove(task) }
  }

  /// Since iOS 27 a row can be swiped away here too. Before, each one needs its button.
  private static var swipes: Bool { if #available(iOS 27, *) { true } else { false } }

  private func remove(_ task: TripTask) {
    attempt {
      let undo = try store.remove(task.id, from: plan.trip)
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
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
