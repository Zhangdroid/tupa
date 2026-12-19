import Foundation

struct RateQuote: Codable, Equatable {
  var rate: Decimal
  var date: String
  var source: String
}

struct RateRequest: Hashable, Identifiable {
  var from: String
  var to: String
  var day: String
  var id: String { "\(from)-\(to)-\(day)" }

  private struct Reply: Decodable {
    var date: String
    var base: String
    var rates: [String: Decimal]
  }
  private func get(_ path: String) async throws -> Data {
    guard let url = URL(string: path) else { throw URLError(.badURL) }
    let (data, response) = try await URLSession.shared.data(
      for: URLRequest(url: url, timeoutInterval: 7))
    guard (response as? HTTPURLResponse)?.statusCode == 200 else {
      throw URLError(.badServerResponse)
    }
    return data
  }
  func fetch() async -> RateQuote? {
    guard
      [from, to].allSatisfy({ $0.count == 3 && $0.allSatisfy { $0.isASCII && $0.isUppercase } })
    else { return nil }
    if let data = try? await get("https://api.frankfurter.dev/v1/\(day)?from=\(from)&to=\(to)"),
      let reply = try? JSONDecoder().decode(Reply.self, from: data), reply.base == from,
      let rate = reply.rates[to], rate > 0
    {
      return RateQuote(rate: rate, date: reply.date, source: "ECB · Frankfurter")
    }
    let base = from.lowercased()
    for host in [
      "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@\(day)",
      "https://\(day).currency-api.pages.dev",
    ] {
      guard !Task.isCancelled else { return nil }
      if let data = try? await get("\(host)/v1/currencies/\(base).min.json"),
        let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let date = body["date"] as? String, let rates = body[base] as? [String: NSNumber],
        let value = rates[to.lowercased()], value.decimalValue > 0
      {
        return RateQuote(rate: value.decimalValue, date: date, source: "Currency API")
      }
    }
    return nil
  }
}

extension Expense {
  var isPayment: Bool { settlement ?? (title == "Settlement" && participants.count == 1) }
}

extension Trip {
  func target(_ profile: Profile) -> String? {
    let code = settleCurrency ?? profile.settleCurrency ?? ""
    return code.isEmpty ? nil : code
  }
  func rate(for expense: Expense, to code: String) -> RateRequest {
    let parts = calendar.dateComponents([.year, .month, .day], from: min(expense.date, Date()))
    return RateRequest(
      from: expense.currency, to: code,
      day: String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!))
  }
  func requests(_ profile: Profile) -> [RateRequest] {
    guard let code = target(profile) else { return [] }
    return Set(expenses.filter { $0.currency != code }.map { rate(for: $0, to: code) }).sorted {
      $0.id < $1.id
    }
  }
}

struct Transfer: Hashable {
  let from: UUID
  let to: UUID
  let amount: Decimal
  let currency: String
}

struct Ledger {
  var totals: [String: Decimal] = [:]
  var balances: [String: [UUID: Decimal]] = [:]
  var missing: [RateRequest]
  var codes: [String] { totals.keys.sorted() }
  var transfers: [Transfer] {
    guard missing.isEmpty else { return [] }
    var result: [Transfer] = []
    for code in balances.keys.sorted() {
      let entries = balances[code] ?? [:]
      func ordered(_ sign: Decimal) -> [(UUID, Decimal)] {
        entries.compactMap { id, value -> (UUID, Decimal)? in
          let amount = sign * value
          return amount > 0 ? (id, amount) : nil
        }.sorted { a, b in a.1 == b.1 ? a.0.uuidString < b.0.uuidString : a.1 > b.1 }
      }
      var debts = ordered(-1)
      var credits = ordered(1)
      var i = 0
      var j = 0
      while i < debts.count && j < credits.count {
        let amount = min(debts[i].1, credits[j].1)
        result.append(Transfer(from: debts[i].0, to: credits[j].0, amount: amount, currency: code))
        debts[i].1 -= amount
        credits[j].1 -= amount
        if debts[i].1 == 0 { i += 1 }
        if credits[j].1 == 0 { j += 1 }
      }
    }
    return result
  }
  init(_ trip: Trip, _ profile: Profile) {
    let rates = trip.rates ?? [:]
    missing = trip.requests(profile).filter { (rates[$0.id]?.rate ?? 0) <= 0 }
    // While a quote is missing show original amounts and never propose a partial settlement.
    let target = missing.isEmpty ? trip.target(profile) : nil
    var digits: [String: Int] = [:]
    for e in trip.expenses where !e.participants.isEmpty && e.amount > 0 {
      let code = target ?? e.currency
      let fx: Decimal
      if e.currency == code {
        fx = 1
      } else {
        guard let rate = rates[trip.rate(for: e, to: code).id] else { continue }
        fx = rate.rate
      }
      if digits[code] == nil {
        let format = NumberFormatter()
        format.numberStyle = .currency
        format.currencyCode = code
        format.locale = Locale(identifier: "en_US@currency=" + code)
        digits[code] = format.maximumFractionDigits
      }
      func rounded(_ amount: Decimal) -> Decimal {
        var raw = amount
        var out = Decimal.zero
        NSDecimalRound(&out, &raw, digits[code] ?? 2, .plain)
        return out
      }
      let amount = rounded(e.amount * fx)
      if !e.isPayment { totals[code, default: 0] += amount }
      balances[code, default: [:]][e.payer, default: 0] += amount
      // Round cumulative shares so the final balance is exactly zero even for thirds.
      var running = Decimal.zero
      var allocated = Decimal.zero
      let ids = e.participants.sorted { $0.uuidString < $1.uuidString }
      for id in ids {
        running += (e.shares?[id.uuidString] ?? e.amount / Decimal(ids.count)) * fx
        let next = id == ids.last ? amount : min(amount, rounded(running))
        balances[code, default: [:]][id, default: 0] -= next - allocated
        allocated = next
      }
    }
  }
}
