package one.tupa.trip

import java.text.Normalizer
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.pow
import kotlin.math.roundToLong
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import one.tupa.records.flag
import one.tupa.records.list
import one.tupa.records.number
import one.tupa.records.text
import one.tupa.records.tupaJson
import one.tupa.records.whole
import one.tupa.understanding.Question
import one.tupa.understanding.Understanding

// `readSentence` fills the form at once, offline. A model then reads the same line and knows more
// ways to say things. This file asks it, and trusts only what the line really says.
// `src/core/understand.ts` and `Core/Understand.swift` do the same, and all use `understand.json`.

@Serializable
private class Asking(
  val days: Days,
  val feasts: Map<String, String>,
  val instructions: List<String>,
  val examples: List<Example>,
  val tens: List<String>,
) {
  @Serializable
  class Days(
    val yesterday: String,
    val today: String,
    val tomorrow: String,
    val dayAfter: String,
    val trip: String,
    val first: String,
    val last: String,
    val beforeLast: String,
  )

  @Serializable
  class Example(
    val alone: String,
    val together: String? = null,
    val other: String? = null,
    val onFirstDay: Boolean = false,
    val value: JsonObject,
  )
}

private val asking: Asking by lazy { resource("understand") }

private const val EXPENSE = "expense"

/** A model reads a longer list worse, and few trips are longer. */
private const val MOST_DAYS = 40

private class NamedDay(
  val day: LocalDate,
  /** The model repeats this, so it says again what it means before it commits to a date. */
  val label: String,
  val names: String,
)

/** Names every day that a line can mean, so the model picks one and never counts by itself. */
private fun calendar(context: SentenceContext): List<NamedDay> {
  val names = sortedMapOf<LocalDate, MutableList<String>>()
  fun add(day: LocalDate, vararg more: String) {
    names.getOrPut(day) { mutableListOf() } += more
  }
  val called = asking.days
  val today = context.today
  add(today.minusDays(1), called.yesterday)
  add(today, called.today)
  add(today.plusDays(1), called.tomorrow)
  add(today.plusDays(2), called.dayAfter)
  val start = context.startDay
  val end = context.endDay ?: start
  val trip =
    if (start == null || end == null) emptyList()
    else generateSequence(start) { it.plusDays(1) }.takeWhile { it <= end }.take(MOST_DAYS).toList()
  if (start == null) for (after in 3L..<14L) add(today.plusDays(after))
  trip.forEachIndexed { index, day ->
    add(day, called.trip.replace("{n}", "${index + 1}"))
    if (index == 0) add(day, called.first)
    if (day == end) add(day, called.last)
    if (index > 0 && day.plusDays(1) == end) add(day, called.beforeLast)
  }
  return names.map { (day, names) ->
    fun weekday(language: Locale) = day.dayOfWeek.getDisplayName(TextStyle.SHORT, language)
    val index = trip.indexOf(day)
    val place = if (index < 0) names.joinToString(" ") else "day ${index + 1}"
    val feast = asking.feasts[day.toString().drop(5)]
    NamedDay(
      day,
      "${weekday(Locale.ENGLISH)} ${weekday(Locale.CHINESE)}, $place, $day",
      (names + listOfNotNull(feast)).joinToString(", "),
    )
  }
}

private fun strings(values: List<String>) = JsonArray(values.map(::JsonPrimitive))

/** The question for the model. */
fun question(line: String, context: SentenceContext): Question {
  val days = calendar(context)
  val names = context.people.map { it.name }.distinct()
  val me = names.firstOrNull() ?: "Me"
  val other = names.getOrNull(1)
  fun type(name: String) = buildJsonObject { put("type", name) }
  fun orNothing(type: String) = buildJsonObject {
    put("type", buildJsonArray { add(type); add("null") })
  }
  fun oneOf(list: List<String>) = buildJsonObject {
    put("type", "string")
    put("enum", strings(list))
  }
  /** The fields in the order of the answer, each with what it says when the line says nothing. */
  val fields =
    listOf<Triple<String, JsonObject, JsonElement>>(
      Triple(
        "kind",
        oneOf(StopKind.entries.map { it.id } + EXPENSE),
        JsonPrimitive(StopKind.Activity.id),
      ),
      Triple("day", oneOf(listOf("none") + days.map { it.label }), JsonPrimitive("none")),
      Triple("time", orNothing("string"), JsonNull),
      Triple("endTime", orNothing("string"), JsonNull),
      Triple("nights", orNothing("integer"), JsonNull),
      Triple("place", orNothing("string"), JsonNull),
      Triple(
        "people",
        buildJsonObject {
          put("type", "array")
          put("items", oneOf(names.ifEmpty { listOf(me) }))
        },
        JsonArray(emptyList()),
      ),
      Triple("number", orNothing("string"), JsonNull),
      Triple("amount", orNothing("number"), JsonNull),
      Triple("payer", oneOf(listOf("none") + names), JsonPrimitive("none")),
      Triple("maybe", type("boolean"), JsonPrimitive(false)),
      Triple("title", type("string"), JsonPrimitive("")),
    )
  val nothing = fields.associate { (name, _, empty) -> name to empty }
  val first = days.first { it.day == (context.startDay ?: context.today) }.label
  val instructions =
    asking.instructions.joinToString("\n") {
      if (it == "{days}") days.joinToString("\n") { day -> "\"${day.label}\": ${day.names}" }
      else
        it.replace("{names}", tupaJson.encodeToString(names))
          .replace("{me}", tupaJson.encodeToString(me))
    }
  return Question(
    line,
    instructions,
    buildJsonObject {
      put("type", "object")
      put("properties", JsonObject(fields.associate { (name, schema) -> name to schema }))
      put("required", strings(fields.map { it.first }))
      put("additionalProperties", false)
    },
    asking.examples.map { example ->
      val value = (nothing + example.value).toMutableMap()
      if (example.onFirstDay) value["day"] = JsonPrimitive(first)
      if (other == null || example.other == null || example.together == null) {
        return@map Question.Example(example.alone, JsonObject(value))
      }
      value[example.other] =
        if (example.other == "people") strings(listOf(other)) else JsonPrimitive(other)
      Question.Example(example.together.replace("{other}", other), JsonObject(value))
    },
  )
}

private fun normal(text: String) = Normalizer.normalize(text, Normalizer.Form.NFKC).lowercase()

private fun plain(text: String) = pattern("[\\s\\p{P}]").replace(normal(text), "")

/** Most of it stands in the line, so the model did not make it up or translate it. */
private fun isFrom(line: String, text: String): Boolean {
  val letters = "[\\p{IsHan}\\p{IsHiragana}\\p{IsKatakana}\\p{IsHangul}]|[\\p{L}\\p{N}]+"
  val all = pattern(letters).findAll(normal(text)).map { it.value }.toList()
  val here = plain(line)
  return all.isNotEmpty() && all.count { it in here } * 2 > all.size
}

/** With the rounder numbers, which the rules do not read. */
private val numbers by lazy {
  "[\\d零〇一二两兩三四五六七八九十]|" +
    anyOf(words.numbers.keys + asking.tens + words.noon + words.midnight)
}

/** Numbers that count days, not hours: the third day, two nights, the 26th. */
private const val COUNTED_DAYS =
  "第?[\\d零〇一二两兩三四五六七八九十]+\\s*[个個]?\\s*(?:天|日目|日|晚|月|号|號)|第[\\d一二三四五六七八九十]+[个個]?"

private val partOfDay by lazy { anyOf(words.morning + words.afternoon + words.evening) }

/** A date by its name. The rules look it up, and a model has to count. */
private val exactDay by lazy {
  anyOf((words.weekdays + words.months).flatten()) + "|[\\d一二三四五六七八九十][号號]"
}

private fun String.says(source: String) = pattern(source).containsMatchIn(this)

private fun clock(value: JsonElement?): LocalTime? {
  val (hour, minute) =
    pattern("^(\\d{1,2}):([0-5]\\d)$").find(value.text ?: return null)?.destructured ?: return null
  return hour.toInt().takeIf { it < 24 }?.let { LocalTime.of(it, minute.toInt()) }
}

/** The time on a clock with twelve hours. */
private fun half(time: LocalTime) = time.hour % 12 to time.minute

/** What the line says, from the model's [answer] and from what the rules [read] for certain. */
fun combine(line: String, context: SentenceContext, answer: JsonObject, read: Draft?): Draft? {
  // The list takes the words as they are.
  if (read is Draft.Task) return read
  // Some models write the word where the field should be empty.
  fun text(key: String) = answer[key].text?.trim()?.takeIf { it !in setOf("", "none", "null") }
  fun idOf(name: String?) = context.people.find { it.name == name }?.id
  val rules =
    when (read) {
      is Draft.Plan -> read.stop
      is Draft.Idea -> read.stop
      else -> null
    }
  val spending = (read as? Draft.Cost)?.expense

  // The rules know a booking by its code, and a model puts it anywhere.
  fun isCode(text: String) = rules?.code?.let { it in text } ?: false

  val name =
    text("title")?.takeIf { isFrom(line, it) && !isCode(it) } ?: rules?.title ?: spending?.title.orEmpty()
  if (name.isEmpty() && rules?.number == null) return read

  val ruled = rules?.day ?: spending?.day
  val picked = text("day")?.let { label -> calendar(context).find { it.label == label }?.day }
  val day = ruled?.takeIf { line.says(exactDay) } ?: picked ?: ruled

  // Some models turn "in the evening" or "after the zoo" into an hour that nobody said.
  val vague =
    !pattern(COUNTED_DAYS).replace(line, " ").says(numbers) && line.says("$partOfDay|\\p{IsHan}")
  val said = if (vague) null else clock(answer["time"])
  // Both read half past two. The model knows better whether it is in the afternoon.
  val time =
    said?.takeIf { rules?.time == null || half(rules.time) == half(it) } ?: rules?.time
  val endTime =
    clock(answer["endTime"])?.takeIf { time != null && it > time && !vague }
      ?: rules?.endTime.takeIf { time == rules?.time }

  val priced = rules?.price ?: spending?.price
  val currency = priced?.currency ?: context.currency
  val price =
    priced
      ?: answer["amount"].number
        ?.takeIf { it > 0 && it < 1e9 && line.says(numbers) && !isCode(it.toLong().toString()) }
        ?.let { Price((it * 10.0.pow(fractionDigits(currency))).roundToLong(), currency) }
  val payer = spending?.payer ?: if (price == null) null else idOf(answer["payer"].text)

  val me = context.people.firstOrNull()
  val named =
    answer["people"].list.orEmpty()
      .mapNotNull { it.text }
      .filter { plain(it) in plain(line) }
      .mapNotNull(::idOf)
      .filter { it != me?.id }
      .distinct()
  val people =
    spending?.sharedBy
      ?: rules?.people
      ?: if (me != null && named.isNotEmpty() && payer == null) listOf(me.id) + named else null

  val spoken = answer["kind"].text
  val isExpense = spoken == EXPENSE
  val kind = StopKind.entries.find { it.id == spoken } ?: rules?.kind ?: StopKind.Activity
  val booked = rules?.status == StopStatus.Booked
  // Money without a plan was spent already, whatever it was for.
  val spent =
    isExpense ||
      spending != null ||
      payer != null ||
      (day == null && time == null && kind != StopKind.Stay)
  if (price != null && spent && !booked) {
    return Draft.Cost(ExpenseDraft(name, price, day, payer, people))
  }

  val stop =
    StopDraft(
      title = name,
      kind = if (isExpense) rules?.kind ?: StopKind.Activity else kind,
      day = day,
      time = time,
      endTime = endTime,
      nights =
        rules?.nights
          ?: answer["nights"].whole
            ?.takeIf { !isExpense && kind == StopKind.Stay && it > 0 }
            ?.coerceAtMost(99)
            ?.toInt(),
      place = text("place")?.takeIf { isFrom(line, it) && !isCode(it) } ?: rules?.place,
      number =
        rules?.number
          ?: text("number")?.takeIf { it.any(Char::isDigit) && !isCode(it) && plain(it) in plain(line) },
      code = rules?.code,
      price = price,
      people = people?.takeIf { it.size < context.people.size },
      status =
        when {
          booked -> StopStatus.Booked
          answer["maybe"].flag == true || rules?.status == StopStatus.Maybe -> StopStatus.Maybe
          else -> null
        },
    )
  val isPlan = day != null || time != null || stop.nights != null || stop.number != null
  return if (isPlan) Draft.Plan(stop) else Draft.Idea(stop)
}

/**
 * Reads a line with whichever model there is. It takes a few seconds, so show what [readSentence]
 * found first. Null when no model could read it.
 */
suspend fun Understanding.draft(line: String, context: SentenceContext, read: Draft?): Draft? {
  if (line.isBlank()) return null
  return read(question(line, context))?.let { combine(line, context, it, read) }
}
