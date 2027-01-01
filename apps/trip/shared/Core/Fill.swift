import Foundation
import TupaTime
import TupaWorld

// What a sentence fills in, for the sheet that adds everything. `web/core/fill.ts` and
// `web/ui/forms/layers.ts` do the same.

/// What can be added to a trip.
public enum AddKind: Hashable, Sendable {
  case stop(StopKind), expense, task
  public static let all = StopKind.allCases.map(AddKind.stop) + [.expense, .task]
}

/// The values of a form that a sentence can fill in. What someone chose by hand counts most, then
/// what the sentence says now, then what it said before, then what was there at first.
public struct Layers<Values> {
  public struct Layer {
    var changes: [PartialKeyPath<Values>: (inout Values) -> Void] = [:]
    public init() {}
    public mutating func say<Value>(_ key: WritableKeyPath<Values, Value>, _ value: Value) {
      changes[key] = { $0[keyPath: key] = value }
    }
    public var isEmpty: Bool { changes.isEmpty }
  }
  private let base: Values
  private var settled = Layer()
  private var own = Layer()
  /// What the sentence says now.
  public var read = Layer()

  public init(_ base: Values) { self.base = base }

  public var values: Values {
    var values = base
    for layer in [settled, read, own] { for change in layer.changes.values { change(&values) } }
    return values
  }
  public subscript<Value: Equatable>(key: WritableKeyPath<Values, Value>) -> Value {
    get { values[keyPath: key] }
    // Fields also write back what they already show.
    set { if newValue != values[keyPath: key] { own.say(key, newValue) } }
  }
  /// Whether a hand or a sentence changed something.
  public var isChanged: Bool { !(own.isEmpty && settled.isEmpty && read.isEmpty) }
  /// Whether the sentence, and not a hand, says this now.
  public func isRead(_ key: PartialKeyPath<Values>) -> Bool {
    read.changes[key] != nil && own.changes[key] == nil
  }
  /// Whether the sentence said this, and no hand has changed the form.
  public func isSaid(_ key: PartialKeyPath<Values>) -> Bool {
    own.isEmpty && (read.changes[key] ?? settled.changes[key]) != nil
  }
  /// Keeps what the sentence says when its words are about to go.
  public mutating func settle() { settled.changes.merge(read.changes) { $1 } }
  /// A better reading of the words that are gone. Choices made by hand stay.
  public mutating func learn(_ facts: Layer) { settled.changes.merge(facts.changes) { $1 } }
  /// Another sentence begins, so what the one before said no longer counts.
  public mutating func forget() { settled = Layer() }
  /// The sentence is newer than the choices made by hand.
  public mutating func giveWay() { for key in read.changes.keys { own.changes[key] = nil } }
}

public struct StopValues {
  public var kind = StopKind.activity
  /// Nil while it is not decided.
  public var day: Day?
  /// Clocks as dates in UTC, for the time pickers.
  public var time: Date?
  public var endTime: Date?
  /// Nil until someone says it, see `usualNights`.
  public var nights: Int?
  public var place = ""
  public var notes = ""
  public var details = StopDetails()
  public var going: Set<String> = []
  public var price = ""
  public var currency: String
  /// What the airports say about themselves. It is kept until the flight is another one.
  public var flown: WorldFlight?
  public init(currency: String) { self.currency = currency }

  /// When a plan ends that starts at another time and lasts as long as before. A stay and a flight
  /// that was looked up have two clocks of their own.
  public func movedEnd(to next: Date?) -> Date? {
    guard let time, let endTime, let next, kind != .stay, flown == nil,
      let midnight = Self.clock("00:00")
    else { return endTime }
    let seconds = endTime.timeIntervalSince(time) + next.timeIntervalSince(midnight)
    let day = 86_400.0
    return midnight.addingTimeInterval(
      (seconds.truncatingRemainder(dividingBy: day) + day).truncatingRemainder(dividingBy: day))
  }

  public static func clock(_ clock: String) -> Date? {
    Date(day: "2000-01-01", clock: clock, in: .gmt)
  }
}

/// Whether someone wrote something else over a name, and did not only correct it.
public func replaces(_ text: String, _ name: String) -> Bool {
  guard !name.isEmpty else { return false }
  return text.allSatisfy(\.isWhitespace) || (text.count == 1 && name.count > 2)
    || (text.first != name.first && text.last != name.last)
}

public struct ExpenseValues {
  public var price: String
  public var currency: String
  public var day: Day
  public var payer: String
  public var sharedBy: Set<String>
  /// What was typed for some of them. Without it they share equally.
  public var own: [String: String]?
  public init(
    price: String, currency: String, day: Day, payer: String, sharedBy: Set<String>,
    own: [String: String]? = nil
  ) {
    (self.price, self.currency, self.day) = (price, currency, day)
    (self.payer, self.sharedBy, self.own) = (payer, sharedBy, own)
  }

  /// The typed amounts, without what is empty or wrong.
  public var ownShares: [String: Int]? {
    own.map { $0.compactMapValues { parseShare($0, currency) } }
  }
  public var split: (shares: [Share], left: Int)? {
    guard !sharedBy.isEmpty, let minor = parseAmount(price, currency) else { return nil }
    return splitShares(minor, among: sharedBy.sorted(), own: ownShares ?? [:])
  }
}

/// What a sentence says about each field of the forms.
public struct Filled {
  public var kind: AddKind?
  /// What is left of the words.
  public var title = ""
  public var stop = Layers<StopValues>.Layer()
  public var expense = Layers<ExpenseValues>.Layer()

  /// Whether the sentence says more than a name.
  public var speaks: Bool { !stop.isEmpty || !expense.isEmpty }

  /// `before` is what this was known to be.
  public init(_ draft: Draft?, before: AddKind?) {
    switch draft {
    case nil: break
    case .task(let title): (kind, self.title) = (.task, title)
    case .expense(let draft):
      (kind, title) = (.expense, draft.title)
      cost(draft.price)
      if let day = draft.day { on(day) }
      if let payer = draft.payer { expense.say(\.payer, payer) }
      if let people = draft.sharedBy { with(people) }
    case .stop(let draft), .idea(let draft):
      title = draft.title
      // Once it is known what this is, words that say nothing about it change nothing.
      if before == nil || (before != .expense && draft.kind != .activity) {
        kind = .stop(draft.kind)
      }
      if let price = draft.price { cost(price) }
      if let day = draft.day { on(day) }
      if let time = draft.time { stop.say(\.time, StopValues.clock(time)) }
      if let time = draft.endTime { stop.say(\.endTime, StopValues.clock(time)) }
      if let nights = draft.nights { stop.say(\.nights, nights) }
      if let place = draft.place { stop.say(\.place, place) }
      if let number = draft.number { stop.say(\.details.number, number) }
      if let code = draft.code { stop.say(\.details.confirmation, code) }
      // Whoever is not sure yet names no day, so it waits among the ideas.
      if draft.status == .maybe, draft.day == nil, draft.time == nil {
        stop.say(\.day, nil)
      } else if let status = draft.status { stop.say(\.details.status, status) }
      if let people = draft.people { with(people) }
    }
  }
  private mutating func cost(_ price: Price) {
    let text = amountText(price.minor, price.currency)
    stop.say(\.price, text)
    stop.say(\.currency, price.currency)
    expense.say(\.price, text)
    expense.say(\.currency, price.currency)
  }
  private mutating func on(_ day: Day) {
    stop.say(\.day, day)
    expense.say(\.day, day)
  }
  private mutating func with(_ people: [String]) {
    stop.say(\.going, Set(people))
    expense.say(\.sharedBy, Set(people))
  }
}
