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
    let trips = store.trips
    let plan = router.open.flatMap { store.plan($0) }
    let path = Binding<[String]>(
      get: { router.open.map { [$0] } ?? [] }, set: { router.open = $0.last })
    NavigationStack(path: path) {
      HomeScreen(trips: trips, space: space)
        .toolbar(.hidden, for: .navigationBar)
        .containerBackground(.clear, for: .navigation)
        .navigationDestination(for: String.self) { id in
          Group {
            if let plan = store.plan(id) {
              TripScreen(plan: plan)
            } else {
              Color.page.ignoresSafeArea()
            }
          }
          .modifier(Zoom(id: id, space: space, on: !reduceMotion))
        }
    }
    .overlay(alignment: .bottomTrailing) {
      if !typing, plan?.readOnly != true {
        PlusMenu(t("nav.add")) {
          if let plan {
            additions(to: plan, inside: true)
          } else {
            // On the first screen, adding goes to the trip that is under way.
            if let now = trips.first, case .now = now.phase,
              !now.readOnly, let plan = store.plan(now.id)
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
        // It ends where the cards of the page end.
        .padding(.trailing, plan == nil ? 20 : 16).padding(.bottom, 4)
        .transition(reduceMotion ? .opacity : .scale(scale: 0.8).combined(with: .opacity))
      }
    }
    .modifier(Dress(trips: trips.filter { !$0.readOnly }))
    .modifier(Company(plan: plan))
    .animation(reduceMotion ? nil : TupaTokens.Motion.lift, value: typing)
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification))
    {
      _ in typing = router.form == nil
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification))
    {
      _ in typing = false
    }
    .sheet(isPresented: $router.showsSettings) { TripSettings() }
    .sheet(item: $router.opened) { ImportSheet(link: $0) }
    .sheet(item: $router.form) { form in
      Group {
        switch form {
        case .trip(let plan): TripForm(plan: plan)
        case .stop(let plan, let day, let stop, let idea, let time, let draft):
          StopForm(plan: plan, day: day, stop: stop, idea: idea, time: time, draft: draft)
        case .expense(let plan, let expense, let about, let draft):
          ExpenseForm(plan: plan, expense: expense, about: about, draft: draft)
        case .say(let plan, let day): SaySheet(plan: plan, day: day)
        case .view(let plan, let stop): StopSheet(plan: plan, stop: stop)
        // It changes the trip while it is open.
        case .people(let plan): PeopleSheet(plan: store.plan(plan.id) ?? plan)
        case .settle(let plan): SettleSheet(plan: store.plan(plan.id) ?? plan)
        case .who(let plan): WhoSheet(trip: (store.plan(plan.id) ?? plan).trip)
        }
      }
      // A trip is dark, because it lies on a photo. Its sheets belong to it.
      .preferredColorScheme(router.open == nil ? nil : .dark)
    }
  }

  @ViewBuilder private func additions(to plan: TripPlan, inside: Bool) -> some View {
    let read = plan.days.contains { $0.day == router.day } && inside ? router.day : nil
    let day = read ?? plan.openingDay()
    Button {
      router.form = .say(plan, day: day)
    } label: {
      MenuLabel(t("say.title"), .chat, scheme)
    }
    Button {
      router.form = .stop(plan, day: day)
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

/// Asks someone who has just joined who they are, and says when a trip of someone else goes away.
private struct Company: ViewModifier {
  let plan: TripPlan?
  @Environment(Router.self) private var router
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts

  func body(content: Content) -> some View {
    let asks = plan.flatMap { $0.me == nil && !$0.readOnly && $0.owner != nil ? $0.id : nil }
    content
      .task(id: asks) {
        guard let asks, !router.met.contains(asks) else { return }
        // The trip opens first.
        try? await Task.sleep(for: .milliseconds(900))
        guard !Task.isCancelled, router.form == nil, let plan = store.plan(asks) else { return }
        router.met.insert(asks)
        router.form = .who(plan)
      }
      .task {
        store.onLost = { records in
          guard let header = records.first(where: { $0.type == "tupa.trip" }),
            header.id != router.leaving
          else { return }
          Task {
            if router.open == header.id {
              await closeSheets()
              router.form = nil
              router.open = nil
            }
            toasts.show(t("trip.gone", ["title": header.payload["title"]?.string ?? ""]))
          }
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

struct TripSettings: View {
  @Environment(Session.self) private var session
  var body: some View {
    SettingsSheet(t, leaveSamples: session.isDemo ? { session.close() } : nil) {
      SightsSection()
      EarlierSection()
    }
  }
}
