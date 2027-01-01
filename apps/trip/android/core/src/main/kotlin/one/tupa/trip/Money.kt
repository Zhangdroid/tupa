package one.tupa.trip

import java.math.BigDecimal
import java.time.LocalDate
import java.util.Currency
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.roundToLong
import kotlinx.serialization.Serializable
import one.tupa.records.BillSplit
import one.tupa.time.Day

@Serializable data class Share(val participant: String, val minor: Long)

@Serializable
data class Purchase(
  val day: Day,
  val title: String? = null,
  val currency: String,
  val totalMinor: Long,
  /** One of [payer] and [payers] is set. */
  val payer: String? = null,
  val payers: List<Share>? = null,
  val shares: List<Share>,
) {
  val contributions: List<Share>
    get() = payers ?: listOf(Share(payer.orEmpty(), totalMinor))

  /** This person paid it or shares it. */
  fun involves(person: String) = (contributions + shares).any { it.participant == person }
}

/** A payment that has happened. */
@Serializable
data class Repayment(
  val day: Day,
  val currency: String,
  val purchaseId: String,
  val from: String,
  val to: String,
  val minor: Long,
)

/** A payment as it is recorded. */
data class Payment(val id: String, val repayment: Repayment)

/** Money that went from one person to another on a day, with every payment behind it. */
data class Repaid(
  val day: LocalDate,
  val currency: String,
  val from: String,
  val to: String,
  val minor: Long,
  val payments: List<Payment>,
)

/** One line for what two people settled on one day. Debts in both directions cancel out. */
fun repaid(payments: List<Payment>): List<Repaid> =
  payments
    .groupBy { (_, row) -> Triple(row.day, row.currency, minOf(row.from, row.to) to maxOf(row.from, row.to)) }
    .map { (key, rows) ->
      val (day, currency, pair) = key
      val net = rows.sumOf { if (it.repayment.from == pair.first) it.repayment.minor else -it.repayment.minor }
      val (from, to) = if (net < 0) pair.second to pair.first else pair
      Repaid(day, currency, from, to, abs(net), rows)
    }
    .sortedWith(compareByDescending<Repaid> { it.day }.thenByDescending { it.minor })

/** What [person] gets back in each currency. Below zero it is what they owe. */
fun standing(owed: List<Transfer>, person: String): List<Pair<String, Long>> =
  owed
    .filter { it.from == person || it.to == person }
    .groupBy({ it.currency }) { if (it.to == person) it.minor else -it.minor }
    .map { it.key to it.value.sum() }
    .filter { it.second != 0L }

/** What is left to pay for one purchase. */
data class Debt(
  val currency: String,
  val purchaseId: String,
  val from: String,
  val to: String,
  val minor: Long,
) {
  fun paid(day: LocalDate) = Repayment(day, currency, purchaseId, from, to, minor)
}

/** One line for each pair of people and currency. */
data class Transfer(
  val from: String,
  val to: String,
  val currency: String,
  val minor: Long,
  /** What to record once the money has moved. Debts in both directions cancel out. */
  val debts: List<Debt>,
)

/** Splits evenly. The first people pay the units that are left over, in the order of ids. */
fun equalShares(total: Long, among: List<String>): List<Share> =
  splitShares(total, among).first

/**
 * Splits an amount. Whoever has an amount of their [own] gets that, and the others share the rest
 * equally. The second value is what nobody has yet, or below zero what is too much.
 */
fun splitShares(total: Long, among: List<String>, own: Map<String, Long> = emptyMap()): Pair<List<Share>, Long> {
  val set = among.mapNotNull { id -> own[id]?.let { Share(id, it) } }
  val others = among.filter { it !in own }
  val fixed = set.fold(0L) { sum, share -> sum + minOf(share.minor, Long.MAX_VALUE - sum) }
  fun amount(rank: Int) = BillSplit.amount(total, fixed, others.size, rank)
  val equal = others.sorted().mapIndexed { index, person -> Share(person, amount(index)) }
  return set + equal to amount(-1)
}

/** Whether it is more than a unit that could not be divided. */
fun isUneven(shares: List<Share>) = BillSplit.uneven(shares.map { it.minor })

/** What someone typed for one person. Nothing is a part too. Null while it is empty or wrong. */
fun parseShare(text: String, currency: String): Long? {
  val digits = text.filterNot { it.isWhitespace() || it in ".," }
  return if (digits.isNotEmpty() && digits.all { it == '0' }) 0 else parseAmount(text, currency)
}

/** Splits by [weights]. Whoever loses most by rounding down gets a unit that is left over. */
internal fun weightedShares(total: Long, weights: Map<String, Long>): List<Share> {
  val sum = weights.values.sum()
  if (sum <= 0) return emptyList()
  val exact = weights.mapValues { total.toBigInteger() * it.value.toBigInteger() }
  val whole = sum.toBigInteger()
  val left = total - exact.values.sumOf { (it / whole).toLong() }
  val first =
    exact.entries.sortedWith(compareByDescending<Map.Entry<String, java.math.BigInteger>> { it.value % whole }.thenBy { it.key })
      .take(left.toInt())
      .map { it.key }
      .toSet()
  return exact
    .map { (person, part) -> Share(person, (part / whole).toLong() + if (person in first) 1 else 0) }
    .filter { it.minor > 0 }
}

/** How many decimals a currency has. */
fun fractionDigits(currency: String): Int =
  runCatching { Currency.getInstance(currency).defaultFractionDigits }.getOrNull()?.takeIf { it >= 0 }
    ?: 2

/** Reads what someone typed, such as `1,280.5` or `12,50`. Null if it is not an amount. */
fun parseAmount(text: String, currency: String): Long? {
  val digits = fractionDigits(currency)
  val clean = text.filterNot { it.isWhitespace() || it in "'’" }
  val mark = clean.indexOfLast { it in ".," }
  val tail = if (mark < 0) "" else clean.substring(mark + 1)
  // One separator followed by three digits groups thousands, unless the currency has three decimals.
  val decimal = mark >= 0 && (tail.length != 3 || digits == 3)
  val fraction = if (decimal) tail else ""
  val groups = (if (decimal) clean.take(mark) else clean).split('.', ',')
  fun plain(part: String) = part.all { it in '0'..'9' }
  if (fraction.length > digits || !plain(fraction)) return null
  if (groups.any { it.isEmpty() || !plain(it) }) return null
  if (groups.size > 1 && (groups[0].length > 3 || groups.drop(1).any { it.length != 3 })) return null
  // The largest whole number that the web app can hold.
  return (groups.joinToString("") + fraction.padEnd(digits, '0')).toLongOrNull()?.takeIf {
    it in 1 until (1L shl 53)
  }
}

/** The amount as someone would type it. */
fun amountText(minor: Long, currency: String): String =
  BigDecimal.valueOf(minor, fractionDigits(currency)).toPlainString()

/** What is left of one purchase after its payments. Positive means owed to this person. */
private fun positions(
  id: String,
  purchase: Purchase,
  payments: List<Repayment>,
): Map<String, Long> {
  val net = LinkedHashMap<String, Long>()
  fun add(person: String, minor: Long) = net.merge(person, minor, Long::plus)
  for (share in purchase.contributions) add(share.participant, share.minor)
  for (share in purchase.shares) add(share.participant, -share.minor)
  for (payment in payments) {
    if (payment.purchaseId != id || payment.currency != purchase.currency) continue
    add(payment.from, payment.minor)
    add(payment.to, -payment.minor)
  }
  return net
}

/** Who still owes whom. Pass only payments that were not taken back. */
fun transfers(purchases: Map<String, Purchase>, payments: List<Repayment>): List<Transfer> {
  val pairs = LinkedHashMap<Triple<String, String, String>, MutableList<Debt>>()
  for ((id, purchase) in purchases) {
    val left = positions(id, purchase, payments)
    val payers = purchase.contributions.map { it.participant }.toSet()
    val credit = left.filter { it.value > 0 && it.key in payers }.toMutableMap()
    for ((from, net) in left) {
      var debt = -net
      for ((to, open) in credit) {
        val minor = minOf(debt, open)
        if (minor <= 0) continue
        debt -= minor
        credit[to] = open - minor
        pairs.getOrPut(Triple(purchase.currency, minOf(from, to), maxOf(from, to))) {
          mutableListOf()
        } += Debt(purchase.currency, id, from, to, minor)
      }
    }
  }
  return pairs
    .mapNotNull { (pair, debts) ->
      val (currency, a, b) = pair
      val net = debts.sumOf { if (it.from == a) it.minor else -it.minor }
      if (net == 0L) null
      else if (net > 0) Transfer(a, b, currency, net, debts)
      else Transfer(b, a, currency, -net, debts)
    }
    .sortedByDescending { it.minor }
}

/** How much one unit of a currency was worth on a day. Null when nobody knows. */
fun interface Rates {
  fun of(currency: String, day: LocalDate): Double?
}

/** The same amount in another currency, in its minor units. */
fun convert(minor: Long, from: String, to: String, rate: Double): Long {
  val units = minor / 10.0.pow(fractionDigits(from))
  return (units * rate * 10.0.pow(fractionDigits(to))).roundToLong()
}

/**
 * Enough of a weak currency to be worth something in the other one. One yen is less than a cent,
 * which says nothing about the rate.
 */
fun exampleAmount(rate: Double?): String =
  if (rate == null || rate <= 0) "1" else 10.0.pow(floor(-log10(rate)).coerceAtLeast(0.0)).toLong().toString()

/** Everything spent, in one currency. Null while a rate is missing. */
fun total(purchases: Collection<Purchase>, currency: String, rates: Rates): Long? =
  purchases.sumOf {
    val rate = if (it.currency == currency) 1.0 else rates.of(it.currency, it.day) ?: return null
    convert(it.totalMinor, it.currency, currency, rate)
  }

/**
 * The same debts with one line for each pair of people, in one currency. Each debt is worth what it
 * was on the day of its expense. Paying the line settles all the debts behind it, which keep their
 * own currency. Null while a rate is missing.
 */
fun transfers(
  owed: List<Transfer>,
  purchases: Map<String, Purchase>,
  currency: String,
  rates: Rates,
): List<Transfer>? =
  owed
    .groupBy { minOf(it.from, it.to) to maxOf(it.from, it.to) }
    .map { (pair, lines) ->
      val debts = lines.flatMap { it.debts }
      val net =
        debts.sumOf { debt ->
          val rate =
            if (debt.currency == currency) 1.0
            else purchases[debt.purchaseId]?.let { rates.of(debt.currency, it.day) } ?: return null
          val minor = convert(debt.minor, debt.currency, currency, rate)
          if (debt.from == pair.first) minor else -minor
        }
      val (from, to) = if (net < 0) pair.second to pair.first else pair
      Transfer(from, to, currency, abs(net), debts)
    }
    .sortedByDescending { it.minor }

/** The money of a trip as people settle it. */
data class Settlement(
  /** The most important one first. One entry when everything was converted. */
  val spent: List<Pair<String, Long>>,
  val owed: List<Transfer>,
  /** Currencies without a rate. While there are any, amounts stay in their own currency. */
  val unknown: List<String> = emptyList(),
  val converted: Boolean = false,
)
