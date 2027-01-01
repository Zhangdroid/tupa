package one.tupa.trip

import java.text.Normalizer
import java.time.LocalDate
import java.time.LocalTime
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.pow
import kotlin.math.roundToLong
import kotlinx.serialization.Serializable
import one.tupa.time.calendarDay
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

  /** Something for the list, such as what to buy. */
  data class Task(val title: String) : Draft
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
  /** The number of the booking. */
  val code: String? = null,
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
  /** Someone said already that this is an expense, so a number needs no currency to be its price. */
  val spends: Boolean = false,
  /** What time it is there, where no day means today. At one in the afternoon 凌晨1点 is still to come. */
  val clock: LocalTime? = null,
) {
  data class Named(val id: String, val name: String)
}

/**
 * Says in other words what the rest would not understand: 大后天 is in three days, 半夜12点 is 0:00,
 * AA splits a bill, and a taxi for 1200 has a price.
 */
private fun rewrite(text: String) =
  words.rewrites.fold(text) { line, (said, meant) -> pattern(said).replace(line, meant) }

/** Reads one line. Everything it finds can still be changed in the form. */
fun readSentence(text: String, context: SentenceContext): Draft? {
  // 明晚 is short for 明天晚上, and 今早 for 今天早上.
  val whole =
    pattern("([今明后後昨])([早晚])(?!上|餐|饭|飯)").replace(Normalizer.normalize(text, Normalizer.Form.NFC)) {
      if (it.value == "今晚") it.value else "${it.groupValues[1]}天${it.groupValues[2]}上"
    }
  // 周五晚 is not five nights.
  val everything =
    pattern("(?:[周週]|星期|[礼禮]拜)[一二三四五六日天][早晚](?!上|餐|饭|飯)")
      .replace(whole) { it.value + "上" }
      .spaced()
  // 小米付 is short for 小米付的.
  val paying = pattern("(?<![已支豆])付(?=$|[\\s，。,.])").replace(everything) { "付的" }
  val told = rewrite(paying)
  // "Remind me to" is no part of what there is to do.
  val written = pattern("^${anyOf(words.task)}[\\s:：,，]*(?=.)").replace(told, "")
  if (written.isEmpty()) return null
  val line = writeDates(writeAmounts(written))
  val reader = Reader(line)
  val paid = reader.has(words.paid)
  var kind = readKind(line)
  // What was paid already is an expense, and that has no place for a code.
  val code = if (paid) null else readCode(reader)
  val number = readNumber(reader)
  if (number != null && kind != StopKind.Train) kind = number.first
  val total = reader.has(words.total)
  var price = readPrice(reader, context, paid)
  val who = readPeople(reader, context, priced = price != null)
  if (price != null && reader.drop(anyOf(words.each))) {
    price = price.copy(minor = price.minor * (who.people?.size ?: context.people.size))
  }
  val perNight = anyOf(words.perNight)
  val nightly = price != null && reader.drop("$perNight\\s*$GAP|$GAP\\s*$perNight")
  var nights =
    reader.take(
      "住?(${anyOf(words.numbers.keys)}|[$HAN\\d]{1,3})\\s*(?:个|個)?${anyOf(words.nights)}(?!上)"
    ) { found ->
      count(found[1]!!)?.takeIf { it in 1..99 }
    }
  if (nights != null && kind != StopKind.Flight) kind = StopKind.Stay
  val moves = kind in journeys
  val ending =
    if (kind == StopKind.Stay) readEnding(reader, context, words.checkOut, stays = true)
    else if (moves) readEnding(reader, context, words.arrive, stays = false)
    else null
  val tripDay = readTripDay(reader, context)
  val holiday = readHoliday(reader, context)
  val (time, until) =
    readTime(reader, late = reader.has(words.late) || holiday?.isNight == true, early = moves)
  // Where clocks count to 24, an earlier arrival is on the next day.
  val whole24 = pattern("(?<!\\d)(?:1[3-9]|2[0-3])[:：]").containsMatchIn(line)
  val ended = ending?.time
  val endTime =
    until ?: if (time != null && ended != null && moves && !whole24) afterNoon(time, ended) else ended
  if (time != null && moves) {
    val leaves = anyOf(words.depart)
    reader.drop("$leaves(?=\\s*(?:at\\s+)?$GAP)|(?<=$GAP\\s{0,2})$leaves")
  }
  val tonight = reader.take(anyOf(words.tonight)) { context.today }
  val isOver = time != null && context.clock != null && time.hour < 5 && time < context.clock
  val soon = if (isOver) context.today.plusDays(1) else null
  val day = tripDay ?: readDay(reader, context) ?: tonight ?: holiday?.day ?: soon
  val stayed = day?.let { nightsTo(it, ending?.day) ?: readNights(reader, context, it) }
  if (kind == StopKind.Stay) {
    nights = nights ?: stayed
    if (time == null) reader.drop(anyOf(words.evening))
  }
  if (price != null && nights != null && nightly) price = price.copy(minor = price.minor * nights)
  val booked = reader.drop(anyOf(words.booked)) || code != null
  // 去 stays, because it says where.
  val wish = (reader.drop("想(?=去)") || reader.drop(anyOf(words.wish))) && day == null
  val maybe = !booked && (reader.drop(anyOf(words.maybe)) || wish)
  if (maybe) reader.dropAll(words.maybe)

  val asked = written != told
  val errand = pattern("^${anyOf(words.errand)}.").containsMatchIn(written)
  val plain =
    price == null && day == null && nights == null && number == null && !booked && !maybe
  if (time == null && (asked || (errand && plain))) {
    return Draft.Task(written.replaceFirstChar(Char::uppercase))
  }

  val planned = time != null || nights != null || number != null || booked || maybe
  if (price != null && (paid || (!planned && (day ?: context.today) <= context.today))) {
    reader.dropAll(words.paid + if (total) words.total else emptyList())
    // 三个人 and "for the three of us" mean everyone.
    reader.take(
      "(?:for\\s+)?(?:all\\s+|the\\s+)?(${anyOf(words.numbers.keys)}|[$HAN\\d]{1,3})\\s*(?:of us|people|[个個]?人)"
    ) {
      if (count(it[1]!!) == context.people.size) true else null
    }
    return Draft.Cost(ExpenseDraft(clean(reader.rest), price, day, who.payer, who.people))
  }
  // The nights say that it is a stay, so its name is enough.
  if (nights != null) {
    val named = reader.rest.replaceFirst(pattern("${anyOf(words.checkIn)}\\s*"), GAP)
    if (clean(named).isNotEmpty()) reader.rest = named
  }
  val said = clean(reader.rest)
  // 住大阪 stands under a night, where 住在 is written already.
  val lodging = if (kind == StopKind.Stay) Regex("^入?住在?(\\p{IsHan}{2,}.*)$").find(said) else null
  val title = lodging?.groupValues?.get(1) ?: said
  val draft =
    StopDraft(
      title = title,
      kind = kind ?: StopKind.Activity,
      day = day,
      time = time,
      endTime = endTime,
      nights = nights,
      place = placeIn(said, kind) ?: if (moves) null else goalIn(reader.rest),
      number = number?.second,
      code = code,
      price = price,
      people = who.people?.takeIf { it.size < context.people.size },
      status = if (booked) StopStatus.Booked else if (maybe) StopStatus.Maybe else null,
    )
  val isPlan = day != null || time != null || nights != null || number != null
  return if (isPlan) Draft.Plan(draft) else Draft.Idea(draft)
}

// Words

@Serializable
internal class Words(
  /** What some words mean in others that are understood, as patterns. */
  val rewrites: List<List<String>>,
  /** What someone looks for who wants everything of one kind. */
  val looked: Map<String, List<String>>,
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
  val code: List<String>,
  val each: List<String>,
  val perNight: List<String>,
  val with: List<String>,
  val and: List<String>,
  val at: List<String>,
  val filler: List<String>,
  val loose: List<String>,
  val leading: List<String>,
  val wish: List<String>,
  val midday: List<String>,
  val around: List<String>,
  val total: List<String>,
  val nearStay: List<String>,
  val firstDay: List<String>,
  val lastDay: List<String>,
  val notHoliday: List<String>,
  val ordinals: Map<String, Int>,
  val spoken: Map<String, Int>,
  val holidays: Map<String, List<String>>,
  val refund: List<String>,
  val journey: List<String>,
  val journeyOf: List<String>,
  val days: List<String>,
  val task: List<String>,
  val errand: List<String>,
  val treat: List<String>,
  val mine: List<String>,
  val paidBy: List<String>,
  val me: List<String>,
  val checkIn: List<String>,
  val checkOut: List<String>,
  val depart: List<String>,
  val arrive: List<String>,
  /** With # for the number of days. */
  val soon: List<String>,
  val soonWeeks: List<String>,
  val shortDays: List<List<String>>,
  val currencies: Map<String, List<String>>,
)

internal val words: Words by lazy { resource("words") }

/** Stands where something was understood and taken out. */
private const val GAP = "\u0001"
private const val HAN = "〇一二两兩三四五六七八九十"

private val made = ConcurrentHashMap<String, Regex>()

/** Making one takes longer than using it, and a sentence is read again with every letter. */
internal fun pattern(source: String) =
  made.getOrPut(source) { Regex(source, RegexOption.IGNORE_CASE) }

private val latin = Regex("[\\p{IsLatin}\\p{N}]")

private fun isLatin(letter: Char) = latin.matches(letter.toString())

private fun longestFirst(list: Collection<String>) =
  list.sortedWith(compareByDescending<String> { it.length }.thenBy { it })

private fun String.spaced() =
  split(Regex("[\\s\\p{Z}]+")).filter { it.isNotEmpty() }.joinToString(" ")

/** Any of these words. A word in Latin letters stands alone, others can touch their neighbors. */
internal fun anyOf(list: Collection<String>) =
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

private const val AMOUNT = "〇零一二两兩三四五六七八九十百千万萬"

/** 八十五, 二百一十六 or 一百五, which is 150. */
private fun amountOf(text: String): Int {
  var total = 0
  var digit = 0
  var unit = 1
  for (one in text) {
    when (one) {
      '万',
      '萬' -> {
        total = maxOf(total + digit, 1) * 10_000
        digit = 0
        unit = 10_000
      }
      '十',
      '百',
      '千' -> {
        unit = if (one == '十') 10 else if (one == '百') 100 else 1000
        total += maxOf(digit, 1) * unit
        digit = 0
      }
      else -> {
        digit = if (one == '零') 0 else count(one.toString()) ?: 0
        if (digit == 0) unit = 1
      }
    }
  }
  return total + if (unit >= 100) digit * unit / 10 else digit
}

/** Amounts that were spoken become digits: 三十二块五, eighty five dollars. */
private fun writeAmounts(line: String): String {
  val names = words.currencies.values.flatten()
  val others = names.filter { !isLatin(it.last()) && it.last().isLetter() }
  val yuan =
    pattern(
        "(?<![\\d.,])([$AMOUNT]{1,9})\\s*(${anyOf(others)})(?:(半|[一二三四五六七八九])[毛角]?(?!\\p{IsHan}))?(\\p{IsHan})?"
      )
      .replace(line) {
        val found = Groups(it)
        val value = amountOf(found[1]!!)
        val name = found[2]!!
        val tenth = found[3]
        // 一块 also means together, and 三块 counts pieces.
        val pieces = name in setOf("块", "塊") && value < 10 && tenth == null
        if (value == 0 || (pieces && found[4] != null)) return@replace it.value
        val cents = tenth?.let { one -> ".${if (one == "半") 5 else count(one)}" }.orEmpty()
        "$value$cents$name${found[4].orEmpty()}"
      }
  val paid =
    pattern("(${anyOf(words.paid + words.total)})\\s*([$AMOUNT]{2,9})(?=$|[\\s，。,.])")
      .replace(yuan) { it.groupValues[1] + amountOf(it.groupValues[2]) }
  val parts = anyOf(words.spoken.keys + listOf("hundred", "thousand", "and", "a"))
  val named = names.filter { it != "won" && Regex("[a-z]{3,}").matches(it) }
  return pattern("((?:$parts[\\s-]+)+)(${anyOf(named)})").replace(paid) {
    var total = 0
    var value = 0
    for (word in it.groupValues[1].lowercase().split(Regex("[\\s-]+"))) {
      when (word) {
        "hundred" -> value = maxOf(value, 1) * 100
        "thousand" -> {
          total += maxOf(value, 1) * 1000
          value = 0
        }
        else -> value += words.spoken[word] ?: 0
      }
    }
    if (total + value > 0) "${total + value} ${it.groupValues[2]}" else it.value
  }
}

/** "27-30 Dec" says the month once. Each day gets it, so that both can be read. */
private fun writeDates(line: String): String {
  val month = "(${words.months.joinToString("|") { anyOf(it) }})\\.?"
  val date = "(\\d{1,2}(?:st|nd|rd|th|\\.)?)"
  val digits = "([$HAN\\d]{1,3})"
  val before =
    pattern("(?<![\\d:./-])$date$TO$date\\s+(?:of\\s+|de\\s+)?$month").replace(line) {
      val (first, last, name) = it.destructured
      "$first $name - $last $name"
    }
  val after =
    pattern("$month\\s+$date$TO$date(?![\\d:]|\\s*[ap]\\.?m|\\s+$month)").replace(before) {
      val (name, first, last) = it.destructured
      "$name $first - $name $last"
    }
  return pattern("($digits\\s*月\\s*)?(?<!第|\\d)$digits$TO$digits\\s*([日号號])(?!元|円)").replace(after) {
    val (name, _, first, last, day) = it.destructured
    "$name$first$day - $name$last$day"
  }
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

  fun dropAll(list: List<String>) {
    while (drop(anyOf(list))) Unit
  }

  fun has(list: List<String>) = pattern(anyOf(list)).containsMatchIn(rest)
}

/** "Code 88123" and "ref KX-88" name a booking. The code for a door is something else. */
private fun readCode(reader: Reader): String? =
  reader.take(
    "(?<!(?:door|gate|entry|access|area|zip|postal|qr|pin|dress|promo|wifi|wi-fi)\\s)${anyOf(words.code)}" +
      "\\s*(?:(?:number|no|nr|is|ist|est|es)(?!\\p{L})|是|为|為|は)?[\\s.:：#]*" +
      "([A-Z\\d][A-Z\\d-]{3,15})(?![A-Z\\d:-]|[.,]\\d)"
  ) {
    val code = it[1]!!
    val isCode = code.any(Char::isDigit) || (code.length > 4 && code.all { one -> one in 'A'..'Z' })
    code.takeIf { isCode && !pattern("^\\d{4}-\\d+-\\d+$").containsMatchIn(code) }
  }

/** The number of a flight or a train. */
private fun readNumber(reader: Reader): Pair<StopKind, String>? =
  // Chinese leaves no space around it.
  reader.take(
    "(?<![\\p{IsLatin}\\p{N}])(?![GDCZTK]\\d{1,4}(?:次|高铁|高鐵|动车|動車|火车|火車))([A-Z][A-Z\\d]|\\d[A-Z])(\\s?)(\\d{1,4})(?![\\p{IsLatin}\\p{N}:次])"
  ) {
    val carrier = it[1]!!
    val digits = it[3]!!
    val name = carrier.uppercase()
    // The search ignores case. Small letters are only a flight when nothing else looks like it.
    val small = it[2]!!.isEmpty() && digits.length > 2 && carrier.all(Char::isLowerCase)
    if ((name == carrier || small) && name !in noCarriers) StopKind.Flight to "$name $digits"
    else null
  }
    ?: reader.take("(?<![\\p{IsLatin}\\p{N}])([GDCZTK]\\d{1,4})(?=次|高铁|高鐵|动车|動車|火车|火車|[^\\p{L}\\p{N}]|$)次?") {
      if (it[1]!!.first().isUpperCase()) StopKind.Train to it[1]!! else null
    }

private val noCarriers = setOf("AM", "PM", "ON", "AT", "IN", "TO", "NO", "US", "RM", "HK", "NT")

// Days and times

/** The date of a day and month nearest to the trip, or the next one. */
private fun dated(month: Int?, date: Int?, context: SentenceContext): LocalDate? {
  if (month == null || date == null) return null
  val from = context.startDay ?: context.today
  return listOf(from.year, from.year + 1)
    .mapNotNull { calendarDay(it, month, date) }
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

/** The second day, our last evening, the day we arrive. */
private fun readTripDay(reader: Reader, context: SentenceContext): LocalDate? {
  fun nth(count: Int) =
    if (count == 0) context.endDay else context.startDay?.plusDays(count - 1L)
  val trip =
    "(?:\\s+(?:of|der|du|del)\\s+(?:(?:the|our|my|this)\\s+)?(?:trip|vacation|holiday|reise|voyage|viaje))?"
  val names = "(?<!\\p{L})(?:day|tag|jour|día|날)"
  val part = "(?:morning|afternoon|evening|night|abend|morgen|soir|matin|noche|tarde)(?!\\p{L})"
  return reader.take(
    "(?<!\\p{L})(?:(on|am)\\s+)?((?:the|our|my|le|el)\\s+)?(${anyOf(words.ordinals.keys)})\\s+(?:($names)(?!\\p{L})$trip|(?=$part))"
  ) {
    val value = words.ordinals[it[3]!!.lowercase()] ?: return@take null
    // "Last night" is over.
    val sure = value > 0 || it[4] != null || it[2] != null || it[1]?.lowercase() == "am"
    if (sure) nth(value) else null
  }
    ?: reader.take(
      "$names\\s*(\\d{1,2}(?![\\d:])|${anyOf(words.numbers.keys)})$trip|(?:[这這]次)?(?:(?:旅行|旅程|行程)[中的]*)?第\\s*([$HAN\\d]{1,3})\\s*[天日]|([$HAN\\d]{1,3})日目|(\\d{1,2})일차"
    ) {
      (it[1] ?: it[2] ?: it[3] ?: it[4])?.let(::count)?.takeIf { count -> count > 0 }?.let(::nth)
    }
    ?: reader.take(anyOf(words.firstDay)) { context.startDay }
    ?: reader.take(anyOf(words.lastDay)) { context.endDay }
}

private class Holiday(val day: LocalDate, val isNight: Boolean)

/** Christmas Eve. "Christmas dinner" keeps its name, and a Christmas market can be any day. */
private fun readHoliday(reader: Reader, context: SentenceContext): Holiday? {
  val name =
    "(${anyOf(words.holidays.values.flatten())})(?!\\s*${anyOf(words.notHoliday)})"
  fun read(text: String): Holiday? {
    val date = words.holidays.entries.firstOrNull { text.lowercase() in it.value }?.key
    val (month, day) = date?.split("-")?.map(String::toInt) ?: return null
    return dated(month, day, context)?.let { Holiday(it, isNight = '夜' in text) }
  }
  return reader.take(
    "(?<!\\p{L})(?:on|an|at|zu|à|en|for)\\s+$name|$name(?=\\s*(?:$|[$GAP,.;]))"
  ) {
    read((it[1] ?: it[2])!!)
  }
    ?: reader.take(name) { if (isLatin(it[1]!!.last())) null else read(it[1]!!) }
    ?: pattern(name).find(reader.rest)?.let { read(it.groupValues[1]) }
}

/** "From the 24th to the 28th" and "Saturday and Sunday night" say how many nights. */
private fun readNights(reader: Reader, context: SentenceContext, day: LocalDate): Int? {
  val found =
    pattern("$GAP(?:\\s*(${anyOf(words.and)})\\s*|$TO)").find(reader.rest) ?: return null
  val after = Reader(pattern("^the\\s+").replace(reader.rest.substring(found.range.last + 1), ""))
  val end = readDay(after, context) ?: return null
  if (end <= day || !after.rest.startsWith(GAP)) return null
  val both = found.groups[1] != null
  val edge = pattern(if (both) "^$GAP\\s*${anyOf(words.nights + words.evening)}" else "^$GAP")
  if (!edge.containsMatchIn(after.rest)) return null
  reader.rest = reader.rest.substring(0, found.range.first) + edge.replace(after.rest, GAP)
  return day.daysUntil(end).toInt() + if (both) 1 else 0
}

/** "Sat 8pm" and "Fri dinner". The sun can shine on any day, so it needs a word beside it. */
private fun readShortDay(reader: Reader, context: SentenceContext): LocalDate? {
  val any = anyOf(words.shortDays.flatten())
  val clear = anyOf(words.shortDays.drop(2).flatten())
  return reader.take(
    "(?<!\\p{L})(?:on|this|next)\\s+($any)\\.?|(?<!(?:the|my)\\s)($any)\\.?(?=\\s*(?:at\\s+)?$GAP)" +
      "|^($clear)\\.?(?=\\s)|($clear)(?=\\s*(?:$|[,.;]))"
  ) {
    val name = (it[1] ?: it[2] ?: it[3] ?: it[4])!!
    // The list begins with Sunday.
    val weekday = words.shortDays.indexOfFirst { names -> name.lowercase() in names }
    nextDay(context) { day -> day.dayOfWeek.value % 7 == weekday }
  }
}

/** In two days, 三天后 */
private fun readSoon(reader: Reader, today: LocalDate): LocalDate? =
  (words.soon.map { it to 1 } + words.soonWeeks.map { it to 7 }).firstNotNullOfOrNull { (said, unit) ->
    val (before, after) = said.split('#').map(Regex::escape)
    val start = if (said.startsWith('#')) "" else "(?<!\\p{L})$before"
    reader.take(
      "$start(${anyOf(words.numbers.keys)}|[$HAN\\d]{1,3})\\s*$after(?!\\p{IsLatin})"
    ) {
      val days = (count(it[1]!!) ?: 0) * unit
      if (days in 1..(if (unit > 1) 56 else 31)) today.plusDays(days.toLong()) else null
    }
  }

/** How many nights lie before the day of leaving. "Friday to Monday" goes into the next week. */
private fun nightsTo(day: LocalDate, end: LocalDate?): Int? {
  val nights = day.daysUntil(end ?: return null).toInt()
  return if (nights > 0) nights else if (nights in -6..-1) nights + 7 else null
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
      // There is no month 29.
      val (usual, other) = dated(a, b, context) to dated(b, a, context)
      if (context.monthFirst) usual ?: other else other ?: usual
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
  (readShortDay(reader, context) ?: readSoon(reader, today))?.let { return it }
  return reader.take(
    "([$HAN\\d]{1,3})\\s*[日号號](?!元|円)|(?:(?<!\\p{L})the\\s+)?(\\d{1,2})(?:st|nd|rd|th)(?!\\p{L})"
  ) {
    val date = (it[1] ?: it[2])?.let(::count)?.takeIf { date -> date in 1..31 }
    date?.let { nextDay(context) { day -> day.dayOfMonth == date } }
  }
}

private const val TO = "\\s*(?:-|–|—|~|～|to|until|till|到|至|から|bis|à|a|부터)\\s*"

private fun readTime(
  reader: Reader,
  late: Boolean,
  early: Boolean,
): Pair<LocalTime?, LocalTime?> {
  // "tonight" says the part of the day, and its day was not read yet.
  val morning = reader.has(words.morning)
  val past = !morning && reader.has(words.afternoon + words.evening + words.tonight)
  val midday = reader.has(words.midday)
  val written = pattern("(?<!\\d)0\\d[:：]").containsMatchIn(reader.rest)
  fun at(hours: Int?, minutes: Int? = 0, half: String? = null): LocalTime? {
    if (hours == null || minutes == null || hours > 24 || minutes !in 0..59) return null
    var hour = if (hours == 24) 0 else hours
    val mark = half?.first()?.lowercaseChar()
    if (mark == 'p' && hour < 12) hour += 12
    if (mark == 'a' && hour == 12) hour = 0
    // Nobody has dinner at seven in the morning.
    if (mark == null && hour < 12 && (past || (!morning && late && hour > 0))) hour += 12
    // Few plans begin before six in the morning, except for a flight or a train.
    else if (mark == null && !morning && !written && hour in 1..5 && (midday || !early)) hour += 12
    return LocalTime.of(hour, minutes)
  }
  val mark = "(a\\.?m\\.?|p\\.?m\\.?)"
  val half = "$mark(?!\\p{L})"
  val clock = "(\\d{1,2})[:：](\\d{2})"
  val range =
    reader.take("(?<!\\d)$clock\\s*$mark?$TO$clock(?:\\s*$half)?") {
      val start = at(it[1]?.toInt(), it[2]?.toInt(), it[3] ?: it[6])
      val end = at(it[4]?.toInt(), it[5]?.toInt(), it[6])
      if (start == null || end == null) null else start to end
    }
      ?: reader.take("(?<!\\d)(\\d{1,2})$TO(\\d{1,2})\\s*$half") {
        // From 11 to 1 PM begins before noon.
        val (from, until) = it[1]!!.toInt() to it[2]!!.toInt()
        val start = at(from, 0, if (from > until && from != 12) "a" else it[3])
        val end = at(until, 0, it[3])
        if (start == null || end == null) null else start to end
      }
  if (range == null) {
    val time = reader.oneTime(half, clock, ::at) ?: return null to null
    val until =
      if (reader.drop("$GAP$TO(?=[$HAN\\d])")) reader.oneTime(half, clock, ::at) else null
    reader.dropParts()
    // From 11 to 1 goes on after noon.
    return time to until?.let { afterNoon(time, it) }
  }
  reader.dropParts()
  return range
}

/** An end before the start is meant after noon, if that comes later. */
private fun afterNoon(start: LocalTime, end: LocalTime): LocalTime =
  if (end < start && end.hour < 12 && end.plusHours(12) > start) end.plusHours(12) else end

private class Ending(val time: LocalTime?, val day: LocalDate?, val rest: String)

/**
 * "Check out Thursday at 11" and "arrives 9:15" say how it ends. In Chinese the word can come last:
 * 周四退房, 9点15到达. It counts only when the rest says how it begins, or else leaving is the plan.
 */
private fun readEnding(
  reader: Reader,
  context: SentenceContext,
  names: List<String>,
  stays: Boolean,
): Ending? {
  val name = anyOf(names)
  fun read(rest: String): Ending? {
    val own = Reader(rest)
    val (time) = readTime(own, late = false, early = true)
    val day = if (stays) readTripDay(own, context) ?: readDay(own, context) else null
    return if (time == null && day == null) null else Ending(time, day, own.rest)
  }
  val last =
    if (stays) "(?:^|[\\s,;，、]|${anyOf(words.checkIn)})([^\\s,;，、$GAP]+?)"
    else "(\\d{1,2}[:：]\\d{2}|[$HAN\\d]{1,3}\\s*[点點時时시][$HAN\\d半반刻]{0,3}[分분]?)\\s*"
  val others = Reader(reader.rest)
  val found =
    others.take("[\\s,;，、]*(?:${anyOf(words.and)}\\s*)?$name\\s*[:：]?\\s*([^,;，、]+)") {
      read(it[1]!!)
    } ?: others.take("$last$name") { read(it[1]!!) } ?: return null
  if (read(others.rest) == null) return null
  reader.rest = if (clean(found.rest).isEmpty()) others.rest else "${others.rest} ${found.rest}"
  return found
}

/** A bare "evening" belongs to the name of the plan when no time goes with it. */
private fun Reader.dropParts() {
  for (names in listOf(words.midday, words.morning, words.afternoon, words.evening)) drop(anyOf(names))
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
  val next = listOf("on", "for", "am", "le", "el", "al") + days + parts + words.with + words.weekdays.flatten()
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
  take("(?:(?<!\\p{L})(?:at|um)|${anyOf(words.around)})\\s+(?!once?\\b)($named)$after") { around(it[1]!!, 0) }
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
  return take("(?<!\\p{L})(?:at|um|à|a las?|around|gegen|vers)\\s+(\\d{1,2})(?![\\d\\p{L}.,%]|\\s*[$€£¥])") {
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
    // Chinese speakers say 块 for the money of wherever they are.
    text in setOf("块", "塊", "块钱", "塊錢") -> own
    text == "元" && (own == "TWD" || own == "HKD") -> own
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
  fun read(number: String, scale: String?, currency: String, mark: String? = null): Price? {
    val text = if (number.last() in ".,’'") number.dropLast(1) else number
    val times = if (scale == null) 1 else if (scale in "万萬만") 10_000 else 1000
    parseAmount(text, currency)?.let { return Price(it * times, currency) }
    // ¥58.5 is no yen.
    if (mark != null && mark in "¥￥" && scale == null && currency != "CNY") return read(number, scale, "CNY")
    // 1.5万円 has decimals that the currency itself does not have.
    if (scale == null) return null
    val value = text.replace(',', '.').toDoubleOrNull()?.takeIf { it > 0 && it < 1e9 } ?: return null
    return Price((value * times * 10.0.pow(fractionDigits(currency))).roundToLong(), currency)
  }
  return reader.take("$front\\s*$amount") {
    read(it[2]!!, it[3], currencyOf(it[1]!!, context.currency), it[1])
  }
    ?: reader.take("(?<![\\d:])$amount\\s*(${anyOf(names + listOf("$", "¥"))})") {
      read(it[1]!!, it[2], currencyOf(it[3]!!, context.currency))
    }
    // Taxi was 32.50
    ?: reader.take(
      "${anyOf(words.total)}\\s*$amount(?=\\s*(?:$|[$GAP,.;，。]|${anyOf(listOf("for") + words.each + words.with)}))"
    ) {
      read(it[1]!!, it[2], context.currency)
    }
    ?: if (paid) {
      // 买了3张票 counts tickets.
      reader.take("(?<![\\d:])$amount(?![\\d:]|\\s*[张張份个個杯瓶件位人晚天])") { read(it[1]!!, it[2], context.currency) }
    } else null
    // 4.50 coffee, taxi 32. "Dinner for 3" and "3/5" are something else.
    ?: if (context.spends) {
      reader.take(
        "(?<![\\d:/.,千仟万萬百-])(?:(\\d+[.,]\\d{2})(?![\\d:/.,-])|(?<!(?:for|für|pour|para) )$amount\\s*(?=$|${anyOf(words.with + words.today + words.yesterday)}))"
      ) {
        read(it[1] ?: it[2]!!, it[3], context.currency)
      }
    } else null
}

private val journeys = setOf(StopKind.Flight, StopKind.Train, StopKind.Transport)

private fun readKind(line: String): StopKind? {
  val text = pattern(anyOf(words.nearStay)).replace(line, "")
  return words.kinds.entries
    .mapNotNull { (name, list) -> pattern(anyOf(list)).find(text)?.let { it.range.first to name } }
    .minByOrNull { it.first }
    ?.let { StopKind.of(it.second) }
}

private class Who(val payer: String? = null, val people: List<String>? = null)

/** Whom the sentence names, and who paid. */
private fun readPeople(reader: Reader, context: SentenceContext, priced: Boolean): Who {
  val by = "${anyOf(words.paid)}\\s+${anyOf(words.paidBy)}\\s+"
  // The person who writes paid, unless someone else is named.
  reader.drop("$by${anyOf(words.me)}")
  val named = context.people.drop(1).filter { it.name.isNotEmpty() && reader.has(listOf(it.name)) }
  val me = context.people.firstOrNull()
  if (me == null) return Who()
  // Whoever treats the others gets nothing back. The words stay, because they say what it was.
  if (priced && reader.has(words.mine)) return Who(me.id, listOf(me.id))
  if (named.isEmpty()) return Who()
  val all = anyOf(named.map { it.name })
  val treats =
    named.firstOrNull {
      val one = anyOf(listOf(it.name))
      priced && reader.drop("$one(?:['’]s)?\\s*(?:a\\s+)?${anyOf(words.treat)}")
    }
  if (treats != null) return Who(treats.id, listOf(treats.id))
  val host = named.firstOrNull { priced && reader.drop("$by${anyOf(listOf(it.name))}") }
  val before =
    named.firstOrNull {
      pattern("${anyOf(listOf(it.name))}\\s*(?:has\\s+|hat\\s+|a\\s+)?${anyOf(words.paid)}")
        .containsMatchIn(reader.rest)
    }
  if (before != null) reader.drop(anyOf(listOf(before.name)))
  val payer = host ?: before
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
      "^[\\s$GAP]*(?:${anyOf(words.filler)})(?!街)" to "",
      "^[\\s$GAP]*$GAP\\s*${anyOf(words.leading)}\\s*" to "",
      // A word such as "at" or "on" that led to something that is gone.
      "(?<!check)(?:^|[\\s$GAP])$loose\\s*(?=$GAP|$)" to GAP,
      "(?<=$CJK)$loose(?=$GAP)" to "",
      "$GAP\\s*(?:的|に|で|の|に|へ|에|을|를|，|,|、)\\s*" to GAP,
    )
  var title = text.trim()
  do {
    val before = title
    for ((source, with) in steps) {
      title =
        pattern(source).replace(title) {
          // LA is a city.
          if (with == GAP && "LA" in it.value) it.value else with
        }
    }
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

private const val DOING = "喂|吃|喝|看|逛|玩|见|走|住|买|找|接|拍照|散步|集合"

/** "Dinner at Nishiki" names its place. The words after "at" begin with a capital letter. */
private fun placeIn(title: String, kind: StopKind?): String? {
  fun find(source: String) = Regex(source).find(title)?.groupValues?.get(1)
  return find("${anyOf(words.at)}\\s+(?:the\\s+)?(\\p{Lu}.*)$")
    ?: find("在(.{2,}?)(?:$DOING|$)")
    ?: if (kind == StopKind.Stay) find("住(?:在)?(\\p{IsHan}{2,})$") else null
}

/** Where a sentence goes to: 去奈良喂鹿, "go to the Kyoto Zoo". */
private fun goalIn(rest: String): String? {
  fun find(source: String) = Regex(source).find(rest)?.groupValues?.get(1)
  return find(
    "去(?!$DOING|[爬滑游潜购拍健泡骑打跑])([^$GAP\\s\\p{P}]{2,}?)(?:$DOING|[$GAP\\s\\p{P}]|$)"
  ) ?: find("(?:[Gg]o to|around)\\s+(?:the\\s+)?(\\p{Lu}[^$GAP,.]*)")?.trim()
}

/**
 * A pasted plan for a day holds several things: 早9点西湖，下午3点灵隐寺. The first one comes back by
 * itself, and the rest waits for its own form. Words that only add to what stands before them stay.
 */
fun firstOf(text: String, context: SentenceContext): Pair<String, String> {
  val own = pattern("^(?:${anyOf(words.checkOut + words.arrive + words.depart)}|[-–—~～])")
  /** A line of its own needs less to be a plan than what stands behind a comma. */
  fun stands(part: String, isLine: Boolean): Boolean {
    if (part.isEmpty() || own.containsMatchIn(part)) return false
    return when (val draft = readSentence(part, context)) {
      is Draft.Plan ->
        draft.stop.title.isNotEmpty() &&
          (draft.stop.time != null ||
            draft.stop.nights != null ||
            draft.stop.number != null ||
            (isLine && draft.stop.code == null && draft.stop.day != null))
      is Draft.Cost -> draft.expense.title.isNotEmpty()
      else -> false
    }
  }
  // "Tickets are booked:" only leads to the lines below it.
  val said = text.replace(leader, "")
  for (gap in between.findAll(said)) {
    if (gap.range.first > LONGEST) break
    val first = said.substring(0, gap.range.first).trim()
    val rest = said.substring(gap.range.last + 1).trim()
    val isLine = gap.value.any { it in ";；\n" }
    if (stands(rest.split(between, 2).first().trim(), isLine) && stands(first, isLine)) return first to rest
  }
  if (said.length <= LONGEST) return said to ""
  val end = lastGap.find(said.take(LONGEST))?.value?.length ?: LONGEST
  return said.take(end).trimEnd { it.isWhitespace() || it in ",，、;；" } to said.drop(end).trim()
}

/** What one form takes. A longer text goes on in the next one, so that nothing is cut off. */
private const val LONGEST = 300
private val lastGap =
  Regex("^[\\s\\S]*(?:[;；。\n]|[.!?！？]\\s)|^[\\s\\S]*[,，、]|^[\\s\\S]*\\s")

/** Money that came back. It is no expense, it makes the one it belongs to smaller. */
fun isRefund(line: String) = pattern(anyOf(words.refund)).containsMatchIn(line)

/** A sentence that begins a trip of its own. */
data class SaidTrip(
  val place: String,
  val startDay: LocalDate,
  val endDay: LocalDate,
  /** The line calls it a trip. Without that it only may be one. */
  val isNamed: Boolean,
)

/**
 * "Trip to Rome Jan 11 to Feb 4" is a trip of its own, when its days are not those of the trip that
 * is open.
 */
fun readTrip(text: String, context: SentenceContext): SaidTrip? {
  val line = writeDates(rewrite(Normalizer.normalize(text, Normalizer.Form.NFC).spaced()))
  if (readKind(line) != null) return null
  val open = context.copy(startDay = null, endDay = null)
  val reader = Reader(line)
  val isNamed = reader.drop("(?:${anyOf(words.journeyOf)}\\s+)*${anyOf(words.journey)}")
  val first = readDay(reader, open) ?: return null
  val many = "(${anyOf(words.numbers.keys)}|[$HAN\\d]{1,3})\\s*"
  val nights =
    readNights(reader, open, first)
      ?: reader.take("$many(?:个|個)?${anyOf(words.nights)}(?!上)") { count(it[1]!!) }
      ?: reader.take("$many${anyOf(words.days)}") { count(it[1]!!)?.minus(1) }
  if (nights == null || nights !in 1..365) return null
  val last = first.plusDays(nights.toLong())
  val (from, to) = context.startDay to context.endDay
  if (from != null && to != null && first <= to && last >= from) return null
  val place = clean(reader.rest)
  return if (place.isEmpty()) null else SaidTrip(place, first, last, isNamed)
}

private val leader = Regex("^(?:[^\\d,，;；\n]*[:：!！]\\s*[;；\n]\\s*)+(?=\\S)")
/** A comma inside a number is no gap. */
private val between = Regex("(?<!\\d)[,，、]\\s*|[,，、](?!\\d)\\s*|[;；。\n]\\s*")
