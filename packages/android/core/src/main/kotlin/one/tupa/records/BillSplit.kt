package one.tupa.records

/** Supply the explicit subtotal and the rank in sorted participant IDs. */
object BillSplit {
  fun amount(total: Long, fixed: Long, count: Int, rank: Int): Long =
    RustCore.share(total, fixed, count, rank)

  fun uneven(amounts: List<Long>): Boolean =
    RustCore.uneven(amounts.minOrNull() ?: 0, amounts.maxOrNull() ?: 0) != 0
}
