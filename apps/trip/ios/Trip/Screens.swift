import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// The first screen, and one open trip on top of it. A trip opens out of its card. It goes back into
/// it with the button, or with a finger that pulls it away.
struct Screens: View {
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme
  @Namespace private var space
  /// Typing on the page itself, not in a sheet, needs the room that the plus takes.
  @State private var typing = false

  var body: some View {
    @Bindable var router = router
    let trips = Trip.all(in: store.records)
    let plan = router.open.flatMap { TripPlan($0, in: store.records) }
    let path = Binding<[String]>(
      get: { router.open.map { [$0] } ?? [] }, set: { router.open = $0.last })
    NavigationStack(path: path) {
      HomeScreen(trips: trips, space: space)
        .toolbar(.hidden, for: .navigationBar)
        .containerBackground(.clear, for: .navigation)
        .navigationDestination(for: String.self) { id in
          Group {
            if let plan = TripPlan(id, in: store.records) {
              TripScreen(plan: plan)
            } else {
              Color.page.ignoresSafeArea()
            }
          }
          .modifier(Zoom(id: id, space: space, on: !reduceMotion))
        }
    }
    .overlay(alignment: .bottomTrailing) {
      if !typing {
        PlusMenu(t("nav.add")) {
          if let plan {
            additions(to: plan, inside: true)
          } else {
            // On the first screen, adding goes to the trip that is under way.
            if let now = trips.first, case .now = now.phase,
              let plan = TripPlan(now.id, in: store.records)
            {
              Section(t("nav.addTo", ["title": now.title])) { additions(to: plan, inside: false) }
            }
            Button {
              router.form = .trip(nil)
            } label: {
              MenuLabel(t("nav.trip"), .suitcase, scheme)
            }
          }
        }
        .environment(\.colorScheme, plan == nil ? scheme : .dark)
        .environment(\.standsOnPhoto, plan != nil)
        .padding(.trailing, 16).padding(.bottom, 4)
        .transition(reduceMotion ? .opacity : .scale(scale: 0.8).combined(with: .opacity))
      }
    }
    .modifier(Dress(trips: trips))
    .animation(reduceMotion ? nil : TupaTokens.Motion.lift, value: typing)
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification))
    {
      _ in typing = router.form == nil
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification))
    {
      _ in typing = false
    }
    .sheet(isPresented: $router.showsSettings) { SettingsSheet() }
    .sheet(item: $router.form) { form in
      Group {
        switch form {
        case .trip(let plan): TripForm(plan: plan)
        case .stop(let plan, let day, let stop, let idea):
          StopForm(plan: plan, day: day, stop: stop, idea: idea)
        case .expense(let plan, let expense, let about):
          ExpenseForm(plan: plan, expense: expense, about: about)
        case .view(let plan, let stop): StopSheet(plan: plan, stop: stop)
        // It changes the trip while it is open.
        case .people(let plan): PeopleSheet(plan: TripPlan(plan.id, in: store.records) ?? plan)
        }
      }
      // A trip is dark, because it lies on a photo. Its sheets belong to it.
      .preferredColorScheme(router.open == nil ? nil : .dark)
    }
  }

  @ViewBuilder private func additions(to plan: TripPlan, inside: Bool) -> some View {
    Button {
      let day = plan.days.contains { $0.day == router.day } && inside ? router.day : nil
      router.form = .stop(plan, day: day ?? plan.openingDay())
    } label: {
      MenuLabel(t("nav.stop"), .calendar, scheme)
    }
    Button {
      router.form = .expense(plan)
    } label: {
      MenuLabel(t("nav.expense"), .receipt, scheme)
    }
    if inside {
      Button {
        router.form = .stop(plan)
      } label: {
        MenuLabel(t("nav.idea"), .idea, scheme)
      }
      Button {
        router.tripPage = .list
        router.addingTask = true
      } label: {
        MenuLabel(t("nav.task"), .list, scheme)
      }
    }
  }
}

private struct Zoom: ViewModifier {
  let id: String
  let space: Namespace.ID
  let on: Bool
  func body(content: Content) -> some View {
    if on {
      content.navigationTransition(.zoom(sourceID: id, in: space))
    } else {
      content
    }
  }
}

struct SettingsSheet: View {
  @Environment(Session.self) private var session
  @Environment(\.dismiss) private var dismiss
  var body: some View {
    NavigationStack {
      SettingsScreen(messages: t, leaveSamples: session.isDemo ? { session.close() } : nil) {
        EarlierSection()
      }
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button {
            dismiss()
          } label: {
            IconLabel(t("common.close"), .close, size: 26)
          }
        }
      }
    }
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .glassSheet()
  }
}
