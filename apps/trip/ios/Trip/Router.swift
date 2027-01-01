import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaScenes
import TupaUI

enum TripPage: String, CaseIterable { case plan, ideas, money, list }

enum FormRequest: Identifiable {
  /// A new trip can begin with the plans of another one, or with what a sentence said.
  case trip(TripPlan?, like: TripPlan? = nil, said: SaidTrip? = nil)
  /// Without a day it is an idea. `time` is when a free stretch of the day begins, such as "14:00".
  case stop(
    TripPlan, day: Day? = nil, stop: Stop? = nil, idea: Idea? = nil, time: String? = nil)
  /// `about` is the plan that cost something. `refund` is money that came back and makes it smaller.
  case expense(TripPlan, Expense? = nil, about: Stop? = nil, refund: Int = 0)
  /// Anything new. The day is where a plan without one goes.
  case add(TripPlan, day: Day?, as: AddKind? = nil, isHome: Bool = false)
  /// Everything about one plan, to read.
  case view(TripPlan, Stop)
  case people(TripPlan)
  /// Looks for words in the whole trip.
  case find(TripPlan)
  /// The currency that a trip is settled in.
  case settle(TripPlan)
  /// Which expenses one line of who owes whom comes from.
  case debt(TripPlan, Transfer)
  /// Someone who has just joined says which of the people they are.
  case who(TripPlan)
  var id: String {
    switch self {
    case .trip(let plan, let like, _): "trip" + (plan?.id ?? like?.id ?? "")
    case .stop(_, let day, let stop, let idea, _): "stop" + (stop?.id ?? idea?.id ?? day ?? "")
    case .expense(_, let expense, _, _): "expense" + (expense?.id ?? "")
    case .add(let plan, _, _, _): "add" + plan.id
    case .view(_, let stop): "view" + stop.id
    case .people(let plan): "people" + plan.id
    case .find(let plan): "find" + plan.id
    case .settle(let plan): "settle" + plan.id
    case .debt(_, let debt): "debt" + debt.id
    case .who(let plan): "who" + plan.id
    }
  }
}

/// Where the person is.
@MainActor @Observable final class Router {
  var showsSettings = false
  /// The trip that is open. The first screen lies below it.
  var open: String? {
    didSet { if open == nil { (tripPage, showsMap) = (.plan, false) } }
  }
  var tripPage = TripPage.plan
  /// The map of the open trip covers everything.
  var showsMap = false
  /// The day that is being read. A new plan goes there.
  var day: Day?
  /// The day someone came for.
  var asked: Day?
  /// The plan that was just added.
  var added: String?
  var form: FormRequest? { didSet { left = nil } }
  /// What was in the open form when it was closed by mistake.
  private(set) var left: Any?
  /// An invitation that someone opened. It stays while they sign in.
  var joining: JoinLink?
  /// A link of an assistant. It waits until someone is signed in.
  var opened: OpenedLink?
  /// The trip that the person is leaving by themselves.
  var leaving: String?
  /// Trips whose new companion was asked who they are. Once is enough.
  var met: Set<String> = []

  func enter(_ trip: String, page: TripPage = .plan, day: Day? = nil) {
    (open, tripPage, self.day, asked) = (trip, page, day, day)
  }
  func reopen(_ form: FormRequest, with left: Any) {
    self.form = form
    self.left = left
  }
  /// Brings a new plan into view, if someone is reading that trip.
  func show(_ stop: String?, of plan: TripPlan) {
    if open == plan.id, tripPage == .plan { added = stop }
  }
  func reset() {
    (showsSettings, open, tripPage, day, asked, form) = (false, nil, .plan, nil, nil, nil)
  }
}

extension EnvironmentValues {
  /// What the open form was asked for, to ask for it again.
  @Entry var formRequest: FormRequest?
}

/// A form that closes with something in it that is not saved says so, and undo brings it back.
struct SaysUnsaved<Left>: ViewModifier {
  /// What is in the form, or nil when nothing is lost.
  let left: Left?
  @Environment(Router.self) private var router
  @Environment(Toasts.self) private var toasts
  @Environment(\.formRequest) private var request

  func body(content: Content) -> some View {
    content.onDisappear {
      guard let left, let request else { return }
      toasts.show(t("common.unsaved"), undoLabel: t("common.undo")) {
        router.reopen(request, with: left)
      }
    }
  }
}

extension SceneName {
  init(_ choice: SceneChoice) {
    // Both lists have the order of `packages/design/scenes/src/names.ts`.
    self = Self.allCases[SceneChoice.allCases.firstIndex(of: choice)!]
  }
}

extension StopKind {
  var icon: TupaIcon {
    switch self {
    case .activity: .pin
    case .meal: .bowl
    case .stay: .bed
    case .flight: .plane
    case .train: .train
    case .transport: .car
    }
  }
}
