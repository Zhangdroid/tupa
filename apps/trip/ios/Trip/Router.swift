import SwiftUI
import TripCore
import TupaScenes

enum HomePage: Hashable { case trips, settings }
enum TripPage: String, CaseIterable { case plan, ideas, money, list }

enum FormRequest: Identifiable {
  case trip(TripPlan?)
  /// Without a day it is an idea.
  case stop(TripPlan, day: Day? = nil, stop: Stop? = nil, idea: Idea? = nil)
  case expense(TripPlan, Expense? = nil)
  var id: String {
    switch self {
    case .trip(let plan): "trip" + (plan?.id ?? "")
    case .stop(_, let day, let stop, let idea): "stop" + (stop?.id ?? idea?.id ?? day ?? "")
    case .expense(_, let expense): "expense" + (expense?.id ?? "")
    }
  }
}

/// Where the person is.
@MainActor @Observable final class Router {
  var page = HomePage.trips
  /// The trip shown on the first screen.
  var shown: String?
  /// The trip that is open.
  var open: String?
  var tripPage = TripPage.plan
  var day: Day?
  var form: FormRequest?
  /// Asks the list to take the keyboard.
  var addingTask = false

  func enter(_ trip: String, page: TripPage = .plan, day: Day? = nil) {
    (shown, open, tripPage, self.day) = (trip, trip, page, day)
  }
  func reset() {
    (page, shown, open, tripPage, day, form) = (.trips, nil, nil, .plan, nil, nil)
  }
}

extension SceneName {
  init(_ choice: SceneChoice) {
    // Both lists have the order of `design/scenes/src/names.ts`.
    self = Self.allCases[SceneChoice.allCases.firstIndex(of: choice)!]
  }
}

extension StopKind {
  var icon: String {
    switch self {
    case .activity: "mappin.and.ellipse"
    case .meal: "fork.knife"
    case .stay: "bed.double"
    case .flight: "airplane"
    case .train: "tram"
    case .transport: "bus"
    }
  }
}
