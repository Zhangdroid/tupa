import Foundation

public struct Share: Codable, Hashable, Sendable {
  public var participant: String
  public var minor: Int
}

public struct Purchase: Codable, Hashable, Sendable {
  public var day: Day
  public var title: String?
  public var currency: String
  public var totalMinor: Int
  /// One of `payer` and `payers` is set.
  public var payer: String?
  public var payers: [Share]?
  public var shares: [Share]

  public var contributions: [Share] {
    payers ?? [Share(participant: payer ?? "", minor: totalMinor)]
  }
  /// This person paid it or shares it.
  public func involves(_ person: String) -> Bool {
    (contributions + shares).contains { $0.participant == person }
  }
}

public struct Repayment: Codable, Hashable, Sendable {
  public var day: Day
  public var currency: String
  public var purchaseId: String
  public var from: String
  public var to: String
  public var minor: Int
}

/// A payment with the record that holds it, which is needed to take it back.
public struct Payment: Hashable, Sendable, Identifiable {
  public let id: String
  public let repayment: Repayment
}

/// Splits an amount evenly. The first people pay the units that are left over, in the order of ids.
public func equalShares(_ total: Int, among people: [String]) -> [Share] {
  let (each, extra) = total.quotientAndRemainder(dividingBy: people.count)
  return people.sorted().enumerated().map { index, person in
    Share(participant: person, minor: each + (index < extra ? 1 : 0))
  }
}

/// Splits an amount. Whoever has an amount of their `own` gets that, and the others share the rest
/// equally. `left` is what nobody has yet, or below zero what is too much.
public func splitShares(_ total: Int, among people: [String], own: [String: Int] = [:])
  -> (shares: [Share], left: Int)
{
  let set = people.compactMap { id in own[id].map { Share(participant: id, minor: $0) } }
  let others = people.filter { own[$0] == nil }
  let rest = total - set.reduce(0) { $0 + $1.minor }
  if others.isEmpty { return (set, rest) }
  return (set + equalShares(max(rest, 0), among: others), min(rest, 0))
}
/// Whether it is more than a unit that could not be divided.
public func isUneven(_ shares: [Share]) -> Bool {
  let all = shares.map(\.minor)
  return (all.max() ?? 0) - (all.min() ?? 0) > 1
}
/// What someone typed for one person. Nothing is a part too. Nil while it is empty or wrong.
public func parseShare(_ text: String, _ currency: String) -> Int? {
  let digits = text.filter { !$0.isWhitespace && $0 != "." && $0 != "," }
  if !digits.isEmpty, digits.allSatisfy({ $0 == "0" }) { return 0 }
  return parseAmount(text, currency)
}

/// How many decimals a currency has. The system knows this only as part of its formats.
public func fractionDigits(_ currency: String) -> Int {
  let zero = Decimal(0).formatted(.currency(code: currency).locale(Locale(identifier: "en_US")))
  return zero.split(separator: ".").dropFirst().first?.count ?? 0
}

/// Reads what someone typed, such as `1,280.5` or `12,50`. Returns nil if it is not an amount.
public func parseAmount(_ text: String, _ currency: String) -> Int? {
  let digits = fractionDigits(currency)
  let clean = text.filter { !$0.isWhitespace && !"'’".contains($0) }
  let isMark = { (character: Character) in character == "." || character == "," }
  let isDigit = { (character: Character) in ("0"..."9").contains(character) }
  let mark = clean.lastIndex(where: isMark)
  let tail = mark.map { clean[clean.index(after: $0)...] } ?? ""
  // One separator followed by three digits groups thousands, unless the currency has three decimals.
  let decimal = mark != nil && (tail.count != 3 || digits == 3)
  let whole = decimal ? clean[..<mark!] : clean[...]
  let fraction = decimal ? tail : ""
  let groups = whole.split(omittingEmptySubsequences: false, whereSeparator: isMark)
  guard fraction.count <= digits, fraction.allSatisfy(isDigit),
    groups.allSatisfy({ !$0.isEmpty && $0.allSatisfy(isDigit) }),
    groups.count == 1 || (groups[0].count <= 3 && groups.dropFirst().allSatisfy { $0.count == 3 }),
    let minor = Int(
      groups.joined() + String(fraction) + String(repeating: "0", count: digits - fraction.count)),
    // The largest whole number that the web app can hold.
    minor > 0, minor < 1 << 53
  else { return nil }
  return minor
}

/// The amount as someone would type it.
public func amountText(_ minor: Int, _ currency: String) -> String {
  let digits = fractionDigits(currency)
  let text = String(minor)
  guard digits > 0 else { return text }
  let padded = String(repeating: "0", count: max(0, digits + 1 - text.count)) + text
  return padded.dropLast(digits) + "." + padded.suffix(digits)
}

/// One line for each pair of people and currency.
public struct Transfer: Hashable, Sendable, Identifiable {
  public let from: String
  public let to: String
  public let currency: String
  public let minor: Int
  /// What to record once the money has moved. Debts in both directions cancel out. `day` is empty.
  public let repayments: [Repayment]
  public var id: String { [from, to, currency].joined(separator: "|") }
}

/// What is left of one purchase after its payments. Positive means owed to this person.
private func positions(_ id: String, _ purchase: Purchase, _ payments: [Repayment])
  -> [(person: String, net: Int)]
{
  var order: [String] = []
  var net: [String: Int] = [:]
  func add(_ person: String, _ minor: Int) {
    if net[person] == nil { order.append(person) }
    net[person, default: 0] += minor
  }
  for share in purchase.contributions { add(share.participant, share.minor) }
  for share in purchase.shares { add(share.participant, -share.minor) }
  for payment in payments where payment.purchaseId == id && payment.currency == purchase.currency {
    add(payment.from, payment.minor)
    add(payment.to, -payment.minor)
  }
  return order.map { ($0, net[$0]!) }
}

/// Who still owes whom. Pass only payments that were not taken back.
public func transfers(_ purchases: [(id: String, purchase: Purchase)], _ payments: [Repayment])
  -> [Transfer]
{
  struct Pair: Hashable {
    let currency: String
    let a: String
    let b: String
  }
  var order: [Pair] = []
  var pairs: [Pair: [Repayment]] = [:]
  for (id, purchase) in purchases {
    let left = positions(id, purchase, payments)
    let payers = Set(purchase.contributions.map(\.participant))
    var creditors = left.filter { $0.net > 0 && payers.contains($0.person) }
    for (from, net) in left where net < 0 {
      var debt = -net
      for index in creditors.indices {
        let minor = min(debt, creditors[index].net)
        if minor <= 0 { continue }
        debt -= minor
        creditors[index].net -= minor
        let to = creditors[index].person
        let pair = Pair(currency: purchase.currency, a: min(from, to), b: max(from, to))
        if pairs[pair] == nil { order.append(pair) }
        pairs[pair, default: []].append(
          Repayment(
            day: "", currency: purchase.currency, purchaseId: id, from: from, to: to, minor: minor))
      }
    }
  }
  return order.compactMap { pair -> Transfer? in
    let list = pairs[pair]!
    let net = list.reduce(0) { $0 + ($1.from == pair.a ? $1.minor : -$1.minor) }
    if net == 0 { return nil }
    return Transfer(
      from: net > 0 ? pair.a : pair.b, to: net > 0 ? pair.b : pair.a, currency: pair.currency,
      minor: abs(net), repayments: list)
  }.sorted { $0.minor > $1.minor }
}

/// How much one unit of a currency was worth on a day. Nil when nobody knows.
public typealias RateOf = (_ currency: String, _ day: Day) -> Double?

/// The same amount in another currency, in its minor units.
public func convert(_ minor: Int, _ from: String, to: String, rate: Double) -> Int {
  let units = Double(minor) / pow(10, Double(fractionDigits(from)))
  return Int((units * rate * pow(10, Double(fractionDigits(to)))).rounded())
}

/// Enough of a weak currency to be worth something in the other one. One yen is less than a cent,
/// which says nothing about the rate.
public func exampleAmount(rate: Double?) -> String {
  guard let rate, rate > 0 else { return "1" }
  return String(Int(pow(10, max(0, (-log10(rate)).rounded(.down)))))
}

/// Everything spent, in one currency. Nil while a rate is missing.
public func total(_ purchases: [Purchase], in currency: String, _ rateOf: RateOf) -> Int? {
  var total = 0
  for purchase in purchases {
    guard let rate = purchase.currency == currency ? 1 : rateOf(purchase.currency, purchase.day)
    else { return nil }
    total += convert(purchase.totalMinor, purchase.currency, to: currency, rate: rate)
  }
  return total
}

/// The same debts with one line for each pair of people, in one currency. Each debt is worth what it
/// was on the day of its expense. Paying the line settles all the debts behind it, which keep their
/// own currency. Nil while a rate is missing.
public func transfers(
  _ owed: [Transfer], of purchases: [(id: String, purchase: Purchase)], in currency: String,
  _ rateOf: RateOf
) -> [Transfer]? {
  let days = Dictionary(purchases.map { ($0.id, $0.purchase.day) }) { first, _ in first }
  var order: [[String]] = []
  var pairs: [[String]: (minor: Int, repayments: [Repayment])] = [:]
  for transfer in owed {
    let pair = [transfer.from, transfer.to].sorted()
    if pairs[pair] == nil { order.append(pair) }
    for row in transfer.repayments {
      guard
        let rate = row.currency == currency
          ? 1 : days[row.purchaseId].flatMap({ rateOf(row.currency, $0) })
      else { return nil }
      let minor = convert(row.minor, row.currency, to: currency, rate: rate)
      pairs[pair, default: (0, [])].minor += row.from == pair[0] ? minor : -minor
      pairs[pair]!.repayments.append(row)
    }
  }
  return order.map { pair in
    let (minor, rows) = pairs[pair]!
    return Transfer(
      from: minor < 0 ? pair[1] : pair[0], to: minor < 0 ? pair[0] : pair[1], currency: currency,
      minor: abs(minor), repayments: rows)
  }.sorted { $0.minor > $1.minor }
}

/// What someone gets back in all, or owes when it is negative. One amount for each currency.
public func standing(_ owed: [Transfer], of person: String) -> [(currency: String, minor: Int)] {
  var order: [String] = []
  var net: [String: Int] = [:]
  for transfer in owed where transfer.from == person || transfer.to == person {
    if net[transfer.currency] == nil { order.append(transfer.currency) }
    net[transfer.currency, default: 0] +=
      transfer.to == person ? transfer.minor : -transfer.minor
  }
  return order.map { ($0, net[$0]!) }.filter { $0.1 != 0 }
}

/// Money that went from one person to another on a day, with every payment behind it.
public struct Repaid: Hashable, Sendable, Identifiable {
  public let id: String
  public let from: String
  public let to: String
  public let currency: String
  public let minor: Int
  public let day: Day
  public let payments: [Payment]
}

/// One line for what two people settled on one day. Debts in both directions cancel out.
public func repaid(_ payments: [Payment]) -> [Repaid] {
  let groups = Dictionary(grouping: payments) { payment in
    let row = payment.repayment
    return [row.day, row.currency] + [row.from, row.to].sorted()
  }
  return groups.map { key, payments in
    let net = payments.reduce(0) {
      $0 + ($1.repayment.from == key[2] ? $1.repayment.minor : -$1.repayment.minor)
    }
    return Repaid(
      id: key.joined(separator: "|"), from: net < 0 ? key[3] : key[2],
      to: net < 0 ? key[2] : key[3], currency: key[1], minor: abs(net), day: key[0],
      payments: payments)
  }.sorted { ($1.day, $1.minor, $0.id) < ($0.day, $0.minor, $1.id) }
}
