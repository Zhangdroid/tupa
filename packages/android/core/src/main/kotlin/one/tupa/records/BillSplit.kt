package one.tupa.records

/** Supply the explicit subtotal and the rank in sorted participant IDs. */
object BillSplit {
  fun amount(total: Long, fixed: Long, count: Int, rank: Int): Long =
    RustCore.share(total, fixed, count, rank)

  /** The platform supplies currency precision. Rust reads the original UTF-16. */
  fun parse(text: String, digits: Int, share: Boolean = false): Long? {
    if (text.isEmpty()) return null
    var state = 0L
    fun word(start: Int): Long {
      var bits = 0L
      for (i in 0 until 4) {
        if (start + i >= text.length) break
        bits = bits or (text[start + i].code.toLong() shl (16 * i))
      }
      return bits
    }
    for (offset in text.indices step 8) {
      val count = minOf(8, text.length - offset)
      val scale = if (offset + count == text.length) digits else -1
      state = RustCore.amount(state, word(offset), word(offset + 4), count, scale, if (share) 1 else 0)
      if (state < 0) return null
    }
    return state
  }

  data class Portion(val minor: Long, val remainder: Long)

  fun portion(total: Long, weight: Long, sum: Long) =
    Portion(RustCore.portion(total, weight, sum, 0), RustCore.portion(total, weight, sum, 1))

  fun uneven(amounts: List<Long>): Boolean =
    RustCore.uneven(amounts.minOrNull() ?: 0, amounts.maxOrNull() ?: 0) != 0
}
