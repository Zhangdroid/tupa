package one.tupa.trip

import java.text.Normalizer
import java.time.LocalDate
import java.time.LocalTime
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.pow
import kotlin.math.roundToLong
import kotlinx.serialization.Serializable
import one.tupa.time.dayOf
import one.tupa.time.daysUntil

// One line that a person wrote or said becomes a filled form. It runs on the device, so nothing is
// sent anywhere. `src/core/sentence.ts` and `Core/Sentence.swift` do the same, and all three run
// `Tests/sentences.json`.

sealed interface Draft {
  /** Something with a day, a time or a number. */
  data class Plan(val stop: StopDraft) : Draft

  /** Something to do without a day. */
  data class Idea(val stop: StopDraft) : Draft

  data class Cost(val expense: ExpenseDraft) : Draft
}

data class StopDraft(
  val title: String,
  val kind: StopKind,
  val day: LocalDate? = null,
  val time: LocalTime? = null,
  val endTime: LocalTime? = null,
  val nights: Int? = null,
  val place: String? = null,
  val number: String? = null,
  val price: Price? = null,
  val people: List<String>? = null,
  val status: StopStatus? = null,
)

data class ExpenseDraft(
  val title: String,
  val price: Price,
  val day: LocalDate? = null,
  val payer: String? = null,
  val sharedBy: List<String>? = null,
)

data class SentenceContext(
  val today: LocalDate,
  /** The days of the trip, when it has any. */
  val startDay: LocalDate? = null,
  val endDay: LocalDate? = startDay,
  val currency: String,
  /** The person who uses the app comes first. */
  val people: List<Named>,
  /** Whether 4/5 is the fifth of April. */
  val monthFirst: Boolean,
) {
  data class Named(val id: String, val name: String)
}

/** Reads one line. Everything it finds can still be changed in the form. */
fun readSentence(text: String, context: SentenceContext): Draft? {
  // 明晚 is short for 明天晚上, and 今早 for 今天早上.
  val whole =
    pattern("([今明后後昨])([早晚])(?!上|餐|饭|飯)").replace(Normalizer.normalize(text, Normalizer.Form.NFC)) {
      if (it.value == "今晚") it.value else "${it.groupValues[1]}天${it.groupValues[2]}上"
    }
  // 周五晚 is not five nights.
  val line =
    pattern("(?:[周週]|星期|[礼禮]拜)[一二三四五六日天][早晚](?!上|餐|饭|飯)")
      .replace(whole) { it.value + "上" }
      .spaced()
  if (line.isEmpty()) return null
  val reader = Reader(line)
  val paid = reader.has(words.paid)
  var kind = readKind(line)
  val number = readNumber(reader)
  if (number != null && kind != StopKind.Train) kind = number.first
  var price = readPrice(reader, context, paid)
  val who = readPeople(reader, context)
  if (price != null && reader.drop(anyOf(words.each))) {
    price = price.copy(minor = price.minor * (who.people?.size ?: context.people.size))
  }
  val nights =
    reader.take(
      "住?(${anyOf(words.numbers.keys)}|[$HAN\\d]{1,3})\\s*(?:个|個)?${anyOf(words.nights)}(?!上)"
    ) { found ->
      count(found[1]!!)?.takeIf { it in 1..99 }
    }
  if (nights != null && kind != StopKind.Flight) kind = StopKind.Stay
  val (time, endTime) = readTime(reader, late = reader.has(words.late))
  val tonight = reader.take(anyOf(words.tonight)) { context.today }
  val day = readDay(reader, context) ?: tonight
  val booked = reader.drop(anyOf(words.booked))
  val maybe = !booked && reader.drop(anyOf(words.maybe))

  val planned = time != null || nights != null || number != null || booked || maybe
  if (price != null && (paid || (!planned && (day ?: context.today) <= context.today))) {
    reader.drop(anyOf(words.paid))
    return Draft.Cost(ExpenseDraft(clean(reader.rest), price, day, who.payer, who.people))
  }
  val title = clean(reader.rest)
  val draft =
    StopDraft(
      title = title,
      kind = kind ?: StopKind.Activity,
      day = day,
      time = time,
      endTime = endTime,
      nights = nights,
      place = placeIn(title),
      number = number?.second,
      price = price,
      people = who.people?.takeIf { it.size < context.people.size },
      status = if (booked) StopStatus.Booked else if (maybe) StopStatus.Maybe else null,
    )
  val isPlan = day != null || time != null || nights != null || number != null
  return if (isPlan) Draft.Plan(draft) else Draft.Idea(draft)
}

// Words

@Serializable
private class Words(
  val today: List<String>,
  val tonight: List<String>,
  val tomorrow: List<String>,
  val dayAfter: List<String>,
  val yesterday: List<String>,
  val weekdays: List<List<String>>,
  val months: List<List<String>>,
  val morning: List<String>,
  val afternoon: List<String>,
  val evening: List<String>,
  val noon: List<String>,
  val midnight: List<String>,
  val nights: List<String>,
  val numbers: Map<String, Int>,
  val minutes: Map<String, Int>,
  val kinds: Map<String, List<String>>,
  val late: List<String>,
  val paid: List<String>,
  val maybe: List<String>,
  val booked: List<String>,
  val each: List<String>,
  val with: List<String>,
  val and: List<String>,
  val at: List<String>,
  val filler: List<String>,
  val loose: List<String>,
  val leading: List<String>,
  val currencies: Map<String, List<String>>,
)

private val words: Words by lazy { resource("words") }

/** Stands where something was understood and taken out. */
private const val GAP = "\u0001"
private const val HAN = "〇一二两兩三四五六七八九十"

private val made = ConcurrentHashMap<String, Regex>()

/** Making one takes longer than using it, and a sentence is read again with every letter. */
private fun pattern(source: String) =
  made.getOrPut(source) { Regex(source, RegexOption.IGNORE_CASE) }

private val latin = Regex("[\\p{IsLatin}\\p{N}]")

private fun isLatin(letter: Char) = latin.matches(letter.toString())

private fun longestFirst(list: Collection<String>) =
  list.sortedWith(compareByDescending<String> { it.length }.thenBy { it })

private fun String.spaced() =
  split(Regex("[\\s\\p{Z}]+")).filter { it.isNotEmpty() }.joinToString(" ")

/** Any of these words. A word in Latin letters stands alone, others can touch their neighbors. */
private fun anyOf(list: Collection<String>) =
  longestFirst(list).joinToString("|", "(?:", ")") {
    val before = if (isLatin(it.first())) "(?<!\\p{L})" else ""
    before + Regex.escape(it) + if (isLatin(it.last())) "(?!\\p{L})" else ""
  }

/** 7, 七 or 二十三, also `three`. */
private fun count(text: String): Int? {
  text.toIntOrNull()?.let { return it }
  words.numbers[text.lowercase()]?.let { return it }
  fun digit(one: String): Int? =
    one.singleOrNull()?.let { "〇一二三四五六七八九".indexOf(if (it in "两兩") '二' else it) }?.takeIf { it >= 0 }
  val parts = text.split('十')
  if (parts.size == 1) return digit(text)
  if (parts.size != 2) return null
  return (if (parts[0].isEmpty()) 1 else digit(parts[0]) ?: 0) * 10 + (digit(parts[1]) ?: 0)
}

/** What the brackets of a pattern hold. Null where one is not part of the match. */
private class Groups(private val match: MatchResult) {
  operator fun get(index: Int): String? = match.groups[index]?.value
}

private class Reader(var rest: String) {
  /** Takes the first match out, if [use] can make sense of it. */
  fun <T : Any> take(source: String, use: (Groups) -> T?): T? {
    for (match in pattern(source).findAll(rest)) {
      val value = use(Groups(match)) ?: continue
      rest = rest.replaceRange(match.range, GAP)
      return value
    }
    return null
  }

  fun drop(source: String) = take(source) { true } ?: false

  fun has(list: List<String>) = pattern(anyOf(list)).containsMatchIn(rest)
}

/** The number of a flight or a train. */
private fun readNumber(reader: Reader): Pair<StopKind, String>? =
  // Chinese leaves no space around it.
  reader.take(
    "(?<![\\p{IsLatin}\\p{N}])([A-Z][A-Z\\d]|\\d[A-Z])(\\s?)(\\d{1,4})(?![\\p{IsLatin}\\p{N}:次])"
  ) {
    val carrier = it[1]!!
    val digits = it[3]!!
    val name = carrier.uppercase()
    // The search ignores case. Small letters are only a flight when nothing else looks like it.
    val small = it[2]!!.isEmpty() && digits.length > 2 && carrier.all(Char::isLowerCase)
    if ((name == carrier || small) && name !in noCarriers) StopKind.Flight to "$name $digits"
    else null
  }
    ?: reader.take("(?<![\\p{L}\\p{N}])([GDCZTK]\\d{1,4})(?=次|[^\\p{L}\\p{N}]|$)次?") {
      if (it[1]!!.first().isUpperCase()) StopKind.Train to it[1]!! else null
    }

private val noCarriers = setOf("AM", "PM", "ON", "AT", "IN", "TO", "NO", "US", "RM", "HK", "NT")

// Days and times

/** The date of a day and month nearest to the trip, or the next one. */
private fun dated(month: Int?, date: Int?, context: SentenceContext): LocalDate? {
  if (month == null || date == null) return null
  val from = context.startDay ?: context.today
  return listOf(from.year, from.year + 1)
    .mapNotNull { runCatching { LocalDate.of(it, month, date) }.getOrNull() }
    .firstOrNull { it >= from.minusDays(31) }
}

/** A day of the trip that fits, or else the next one from today. */
private fun nextDay(context: SentenceContext, fits: (LocalDate) -> Boolean): LocalDate? {
  val from = maxOf(context.startDay ?: context.today, context.today)
  (0L until 366).firstOrNull { fits(from.plusDays(it)) }?.let { return from.plusDays(it) }
  // The trip is on, and the day is over.
  val start = context.startDay ?: return null
  val length = start.daysUntil(context.endDay ?: return null)
  return (0L..maxOf(0, length)).map(start::plusDays).firstOrNull(fits)
}

private fun readDay(reader: Reader, context: SentenceContext): LocalDate? {
  val month = "(" + words.months.joinToString("|") { anyOf(it) } + ")\\.?"
  fun position(text: String, lists: List<List<String>>) =
    lists.indexOfFirst { pattern(anyOf(it)).containsMatchIn(text) }.takeIf { it >= 0 }
  fun monthOf(text: String) = position(text, words.months)?.plus(1)
  val ending = "(?:st|nd|rd|th|\\.|er)?"
  val today = context.today
  reader
    .take("(\\d{4})-(\\d{1,2})-(\\d{1,2})") {
      dayOf("${it[1]}-${it[2]!!.padStart(2, '0')}-${it[3]!!.padStart(2, '0')}")
    }
    ?.let { return it }
  reader
    .take("([$HAN\\d]{1,3})\\s*[月월]\\s*([$HAN\\d]{1,3})\\s*[日号號일]?") {
      dated(count(it[1]!!), count(it[2]!!), context)
    }
    ?.let { return it }
  reader
    .take("$month\\s+(\\d{1,2})$ending(?![\\d:])") {
      dated(monthOf(it[1]!!), it[2]!!.toInt(), context)
    }
    ?.let { return it }
  reader
    .take("(\\d{1,2})$ending\\s+(?:of\\s+|de\\s+)?$month") {
      dated(monthOf(it[2]!!), it[1]!!.toInt(), context)
    }
    ?.let { return it }
  reader
    .take("(?<![\\d/])(\\d{1,2})/(\\d{1,2})(?![\\d/])") {
      val (a, b) = it[1]!!.toInt() to it[2]!!.toInt()
      if (context.monthFirst) dated(a, b, context) else dated(b, a, context)
    }
    ?.let { return it }
  reader
    .take(
      "(?<!\\p{L})(?:day|tag|jour|día)\\s*(\\d{1,2})(?!\\d)|第\\s*([$HAN\\d]{1,3})\\s*[天日]|(\\d{1,2})일차"
    ) {
      val nth = (it[1] ?: it[2] ?: it[3])?.let(::count)?.takeIf { nth -> nth > 0 }
      nth?.let { context.startDay?.plusDays(nth - 1L) }
    }
    ?.let { return it }
  for ((names, days) in
    listOf(words.dayAfter to 2L, words.tomorrow to 1L, words.today to 0L, words.yesterday to -1L)) {
    if (reader.drop(anyOf(names))) return today.plusDays(days)
  }
  val weekdays = words.weekdays.joinToString("|") { anyOf(it) }
  reader
    .take("(?:(?<!\\p{L})(?:this|next)\\s+|这|這|下)?($weekdays)") {
      // The list begins with Sunday.
      val weekday = position(it[1]!!, words.weekdays)
      nextDay(context) { day -> day.dayOfWeek.value % 7 == weekday }
    }
    ?.let { return it }
  return reader.take(
    "([$HAN\\d]{1,3})\\s*[日号號](?!元|円)|(?:(?<!\\p{L})the\\s+)?(\\d{1,2})(?:st|nd|rd|th)(?!\\p{L})"
  ) {
    val date = (it[1] ?: it[2])?.let(::count)?.takeIf { date -> date in 1..31 }
    date?.let { nextDay(context) { day -> day.dayOfMonth == date } }
  }
}

private fun readTime(reader: Reader, late: Boolean): Pair<LocalTime?, LocalTime?> {
  val to = "\\s*(?:-|–|—|~|～|to|until|till|到|至|から|bis|à|a|부터)\\s*"
  // "tonight" says the part of the day, and its day was not read yet.
  val morning = reader.has(words.morning)
  val past = !morning && reader.has(words.afternoon + words.evening + words.tonight)
  fun at(hours: Int?, minutes: Int? = 0, half: String? = null): LocalTime? {
    if (hours == null || minutes == null || hours > 24 || minutes !in 0..59) return null
    var hour = if (hours == 24) 0 else hours
    val mark = half?.first()?.lowercaseChar()
    if (mark == 'p' && hour < 12) hour += 12
    if (mark == 'a' && hour == 12) hour = 0
    // Nobody has dinner at seven in the morning.
    if (mark == null && hour < 12 && (past || (!morning && late && hour > 0))) hour += 12
    return LocalTime.of(hour, minutes)
  }
  val mark = "(a\\.?m\\.?|p\\.?m\\.?)"
  val half = "$mark(?!\\p{L})"
  val clock = "(\\d{1,2})[:：](\\d{2})"
  val range =
    reader.take("(?<!\\d)$clock\\s*$mark?$to$clock(?:\\s*$half)?") {
      val start = at(it[1]?.toInt(), it[2]?.toInt(), it[3] ?: it[6])
      val end = at(it[4]?.toInt(), it[5]?.toInt(), it[6])
      if (start == null || end == null) null else start to end
    }
      ?: reader.take("(?<!\\d)(\\d{1,2})$to(\\d{1,2})\\s*$half") {
        // From 11 to 1 PM begins before noon.
        val (from, until) = it[1]!!.toInt() to it[2]!!.toInt()
        val start = at(from, 0, if (from > until && from != 12) "a" else it[3])
        val end = at(until, 0, it[3])
        if (start == null || end == null) null else start to end
      }
  if (range == null) {
    val time = reader.oneTime(half, clock, ::at) ?: return null to null
    val until =
      if (reader.drop("$GAP$to(?=[$HAN\\d])")) reader.oneTime(half, clock, ::at) else null
    reader.dropParts()
    return time to until
  }
  reader.dropParts()
  return range
}

/** A bare "evening" belongs to the name of the plan when no time goes with it. */
private fun Reader.dropParts() {
  for (names in listOf(words.morning, words.afternoon, words.evening)) drop(anyOf(names))
}

private fun Reader.oneTime(
  half: String,
  clock: String,
  at: (hours: Int?, minutes: Int?, half: String?) -> LocalTime?,
): LocalTime? {
  val named = anyOf(words.numbers.keys)
  val hour = "(\\d{1,2}|$named)"
  // What may follow an hour in words. "Dinner at Four Seasons" names no time.
  val days = words.today + words.tomorrow + words.dayAfter + words.tonight
  val parts = words.morning + words.afternoon + words.evening
  val next = listOf("on", "for", "am", "le", "el") + days + parts + words.with + words.weekdays.flatten()
  val after = "(?=\\s*(?:$|[$GAP,.;]|${anyOf(next)}))"
  /** Minutes before or after a full hour. */
  fun around(hours: String, minutes: Int, half: String? = null): LocalTime? {
    val total = (count(hours) ?: return null) * 60 + minutes
    return at(if (total / 60 == 0) 12 else total / 60, (total + 60) % 60, half)
  }
  // Half past seven, viertel nach acht
  take("(${anyOf(words.minutes.keys)})\\s+$hour(?:\\s*$half)?") {
      words.minutes[it[1]!!.lowercase()]?.let { minutes -> around(it[2]!!, minutes, it[3]) }
    }
    ?.let { return it }
  // Sept heures et demie, las siete y media
  take(
      "(?:$hour\\s*heures?|(?<!\\p{L})(?:a\\s+las?|las)\\s+$hour)" +
        "(?:\\s+(et demie|y media)|\\s+(et quart|y cuarto)|\\s+(moins le quart|menos cuarto)|\\s*(\\d{2})(?!\\d))?$after"
    ) {
      val minutes = if (it[3] != null) 30 else if (it[4] != null) 15 else if (it[5] != null) -15 else null
      around((it[1] ?: it[2])!!, minutes ?: (it[6] ?: "0").toInt())
    }
    ?.let { return it }
  // Ten o'clock, neun Uhr
  take(
      "$hour\\s*(?:o['’]clock(?:\\s*$half)?|uhr(?!\\p{L})(?:\\s*(\\d{2})(?![\\d.,%]|\\s*[$€£¥\\p{L}]))?)"
    ) {
      around(it[1]!!, (it[3] ?: "0").toInt(), it[2])
    }
    ?.let { return it }
  take("(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\s+$half") {
      around(it[1]!!, 0, it[2])
    }
    ?.let { return it }
  take("(?<!\\p{L})(?:at|um)\\s+(?!once?\\b)($named)$after") { around(it[1]!!, 0) }
    ?.let { return it }
  take("(?<!\\d)$clock(?:\\s*$half|\\s*uhr(?!\\p{L}))?(?!\\d)") {
      at(it[1]?.toInt(), it[2]?.toInt(), it[3])
    }
    ?.let { return it }
  take("(?<!\\d)(\\d{1,2})\\s*$half") { at(it[1]?.toInt(), 0, it[2]) }?.let { return it }
  take("([$HAN\\d]{1,3})\\s*[点點時时시](?:\\s*(半|반|一刻|三刻|[$HAN\\d]{1,3})\\s*[分분]?)?(?:钟|鐘)?") {
      val minutes =
        when (val text = it[2]) {
          null -> 0
          "半", "반" -> 30
          "一刻" -> 15
          "三刻" -> 45
          else -> count(text)
        }
      at(count(it[1]!!), minutes, null)
    }
    ?.let { return it }
  // 19h30 and 19 Uhr
  take("(?<!\\d)(\\d{1,2})\\s*(?:h\\s*(\\d{2})?|uhr)(?!\\p{L})") {
      at(it[1]?.toInt(), (it[2] ?: "0").toInt(), null)
    }
    ?.let { return it }
  if (drop(anyOf(words.noon))) return LocalTime.NOON
  if (drop(anyOf(words.midnight))) return LocalTime.MIDNIGHT
  return take("(?<!\\p{L})(?:at|um|à|a las?)\\s+(\\d{1,2})(?![\\d\\p{L}.,%]|\\s*[$€£¥])") {
    at(it[1]?.toInt(), 0, null)
  }
}

// Money, people and the rest

private val dollars = setOf("USD", "AUD", "CAD", "NZD", "SGD", "HKD", "TWD", "MXN")

private fun currencyOf(mark: String, own: String): String {
  val text = mark.lowercase()
  return when {
    text == "$" -> if (own in dollars) own else "USD"
    text == "¥" || text == "￥" -> if (own == "JPY") own else "CNY"
    text in setOf("元", "块", "塊", "块钱", "塊錢") && (own == "TWD" || own == "HKD") -> own
    else ->
      words.currencies.entries.firstOrNull { (_, names) -> names.any { it.lowercase() == text } }?.key
        ?: own
  }
}

private fun readPrice(reader: Reader, context: SentenceContext, paid: Boolean): Price? {
  val names = words.currencies.values.flatten()
  val amount = "(\\d[\\d.,’']*)\\s*(万|萬|千|만|천|k(?!\\p{L}))?"
  val signs = names.filter { !isLatin(it.last()) && !it.last().isLetter() } + listOf("$", "¥", "￥")
  val front = longestFirst(signs).joinToString("|", "(", ")") { Regex.escape(it) }
  fun read(number: String, scale: String?, currency: String): Price? {
    val text = if (number.last() in ".,’'") number.dropLast(1) else number
    val times = if (scale == null) 1 else if (scale in "万萬만") 10_000 else 1000
    parseAmount(text, currency)?.let { return Price(it * times, currency) }
    // 1.5万円 has decimals that the currency itself does not have.
    if (scale == null) return null
    val value = text.replace(',', '.').toDoubleOrNull()?.takeIf { it > 0 && it < 1e9 } ?: return null
    return Price((value * times * 10.0.pow(fractionDigits(currency))).roundToLong(), currency)
  }
  return reader.take("$front\\s*$amount") {
    read(it[2]!!, it[3], currencyOf(it[1]!!, context.currency))
  }
    ?: reader.take("(?<![\\d:])$amount\\s*(${anyOf(names + listOf("$", "¥"))})") {
      read(it[1]!!, it[2], currencyOf(it[3]!!, context.currency))
    }
    ?: if (paid) {
      reader.take("(?<![\\d:])$amount(?![\\d:])") { read(it[1]!!, it[2], context.currency) }
    } else null
}

private fun readKind(text: String): StopKind? =
  words.kinds.entries
    .mapNotNull { (name, list) -> pattern(anyOf(list)).find(text)?.let { it.range.first to name } }
    .minByOrNull { it.first }
    ?.let { StopKind.of(it.second) }

private class Who(val payer: String? = null, val people: List<String>? = null)

/** Whom the sentence names, and who paid. */
private fun readPeople(reader: Reader, context: SentenceContext): Who {
  val named = context.people.drop(1).filter { it.name.isNotEmpty() && reader.has(listOf(it.name)) }
  val me = context.people.firstOrNull()
  if (me == null || named.isEmpty()) return Who()
  val all = anyOf(named.map { it.name })
  val payer =
    named.firstOrNull {
      pattern("${anyOf(listOf(it.name))}\\s*(?:has\\s+|hat\\s+|a\\s+)?${anyOf(words.paid)}")
        .containsMatchIn(reader.rest)
    }
  if (payer != null) reader.drop(anyOf(listOf(payer.name)))
  val together =
    reader.drop(
      "(?:${anyOf(words.with)}\\s*)$all(?:\\s*${anyOf(words.and)}\\s*$all)*(?:\\s*(?:一起|と一緒に))?" +
        "|$all(?:と一緒に|と|랑|하고|와|과)"
    )
  val going = named.filter { it.id != payer?.id || named.size == 1 }
  val people = if (together && going.isNotEmpty()) listOf(me.id) + going.map { it.id } else null
  return Who(payer?.id, people)
}

private const val CJK = "[\\p{IsHan}\\p{IsHiragana}\\p{IsKatakana}\\p{IsHangul}]"

private fun clean(text: String): String {
  val loose = anyOf(words.loose)
  val steps =
    listOf(
      "^[\\s$GAP]*(?:${anyOf(words.filler)})" to "",
      "^[\\s$GAP]*$GAP\\s*${anyOf(words.leading)}\\s*" to "",
      // A word such as "at" or "on" that led to something that is gone.
      "(?:^|[\\s$GAP])$loose\\s*(?=$GAP|$)" to GAP,
      "(?<=$CJK)$loose(?=$GAP)" to "",
      "$GAP\\s*(?:的|に|で|の|に|へ|에|을|를|，|,|、)\\s*" to GAP,
    )
  var title = text.trim()
  do {
    val before = title
    for ((source, with) in steps) title = pattern(source).replace(title) { with }
    title =
      pattern("^[\\s$GAP\\p{P}]+|[\\s$GAP\\p{P}]+$").replace(title) {
        // Brackets and quotes belong to the name.
        if (it.value.any { sign -> sign in ")）」』”\"!?！？" }) it.value.replace(GAP, "").trim()
        else ""
      }
  } while (before != title)
  return pattern("($CJK)\\s*$GAP\\s*(?=$CJK)")
    .replace(title) { it.groupValues[1] }
    .replace(GAP, " ")
    .spaced()
    .replaceFirstChar(Char::uppercase)
}

private val chinesePlace = Regex("在(.{2,}?)(?:吃|喝|看|逛|玩|见|走|住|买|拍照|散步|集合|$)")

/** "Dinner at Nishiki" names its place. The words after "at" begin with a capital letter. */
private fun placeIn(title: String): String? =
  Regex("${anyOf(words.at)}\\s+(\\p{Lu}.*)$").find(title)?.groupValues?.get(1)
    ?: chinesePlace.find(title)?.groupValues?.get(1)
