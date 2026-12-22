import SwiftUI
import TripCore
import TupaScenes
import TupaUI

enum TripPage: String, CaseIterable { case plan, ideas, money, list }

enum FormRequest: Identifiable {
  case trip(TripPlan?)
  /// Without a day it is an idea.
  case stop(TripPlan, day: Day? = nil, stop: Stop? = nil, idea: Idea? = nil)
  /// `about` is the plan that cost something.
  case expense(TripPlan, Expense? = nil, about: Stop? = nil)
  /// Everything about one plan, to read.
  case view(TripPlan, Stop)
  var id: String {
    switch self {
    case .trip(let plan): "trip" + (plan?.id ?? "")
    case .stop(_, let day, let stop, let idea): "stop" + (stop?.id ?? idea?.id ?? day ?? "")
    case .expense(_, let expense, _): "expense" + (expense?.id ?? "")
    case .view(_, let stop): "view" + stop.id
    }
  }
}

/// Where the person is.
@MainActor @Observable final class Router {
  var showsSettings = false
  /// The trip that is open.
  var open: String? {
    didSet {
      if (open == nil) != (oldValue == nil) { step = open == nil ? .back : .deeper }
    }
  }
  /// Which way the last change of page went.
  private(set) var step = PageStep.beside
  var tripPage = TripPage.plan {
    didSet { if tripPage != oldValue { step = tripPage == .plan ? .back : .deeper } }
  }
  /// The day that is being read. A new plan goes there.
  var day: Day?
  /// The day someone came for.
  var asked: Day?
  var form: FormRequest?
  /// Asks the list to take the keyboard.
  var addingTask = false

  func enter(_ trip: String, page: TripPage = .plan, day: Day? = nil) {
    (open, tripPage, self.day, asked) = (trip, page, day, day)
  }
  func reset() {
    (showsSettings, open, tripPage, day, asked, form) = (false, nil, .plan, nil, nil, nil)
  }
}

extension SceneName {
  init(_ choice: SceneChoice) {
    // Both lists have the order of `design/scenes/src/names.ts`.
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
