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
private fun plain(text: String) =
  Normalizer.normalize(text, Normalizer.Form.NFKD).replace(marks, "").lowercase()

/**
 * Looks through everything in a trip: plans in the order of their days, then ideas, expenses and the
 * list. Every word must be somewhere in it, also in its notes or in its booking number. The same as
 * `src/core/find.ts`.
 */
fun TripPlan.find(text: String): List<Hit> {
  val words = plain(text).split(Regex("""\s+""")).filter { it.isNotEmpty() }
  if (words.isEmpty()) return emptyList()
  /** Whether it has them all, and the line that says so. */
  fun look(title: String, vararg others: String?): Pair<Boolean, String?> {
    val lines = others.flatMap { it?.lines().orEmpty() }.filter { it.isNotBlank() }
    val all = plain((listOf(title) + lines).joinToString("\n"))
    if (!words.all { it in all }) return false to null
    val missing = words.find { it !in plain(title) } ?: return true to null
    return true to lines.find { missing in plain(it) }?.trim()
  }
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
        )
      if (has) add(Hit.Plan(stop, why))
    }
    for (idea in ideas) {
      val (has, why) = look(idea.name, idea.notes, idea.address, idea.planned?.details?.confirmation)
      if (has) add(Hit.Thought(idea, why))
    }
    for (expense in expenses) {
      if (look(expense.purchase.title.orEmpty()).first) add(Hit.Cost(expense, null))
    }
    for (task in tasks) if (look(task.title).first) add(Hit.ToDo(task, null))
  }
}
