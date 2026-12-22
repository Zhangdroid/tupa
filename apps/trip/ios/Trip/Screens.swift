import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// The first screen, and one open trip on top of it. The first screen stays behind, so that a trip
/// goes back into the card it came out of.
struct Screens: View {
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme
  /// Typing on the page itself, not in a sheet, needs the room that the plus takes.
  @State private var typing = false

  var body: some View {
    @Bindable var router = router
    let trips = Trip.all(in: store.records)
    let plan = router.open.flatMap { TripPlan($0, in: store.records) }
    ZStack {
      HomeScreen(trips: trips)
        .opacity(plan == nil ? 1 : 0)
        .animation(.easeOut(duration: plan == nil ? 0.3 : 0.14), value: plan == nil)
        .allowsHitTesting(plan == nil).accessibilityHidden(plan != nil)
      if let plan {
        TripScreen(plan: plan)
          .transition(.page(.deeper, reduceMotion: reduceMotion))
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
            Button { router.form = .trip(nil) } label: {
              MenuLabel(t("nav.trip"), .suitcase, scheme)
            }
          }
        }
        .padding(.trailing, 16).padding(.bottom, 4)
        .transition(.opacity)
      }
    }
    .photoPage(plan?.photo)
    .modifier(Dress(trips: trips))
    .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: router.open)
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) {
      _ in typing = router.form == nil
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) {
      _ in typing = false
    }
    .sheet(isPresented: $router.showsSettings) { SettingsSheet() }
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

/// Who is signed in, at the top right of every page. It opens the settings.
struct AvatarButton: View {
  @Environment(Session.self) private var session
  @Environment(Router.self) private var router
  var body: some View {
    let letter = session.account.user?.name.trimmingCharacters(in: .whitespaces).prefix(1) ?? ""
    Button { router.showsSettings = true } label: {
      Group {
        if session.isDemo || letter.isEmpty {
          TupaIconView(.person).frame(width: 22, height: 22)
        } else {
          Text(letter.uppercased()).font(tupaFont(17, .bold))
        }
      }
      .frame(width: 44, height: 44).contentShape(.circle)
    }
    .buttonStyle(.plain)
    .glassEffect(.regular.interactive(), in: .circle)
    .dynamicTypeSize(...DynamicTypeSize.xLarge)
    .accessibilityLabel(t("settings.title"))
  }
}

struct SettingsSheet: View {
  @Environment(\.dismiss) private var dismiss
  var body: some View {
    NavigationStack {
      SettingsScreen()
        .toolbar {
          ToolbarItem(placement: .cancellationAction) {
            Button { dismiss() } label: { IconLabel(t("common.close"), .close, size: 26) }
          }
        }
    }
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .presentationBackground(.page)
    .presentationCornerRadius(TupaTokens.Radius.sheet)
  }
}

/// Quiet while all is well. Says so when changes are waiting or the records are samples.
struct SyncNote: View {
  @Environment(RecordStore.self) private var store
  @Environment(\.standsOnPhoto) private var onPhoto
  @Environment(\.colorScheme) private var scheme
  var body: some View {
    if store.state != .synced, store.state != .syncing {
      Text(t("sync.\(store.state.rawValue)"))
        .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        .padding(.horizontal, 6).frame(maxWidth: .infinity, alignment: .leading)
        .environment(\.colorScheme, onPhoto ? .dark : scheme)
    }
  }
}
