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
        PlusButton(t("nav.add")) { router.form = addition(to: plan, among: trips) }
          .environment(\.colorScheme, plan == nil ? scheme : .dark)
          .environment(\.standsOnPhoto, plan != nil)
          .padding(.trailing, plan == nil ? 20 : 16).padding(.bottom, 4)
          .transition(reduceMotion ? .opacity : .scale(scale: 0.8).combined(with: .opacity))
      }
    }
    .modifier(Dress(trips: trips.filter { !$0.readOnly }))
    .modifier(FollowLook(trips: trips.filter { !$0.readOnly }))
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
    .modifier(Forms(overMap: false))
  }

  /// One sheet adds everything, so there is nothing to choose before it opens.
  private func addition(to plan: TripPlan?, among trips: [Trip]) -> FormRequest {
    guard let plan else {
      // On the first screen, adding goes to the trip that is under way.
      guard let now = trips.first, case .now = now.phase, !now.readOnly,
        let plan = store.plan(now.id)
      else { return .trip(nil) }
      return .add(plan, day: plan.openingDay(), isHome: true)
    }
    let read = plan.days.contains { $0.day == router.day } ? router.day : nil
    let day = read ?? plan.openingDay()
    // Whoever looks at the ideas or at the money adds to them.
    return switch router.tripPage {
    case .plan: .add(plan, day: day)
    case .ideas: .add(plan, day: nil)
    case .money: .add(plan, day: day, as: .expense)
    case .list: .add(plan, day: day, as: .task)
    }
  }
}

/// The forms and what there is to read. The map covers everything, so they open from it while it is
/// there.
struct Forms: ViewModifier {
  let overMap: Bool
  @Environment(Router.self) private var router
  @Environment(RecordStore.self) private var store

  func body(content: Content) -> some View {
    let item = Binding<FormRequest?>(
      get: { router.showsMap == overMap ? router.form : nil },
      set: { if router.showsMap == overMap { router.form = $0 } })
    content.sheet(item: item) { form in
      Group {
        switch form {
        case .trip(let plan, let like, let said):
          TripForm(plan: plan, like: like, said: said, left: router.left as? TripForm.Left)
        // A plan or an expense that is not there yet is added in the one sheet for that.
        case .stop(let plan, let day, nil, nil, let time):
          AddSheet(plan: plan, day: day, time: time, left: router.left as? AddSheet.Left)
        case .stop(let plan, let day, let stop, let idea, _):
          StopForm(
            plan: plan, day: day, stop: stop, idea: idea, left: router.left as? StopForm.Left)
        case .expense(let plan, nil, nil, _):
          AddSheet(plan: plan, day: nil, as: .expense, left: router.left as? AddSheet.Left)
        case .expense(let plan, let expense, let about, let refund):
          ExpenseForm(
            plan: plan, expense: expense, about: about, refund: refund,
            left: router.left as? ExpenseForm.Left)
        case .add(let plan, let day, let kind, let isHome):
          AddSheet(
            plan: plan, day: day, as: kind, isHome: isHome, left: router.left as? AddSheet.Left)
        case .view(let plan, let stop):
          StopSheet(plan: plan, stop: stop).environment(\.destinations, plan.destinations)
        // It changes the trip while it is open.
        case .people(let plan): PeopleSheet(plan: store.plan(plan.id) ?? plan)
        case .find(let plan): FindSheet(plan: store.plan(plan.id) ?? plan)
        case .settle(let plan): SettleSheet(plan: store.plan(plan.id) ?? plan)
        case .debt(let plan, let debt): DebtSheet(plan: store.plan(plan.id) ?? plan, debt: debt)
        case .who(let plan): WhoSheet(trip: (store.plan(plan.id) ?? plan).trip)
        }
      }
      // A trip is dark, because it lies on a photo. Its sheets belong to it. The map does not.
      .preferredColorScheme(router.open == nil || overMap ? nil : .dark)
      .environment(\.formRequest, form)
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
    let alone = plan.flatMap { $0.people.isEmpty && $0.owner == nil ? $0.id : nil }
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
      // A trip that came from elsewhere may have nobody in it yet. Its owner needs no question then.
      // Before everything has arrived, an empty trip may only be a trip that is still on its way.
      .task(id: store.state == .synced ? alone : nil) {
        guard store.state == .synced, let alone, router.met.insert(alone).inserted,
          let plan = store.plan(alone)
        else { return }
        do {
          try store.addPeople([t("form.me")], to: plan.trip)
        } catch {
          router.met.remove(alone)
        }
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
    SettingsSheet(
      t, leaveSamples: session.isDemo ? { session.close() } : nil,
      understanding: session.understanding
    ) {
      SightsSection()
      EarlierSection()
    }
  }
}
