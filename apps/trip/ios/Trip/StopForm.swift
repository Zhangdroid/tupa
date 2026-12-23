import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI
import TupaWorld

/// Changes a plan or an idea. New ones come from `AddSheet`.
struct StopForm: View {
  let plan: TripPlan
  let suggested: Day?
  let stop: Stop?
  let idea: Idea?
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(Router.self) private var router
  @State private var title: String
  @State private var form: Layers<StopValues>

  init(plan: TripPlan, day: Day?, stop: Stop?, idea: Idea?) {
    (self.plan, suggested, self.stop, self.idea) = (plan, day, stop, idea)
    _title = State(initialValue: stop?.title ?? idea?.name ?? "")
    _form = State(initialValue: Layers(StopValues(plan, day: day, stop: stop, idea: idea)))
  }

  var body: some View {
    FormSheet(
      t(stop != nil || suggested != nil ? "form.editStop" : "form.editIdea"), labels: formLabels,
      ready: !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, save: save,
      delete: (stop?.id ?? idea?.id).map { id in { remove(id) } }
    ) {
      Section {
        TextField(t("form.what"), text: $title, prompt: hint("example.\(form[\.kind].rawValue)"))
          .accessibilityLabel(t("form.what"))
          .submitLabel(.done)
      } header: {
        Text(t("form.what"))
      }
      Section {
        KindGrid(
          kinds: StopKind.allCases.map(AddKind.stop), columns: 3,
          chosen: .stop(form[\.kind])
        ) { if case .stop(let kind) = $0 { form[\.kind] = kind } }
      }
      .listRowInsets(.init()).listRowBackground(Color.clear)
      StopFields(plan: plan, known: stop, form: $form, title: $title)
    }
  }

  private func save() throws -> String? {
    if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return t("error.what") }
    switch form.values.input(title: title, in: plan, before: stop) {
    case .failure(let problem): return problem.text
    case .success(let input):
      if let stop, input.day == nil {
        let undo = try store.shelve(stop, as: input, in: plan.trip)
        toasts.show(t("stop.isIdea"), undoLabel: t("common.undo")) { try? undo() }
        return nil
      }
      if let idea, let day = input.day {
        let undo = try store.schedule(idea, as: input, in: plan.trip)
        toasts.show(
          t("ideas.scheduled", ["title": input.title, "day": formats.day(day)]),
          undoLabel: t("common.undo")
        ) { try? undo() }
        return nil
      }
      router.show(try store.saveStop(input, in: plan.trip, stop: stop, idea: idea), of: plan)
      return nil
    }
  }

  private func remove(_ id: String) {
    do {
      let undo = try store.remove(id, from: plan.trip)
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}
