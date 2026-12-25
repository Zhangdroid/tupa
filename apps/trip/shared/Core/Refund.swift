private func parts(of text: String) -> [String] {
  text.lowercased().matches(of: /\p{Script=Han}|(?:(?!\p{Script=Han})\p{L}){3,}/).map { String($0.output) }
}

extension [Expense] {
  /// The expenses that a refund can belong to. The one that the words name comes first, then the
  /// newest. `src/core/refund.ts` does the same.
  public func refundable(_ name: String, currency: String, minor: Int = 0) -> [Expense] {
    let said = Set(parts(of: name))
    let found =
      filter { !$0.locked && $0.purchase.currency == currency && $0.purchase.totalMinor >= minor }
      .map { one in
        (one, named: parts(of: one.purchase.title ?? "").filter(said.contains).count)
      }
      .sorted { ($0.named, $0.0.purchase.day) > ($1.named, $1.0.purchase.day) }
    return found.prefix(5).map(\.0)
  }
}
