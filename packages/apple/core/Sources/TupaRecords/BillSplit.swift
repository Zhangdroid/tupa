import TupaCore

/// Supply the explicit subtotal and the rank in sorted participant IDs.
public enum BillSplit {
  public static func amount(total: Int, fixed: Int, count: Int, rank: Int) -> Int {
    Int(tupa_share(Int64(total), Int64(fixed), Int32(count), Int32(rank)))
  }

  public static func uneven(_ amounts: [Int]) -> Bool {
    tupa_uneven(Int64(amounts.min() ?? 0), Int64(amounts.max() ?? 0)) != 0
  }
}
