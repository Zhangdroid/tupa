import SwiftUI
import TripCore
import TupaRecords
import TupaTokens
import TupaUI

/// The first screen, settings, and one open trip on top of them.
struct Screens: View {
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme
  /// Typing on the page itself, not in a sheet, needs the room that the dock takes.
  @State private var typing = false

  var body: some View {
    @Bindable var router = router
    let trips = Trip.all(in: store.records)
    let plan = router.open.flatMap { TripPlan($0, in: store.records) }
    ZStack {
      if let plan {
        TripScreen(plan: plan)
          .transition(.page(.deeper, reduceMotion: reduceMotion))
      } else if router.page == .settings {
        SettingsScreen().transition(.page(router.step, reduceMotion: reduceMotion))
      } else {
        HomeScreen(trips: trips).transition(.page(router.step, reduceMotion: reduceMotion))
      }
    }
    .safeAreaInset(edge: .bottom) {
      if typing {
        // Keeps the whole field above the keyboard, not only its text.
        Color.clear.frame(height: 28)
      } else if let plan {
        Dock(
          TripPage.allCases.map { ($0, t("trip.\($0.rawValue)")) }, selection: $router.tripPage,
          addLabel: t("nav.add")
        ) { additions(to: plan, inside: true) }
      } else {
        Dock(
          [(HomePage.trips, t("home.title")), (.settings, t("settings.title"))],
          selection: $router.page, addLabel: t("nav.add")
        ) {
          // On the first screen, adding goes to the trip that is under way.
          if let now = trips.first, case .now = now.phase,
            let plan = TripPlan(now.id, in: store.records)
          {
            Section(t("nav.addTo", ["title": now.title])) { additions(to: plan, inside: false) }
          }
          Button { router.form = .trip(nil) } label: { MenuLabel(t("nav.trip"), .suitcase, scheme) }
        }
      }
    }
    .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: router.open)
    .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: router.page)
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) {
      _ in typing = router.form == nil
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) {
      _ in typing = false
    }
    .sheet(item: $router.form) { form in
      switch form {
      case .trip(let plan): TripForm(plan: plan)
      case .stop(let plan, let day, let stop, let idea):
        StopForm(plan: plan, day: day, stop: stop, idea: idea)
      case .expense(let plan, let expense, let about):
        ExpenseForm(plan: plan, expense: expense, about: about)
      case .view(let plan, let stop): StopSheet(plan: plan, stop: stop)
      }
    }
  }

  @ViewBuilder private func additions(to plan: TripPlan, inside: Bool) -> some View {
    Button {
      let day = plan.days.contains { $0.day == router.day } && inside ? router.day : nil
      router.form = .stop(plan, day: day ?? plan.openingDay())
    } label: {
      MenuLabel(t("nav.stop"), .calendar, scheme)
    }
    Button { router.form = .expense(plan) } label: {
      MenuLabel(t("nav.expense"), .receipt, scheme)
    }
    if inside {
      Button { router.form = .stop(plan) } label: { MenuLabel(t("nav.idea"), .idea, scheme) }
      Button {
        router.tripPage = .list
        router.addingTask = true
      } label: {
        MenuLabel(t("nav.task"), .list, scheme)
      }
    }
  }
}

/// Destination, dates and company in one line.
struct Facts: View {
  let trip: Trip
  var body: some View {
    let facts = formats.facts(trip)
    if !facts.isEmpty {
      Text(facts.joined(separator: "  ·  "))
        .font(tupaFont(16, relativeTo: .callout)).foregroundStyle(.muted)
    }
  }
}

/// Quiet while all is well. Says so when changes are waiting or the records are samples.
struct SyncNote: View {
  @Environment(RecordStore.self) private var store
  var body: some View {
    if store.state != .synced, store.state != .syncing {
      Text(t("sync.\(store.state.rawValue)"))
        .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
    }
  }
}
