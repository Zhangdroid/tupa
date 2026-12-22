import Foundation
import TupaTime
import TupaWorld

// What a sentence fills in, for the sheet that adds everything. `src/core/fill.ts` and
// `src/forms/layers.ts` do the same.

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
  /// Whether the sentence, and not a hand, says this now.
  public func isRead(_ key: PartialKeyPath<Values>) -> Bool {
    read.changes[key] != nil && own.changes[key] == nil
  }
  /// A hand has decided everything that the sentence speaks of.
  public var overruled: Bool {
    !read.isEmpty && read.changes.keys.allSatisfy { own.changes[$0] != nil }
  }
  /// Keeps what the sentence says when its words are about to go.
  public mutating func settle() { settled.changes.merge(read.changes) { $1 } }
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
  public var nights = 1
  public var place = ""
  public var notes = ""
  public var details = StopDetails()
  public var going: Set<String> = []
  public var price = ""
  public var currency: String
  /// What the airports say about themselves. It is kept until the flight is another one.
  public var flown: WorldFlight?
  public init(currency: String) { self.currency = currency }

  public static func clock(_ clock: String) -> Date? {
    Date(day: "2000-01-01", clock: clock, in: .gmt)
  }
}

public struct ExpenseValues {
  public var price: String
  public var currency: String
  public var day: Day
  public var payer: String
  public var sharedBy: Set<String>
  public init(price: String, currency: String, day: Day, payer: String, sharedBy: Set<String>) {
    (self.price, self.currency, self.day) = (price, currency, day)
    (self.payer, self.sharedBy) = (payer, sharedBy)
  }
}

/// What a sentence says about each field of the forms.
public struct Filled {
  public var kind: AddKind?
  public var stop = Layers<StopValues>.Layer()
  public var expense = Layers<ExpenseValues>.Layer()

  /// `before` is what this was known to be.
  public init(_ draft: Draft?, before: AddKind?) {
    switch draft {
    case nil: break
    case .expense(let draft):
      kind = .expense
      cost(draft.price)
      if let day = draft.day { on(day) }
      if let payer = draft.payer { expense.say(\.payer, payer) }
      if let people = draft.sharedBy { with(people) }
    case .stop(let draft), .idea(let draft):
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
      if let status = draft.status { stop.say(\.details.status, status) }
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
