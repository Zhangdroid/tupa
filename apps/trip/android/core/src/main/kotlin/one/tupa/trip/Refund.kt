package one.tupa.trip

private val parts = Regex("\\p{IsHan}|(?:(?!\\p{IsHan})\\p{L}){3,}")

private fun partsOf(text: String) = parts.findAll(text.lowercase()).map { it.value }.toList()

/**
 * The expenses that a refund can belong to. The one that the words name comes first, then the newest.
 * `src/core/refund.ts` does the same.
 */
fun List<Expense>.refundable(name: String, currency: String, minor: Long = 0): List<Expense> {
  val said = partsOf(name).toSet()
  return filter { !it.locked && it.purchase.currency == currency && it.purchase.totalMinor >= minor }
    .sortedWith(
      compareByDescending<Expense> { one -> partsOf(one.purchase.title.orEmpty()).count { it in said } }
        .thenByDescending { it.purchase.day }
    )
    .take(5)
}
