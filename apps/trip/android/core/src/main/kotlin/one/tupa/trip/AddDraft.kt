package one.tupa.trip

import java.time.LocalDate
import java.time.LocalTime
import one.tupa.understanding.Understanding

/**
 * What the sheet that adds everything knows: one line, written or said, and the form below it. The
 * line fills in the form. What someone chose by hand stays until newer words say something else.
 */
data class AddDraft(
  private val context: SentenceContext,
  private val stopLayers: Layers<StopValues>,
  private val expenseLayers: Layers<ExpenseValues>,
  private val chosen: AddKind? = null,
  private val known: AddKind? = null,
  val text: String = "",
  /** Its facts are in the fields already, so it only is a name now. */
  private val settled: String = "",
  /** The words that went to the fields. */
  private val gone: Words? = null,
  /** The name that was made from them. Someone may have changed it since. */
  private val made: String = "",
  /** Another sentence begins, and what the one before said will no longer count. */
  private val anew: Boolean = false,
  /** What a model read in the same words. It comes later and knows more ways to say things. */
  private val better: Pair<String, Draft>? = null,
  /** What waited behind the words that are gone. */
  private val waiting: String = "",
  /** It stands on the first screen, where the words can begin a trip of their own. */
  private val isHome: Boolean = false,
) {
  /** A line, and what this was known to be before it. */
  data class Words(val line: String, val known: AddKind?)

  private val reads = context.copy(spends = chosen == AddKind.Expense)
  private val parts = if (text == settled || chosen == AddKind.Task) null else firstOf(text, reads)

  /** One line can hold a whole day. The form takes one plan after the other. */
  private val line = parts?.first ?: text

  /** What comes after this plan. */
  val rest: String = if (parts == null) waiting else parts.second
  private val draft: Draft? =
    when {
      text == settled -> null
      line == better?.first -> better.second
      else -> readSentence(line, reads)
    }
  private val filled = Filled.of(draft, known)
  /** The trip that the words may begin. */
  val begins: SaidTrip? =
    if (isHome && chosen == null && text != settled && text.length <= 300) readTrip(text, reads) else null

  /** The words call it a trip, so that is what it becomes. */
  val journey: SaidTrip? = begins?.takeIf { it.isNamed }
  val kind: AddKind? = if (journey != null) null else chosen ?: filled.kind ?: known
  val stop: Layers<StopValues> =
    stopLayers.reading(filled.stop).let {
      if (kind is AddKind.Plan) it.with(StopValues.Kind, kind.kind) else it
    }
  val expense: Layers<ExpenseValues> = expenseLayers.reading(filled.expense)

  /** The day that the line names for a plan, as long as nothing was changed by hand. */
  val saidDay: LocalDate? =
    stopLayers
      .reading(filled.stop)
      .takeIf { kind is AddKind.Plan && it.isSaid(StopValues.Day) }
      ?.values
      ?.day

  /** Everything that was written, also when it went to the fields. */
  val whole: String =
    if (text == settled && gone != null) listOf(gone.line, waiting).filter { it.isNotEmpty() }.joinToString("; ")
    else text

  /** There is something to put in a form. */
  val wantsForm = kind != AddKind.Task && (chosen != null || filled.speaks)

  /** Words whose meaning is in the fields go. A flight without other words is called by its number. */
  val name: String = 
    if (draft == null || (kind == AddKind.Task && draft !is Draft.Task)) text.trim() else draft.name

  /** Money that came back makes the expense smaller that it belongs to. */
  val isMoneyBack = kind == AddKind.Expense && isRefund(name)

  val isReady =
    journey != null ||
      (name.isNotEmpty() && !isMoneyBack && (kind != AddKind.Expense || expense.values.isReady))

  /** The same to a reader, however it got there. */
  fun says(other: AddDraft) =
    text == other.text &&
      kind == other.kind &&
      stop.values == other.stop.values &&
      expense.values == other.expense.values

  /** Moves what the line says into the fields, and leaves its name. */
  fun settle(): AddDraft {
    // Without a name the words stay, so that nobody wonders where they went.
    if (draft == null || kind == AddKind.Task || name.isEmpty() || journey != null) return this
    return copy(
        stopLayers = stop.settle(),
        expenseLayers = expense.settle(),
        known = filled.kind ?: known,
        gone = Words(line, known),
        made = name,
        waiting = rest,
      )
      .naming(name)
  }

  /** What someone chooses by hand comes after what they wrote. */
  fun choose(next: AddKind): AddDraft {
    // "Coffee 4.50" has a price once it is an expense.
    if (next == AddKind.Expense && text.any(Char::isDigit)) {
      return copy(chosen = next, settled = "").settle()
    }
    val after = settle()
    val words = if (next == AddKind.Task && after.isSettled) after.gone!!.line else after.text
    return after.copy(chosen = next, text = words)
  }

  private val isSettled
    get() = text == settled && gone != null

  fun withStop(stop: Layers<StopValues>) = copy(stopLayers = kept(stop)).settle()

  fun withExpense(expense: Layers<ExpenseValues>) = copy(expenseLayers = kept(expense)).settle()

  /** A field may still show the line from just before its words went. What they said stays. */
  private fun <V> kept(form: Layers<V>) = if (text == settled) form.settle() else form

  /** A name without anything to read in it. */
  fun naming(name: String) = copy(settled = name, text = name)

  /** New words are newer than the choices made by hand. */
  fun write(words: String): AddDraft {
    if (words == text) return this
    val next = copy(text = words, anew = anew || replaces(words, settled))
    return if (words == settled) next else next.listen()
  }

  /** Someone spoke. [before] is what stood there when they began. */
  fun hear(heard: String, before: String): AddDraft {
    val own = Filled.of(readSentence(heard, context), before = null)
    // "With Mia" goes on. "Museum on Saturday" is something else.
    val other = known != null && own.speaks && own.title.isNotEmpty()
    val words = if (other) heard else listOf(before.trim(), heard).filter { it.isNotEmpty() }.joinToString(" ")
    return copy(anew = anew || other).write(words)
  }

  /** What a model can read as well. Null when it is no sentence, or a to-do, which keeps its words. */
  val words: Words?
    get() =
      (if (text == settled) gone else Words(line, known))?.takeIf {
        kind != AddKind.Task && isSentence(it.line)
      }

  /** Asks a model about [words]. Null when it knows nothing. It takes a few seconds. */
  suspend fun ask(words: Words, understanding: Understanding): Draft? =
    understanding.draft(words.line, context, readSentence(words.line, context))

  /** Takes over what a model read in [words], unless they are no longer what counts. */
  fun accept(found: Draft, words: Words): AddDraft {
    if (text != settled && line == words.line) {
      val next = copy(better = line to found)
      if (!anew || !next.filled.speaks) return next
      return next.copy(
        anew = false,
        known = null,
        stopLayers = stopLayers.forget(),
        expenseLayers = expenseLayers.forget(),
      )
    }
    // Another name or another sentence counts more than the answer.
    if (text != settled || gone != words || kind == AddKind.Task) return this
    val filled = Filled.of(found, words.known)
    val next =
      copy(
        stopLayers = stopLayers.learn(filled.stop),
        expenseLayers = expenseLayers.learn(filled.expense),
        known = filled.kind ?: known,
      )
    val name = found.name
    return if (name.isEmpty() || text != made) next else next.copy(made = name).naming(name)
  }

  private fun listen(): AddDraft {
    val fresh = anew && filled.speaks
    // What this was known to be came from the sentence before.
    val before = if (fresh) copy(anew = false, known = null) else this
    fun <V> Layers<V>.after(read: Layer<V>) = (if (fresh) forget() else this).reading(read).giveWay()
    return before.copy(
      stopLayers = stopLayers.after(filled.stop),
      expenseLayers = expenseLayers.after(filled.expense),
    )
  }
}

/** A flight without other words is called by its number. */
private val Draft.name: String
  get() =
    when (this) {
      is Draft.Cost -> expense.title
      is Draft.Plan -> stop.title.ifEmpty { stop.number.orEmpty() }
      is Draft.Idea -> stop.title
      is Draft.Task -> title
    }

/** One word says nothing that a model would know better. */
private fun isSentence(line: String) =
  Regex("\\S\\s+\\S|[\\p{IsHan}\\p{IsHiragana}\\p{IsKatakana}]{4}").containsMatchIn(line)

/** What a sentence about this trip can refer to. The person who uses the app comes first. */
fun TripPlan.sentenceContext(
  home: String,
  monthFirst: Boolean,
  today: LocalDate,
  clock: LocalTime? = null,
): SentenceContext {
  val me = trip.me ?: trip.people.firstOrNull()
  return SentenceContext(
    today = today,
    startDay = trip.details.startDay,
    endDay = trip.details.endDay ?: trip.details.startDay,
    currency = currency(home),
    people =
      (listOfNotNull(me) + trip.people.filter { it.id != me?.id }).map {
        SentenceContext.Named(it.id, it.name)
      },
    monthFirst = monthFirst,
    clock = clock,
  )
}
