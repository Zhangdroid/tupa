import SwiftUI
import TripCore
import TupaRecords
import TupaTokens
import TupaUI

/// One form for plans and ideas. An idea is a plan whose day is still open.
struct StopForm: View {
  let plan: TripPlan
  let suggested: Day?
  let stop: Stop?
  let idea: Idea?
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @State private var title: String
  @State private var kind: StopKind
  @State private var day: Day?
  @State private var time: Date?
  @State private var endTime: Date?
  @State private var nights: Int
  @State private var place: String
  @State private var notes: String
  @FocusState private var typing: Bool

  init(plan: TripPlan, day: Day?, stop: Stop?, idea: Idea?) {
    self.plan = plan
    self.stop = stop
    self.idea = idea
    suggested = day
    _title = State(initialValue: stop?.title ?? idea?.name ?? "")
    _kind = State(initialValue: stop?.kind ?? idea?.kind ?? .activity)
    _day = State(initialValue: stop?.day ?? day)
    _time = State(
      initialValue: stop.flatMap { $0.anytime ? nil : Self.date($0.start.clock(in: $0.timeZone)) })
    _endTime = State(
      initialValue: stop.flatMap { stop in
        stop.end.flatMap { Self.date($0.clock(in: stop.endTimeZone)) }
      })
    _nights = State(
      initialValue: max(1, stop.flatMap { stop in stop.endDay.map { stop.day.days(until: $0) } } ?? 1))
    _place = State(initialValue: stop?.place ?? "")
    _notes = State(initialValue: stop?.notes ?? idea?.notes ?? "")
  }

  /// A clock as a date in UTC, for the time picker.
  private static func date(_ clock: String) -> Date? {
    Date(day: "2000-01-01", clock: clock, in: .gmt)
  }

  private var heading: String {
    let exists = stop != nil || idea != nil
    if exists { return t(stop != nil || suggested != nil ? "form.editStop" : "form.editIdea") }
    return t(suggested != nil ? "form.newStop" : "form.newIdea")
  }

  var body: some View {
    FormSheet(
      heading, labels: formLabels, save: save,
      delete: (stop?.id ?? idea?.id).map { id in { remove(id) } }
    ) {
      Section {
        TextField(t("form.what"), text: $title, prompt: hint("form.whatExample"))
          .focused($typing).submitLabel(.done)
      } header: {
        Text(t("form.what"))
      }
      Section { kinds }.listRowInsets(.init()).listRowBackground(Color.clear)
      if !plan.days.isEmpty {
        Section {
          Picker(t("form.when"), selection: $day) {
            Text(t("form.someday")).tag(Day?.none)
            ForEach(plan.days) { Text(label($0.day)).tag(Day?.some($0.day)) }
          }
          if let day, kind == .stay {
            Picker(t("form.leave"), selection: $nights) {
              ForEach(nightChoices(day), id: \.self) { Text(label(day.adding($0))).tag($0) }
            }
          }
          if day != nil {
            OptionalDateRow(
              t("form.time"), date: $time, components: .hourAndMinute, empty: t("trip.anytime"),
              clear: t("trip.anytime"), suggestion: Self.date(kind == .stay ? "15:00" : "10:00")!)
            if time != nil {
              OptionalDateRow(
                t("form.endTime"), date: $endTime, components: .hourAndMinute,
                empty: t("common.optional"), clear: t("common.optional"),
                suggestion: kind == .stay ? Self.date("11:00")! : time!.addingTimeInterval(3600))
            }
          }
        }
      }
      Section {
        TextField(t("form.place"), text: $place, prompt: hint("form.place"))
        TextField(t("form.notes"), text: $notes, prompt: hint("form.notes"), axis: .vertical).lineLimit(2...8)
      }
    }
    .onAppear { if stop == nil, idea == nil { typing = true } }
    .animation(TupaTokens.Motion.morph, value: day == nil)
    .animation(TupaTokens.Motion.morph, value: kind)
  }

  private var kinds: some View {
    LazyVGrid(columns: Array(repeating: GridItem(spacing: 8), count: 3), spacing: 8) {
      ForEach(StopKind.allCases, id: \.self) { one in
        let on = kind == one
        Button {
          kind = one
        } label: {
          HStack(spacing: 6) {
            TupaIconView(one.icon).frame(width: 20)
            Text(t("kind.\(one.rawValue)"))
          }
            .font(tupaFont(15, .semibold, relativeTo: .subheadline))
            .lineLimit(1).minimumScaleFactor(0.7)
            .padding(.horizontal, 8)
            .frame(maxWidth: .infinity, minHeight: TupaTokens.Size.touch)
            .foregroundStyle(on ? .onInk : .ink)
            .background(on ? .ink : .field, in: .capsule)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
    .sensoryFeedback(.selection, trigger: kind)
  }

  private func label(_ day: Day) -> String { formats.day(day) + "   " + formats.weekday(day) }
  private func nightChoices(_ day: Day) -> [Int] {
    let left = plan.days.last.map { day.days(until: $0.day) } ?? 0
    return Array(Set([nights] + (left > 0 ? Array(1...left) : []))).sorted()
  }

  private func save() throws -> String? {
    if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return t("error.what") }
    // A plan that lasts longer than a day keeps its length. A shorter one ends on the next time the
    // clock shows its end, which `saveStop` works out.
    let long = stop.flatMap { stop in stop.endDay.map { stop.day.days(until: $0) > 1 } } ?? false
    let stay = kind == .stay
    try store.saveStop(
      StopInput(
        title: title, kind: kind, day: day,
        time: time?.clock(in: .gmt) ?? (stay && day != nil ? "15:00" : nil),
        endTime: endTime?.clock(in: .gmt) ?? (stay && day != nil ? "11:00" : nil),
        endDay: stay || long ? day?.adding(nights) : nil, place: place, notes: notes),
      in: plan.trip, stop: stop, idea: idea)
    return nil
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
