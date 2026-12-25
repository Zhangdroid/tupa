package one.tupa.trip

import java.text.Normalizer

/** Something in a trip that has all the words. [why] is the line that has them, where the title has not. */
sealed interface Hit {
  val why: String?

  data class Plan(val stop: Stop, override val why: String?) : Hit

  data class Thought(val idea: Idea, override val why: String?) : Hit

  data class Cost(val expense: Expense, override val why: String?) : Hit

  data class ToDo(val task: TripTask, override val why: String?) : Hit
}

private val marks = Regex("""\p{M}""")

/** "cafe" finds "Café", and small letters find large ones. */
/** "TU219" finds "TU 219", and "HG40291" finds "HG-40291". Words without a digit stay as they are. */
private fun has(all: String, word: String) =
  word in all ||
    (word.any(Char::isDigit) &&
      all.lines().any { word.replace("-", "") in it.replace(Regex("[\\s-]"), "") })

private fun plain(text: String) =
  Normalizer.normalize(text, Normalizer.Form.NFKD).replace(marks, "").lowercase()

private fun partsOf(text: String) = plain(text).split(Regex("""\s+""")).filter { it.isNotEmpty() }

/** The words that were meant, for when nothing has the typed ones: "koyto hotel" is "kyoto hotel". */
fun TripPlan.meantWords(text: String): String? {
  val texts =
    stops.flatMap { listOf(it.title, it.place, it.details.address, it.details.carrier, it.details.provider, it.notes) } +
      ideas.flatMap { listOf(it.name, it.notes, it.address) } +
      expenses.map { it.purchase.title } +
      tasks.map { it.title }
  return rightWords(texts.filterNotNull().map(::plain), partsOf(text))
}

/**
 * Looks through everything in a trip: plans in the order of their days, then ideas, expenses and the
 * list. Every word must be somewhere in it, also in its notes or in its booking number. The same as
 * `src/core/find.ts`.
 */
fun TripPlan.find(text: String): List<Hit> {
  val parts = partsOf(text)
  if (parts.isEmpty()) return emptyList()
  /** Whether it has them all, and the line that says so. */
  fun look(title: String, vararg others: String?): Pair<Boolean, String?> {
    val lines = others.flatMap { it?.lines().orEmpty() }.filter { it.isNotBlank() }
    val all = plain((listOf(title) + lines).joinToString("\n"))
    if (!parts.all { has(all, it) }) return false to null
    val missing = parts.find { !has(plain(title), it) } ?: return true to null
    return true to lines.find { has(plain(it), missing) }?.trim()
  }
  // 酒店 finds every place to stay, whatever its name is, and 确认号 whatever has a number.
  val said = plain(text).trim()
  val kind = words.looked.entries.find { (_, names) -> names.any { plain(it) == said } }?.key
  val numbered = words.code.any { plain(it) == said }
  fun suits(own: StopKind, code: String?): Pair<Boolean, String?> =
    if (numbered && code != null) true to code else (kind == own.id) to null
  return buildList {
    for (stop in stops) {
      val more = stop.details
      val (has, why) =
        look(
          stop.title,
          stop.place,
          more.address,
          more.confirmation,
          more.number,
          more.carrier,
          more.provider,
          more.seat,
          more.room,
          *papersOf(stop.id).map { it.title }.toTypedArray(),
          stop.notes,
        ).takeIf { it.first } ?: suits(stop.kind, more.confirmation)
      if (has) add(Hit.Plan(stop, why))
    }
    for (idea in ideas) {
      val (has, why) = look(idea.name, idea.notes, idea.address, idea.planned?.details?.confirmation).takeIf { it.first }
          ?: suits(idea.kind, idea.planned?.details?.confirmation)
      if (has) add(Hit.Thought(idea, why))
    }
    for (expense in expenses) {
      if (look(expense.purchase.title.orEmpty()).first) add(Hit.Cost(expense, null))
    }
    for (task in tasks) if (look(task.title).first) add(Hit.ToDo(task, null))
  }
}
