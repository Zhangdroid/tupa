import TupaCore

/// Supply the explicit subtotal and the rank in sorted participant IDs.
public enum BillSplit {
  public static func amount(total: Int, fixed: Int, count: Int, rank: Int) -> Int {
    Int(tupa_share(Int64(total), Int64(fixed), Int32(count), Int32(rank)))
  }

  /// The platform supplies currency precision. Rust reads the original UTF-16.
  public static func parse(_ text: String, digits: Int, share: Bool = false) -> Int? {
    let units = Array(text.utf16)
    guard !units.isEmpty else { return nil }
    var state: Int64 = 0
    for offset in stride(from: 0, to: units.count, by: 8) {
      let count = min(8, units.count - offset)
      func word(_ start: Int) -> Int64 {
        var bits: Int64 = 0
        for i in 0..<4 where start + i < count {
          bits |= Int64(units[offset + start + i]) << (16 * i)
        }
        return bits
      }
      let scale = offset + count == units.count ? Int32(clamping: digits) : -1
      state = tupa_amount(state, word(0), word(4), Int32(count), scale, share ? 1 : 0)
      if state < 0 { return nil }
    }
    return Int(state)
  }

  public static func portion(total: Int, weight: Int, sum: Int) -> (minor: Int, remainder: Int) {
    func part(_ remainder: Int32) -> Int {
      Int(tupa_portion(Int64(total), Int64(weight), Int64(sum), remainder))
    }
    return (part(0), part(1))
  }

  public static func uneven(_ amounts: [Int]) -> Bool {
    tupa_uneven(Int64(amounts.min() ?? 0), Int64(amounts.max() ?? 0)) != 0
  }
}
