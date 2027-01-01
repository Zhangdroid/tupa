package one.tupa.world

import java.text.Normalizer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** A town or a region. Only the name is certain, because a person may have written it. */
data class Area(
  val name: String,
  val detail: String? = null,
  val country: String? = null,
  val timeZone: String? = null,
  val point: Point? = null,
) {
  internal val words
    get() = listOfNotNull(name, detail).filter { it.isNotBlank() }.joinToString(", ")
}

/** Something with a name that should stand on a map. */
data class Unplaced(
  val name: String,
  val address: String? = null,
  /** The name may be anything, such as "Slow morning". Only a place with that very name counts. */
  val loose: Boolean = false,
) {
  /**
   * "Ueno Park" and "Ueno Park, Tokyo" are one place. "Lunch" and "Lunch Box Deli" are not, and
   * "Sleep in" is no "Sleep Inn", so whole words have to match where a language has them.
   */
  fun fits(found: String): Boolean {
    if (!loose) return true
    val (a, b) = words(name) to words(found)
    val (x, y) = a.replace(" ", "") to b.replace(" ", "")
    if (x.isEmpty() || y.isEmpty()) return false
    if (x == y) return true
    if (minOf(x.length, y.length) <= 5) return false
    val (one, other) = if (unspaced in x + y) x to y else " $a " to " $b "
    return other in one || one in other
  }

  private companion object {
    val marks = Regex("""\p{M}""")
    val gaps = Regex("""[^\p{L}\p{N}]+""")
    /** Chinese, Japanese and Thai write no spaces. */
    val unspaced = Regex("""[\p{IsHan}\p{IsHiragana}\p{IsKatakana}\p{IsThai}]""")

    fun words(text: String) =
      Normalizer.normalize(text, Normalizer.Form.NFKD)
        .replace(marks, "")
        .replace(gaps, " ")
        .trim()
        .lowercase()
  }
}

/**
 * Looks up the places of things that have only a name, one after another. The answers stay until the
 * app closes or someone signs out.
 */
class Spots internal constructor(private val world: World) {
  /** Null as a point means that nobody knows it. */
  data class Known(
    internal val areas: Map<Area, Point?> = emptyMap(),
    internal val spots: Map<Pair<Unplaced, List<Area>>, Point?> = emptyMap(),
    /** The last question had no answer, such as without a connection. */
    internal val failed: Boolean = false,
  ) {
    fun point(area: Area): Point? = area.point ?: areas[area]

    fun point(one: Unplaced, near: List<Area>): Point? = spots[one to near]

    /** Nobody knows where it is, or nobody can be asked now. */
    fun isLost(one: Unplaced, near: List<Area>): Boolean =
      point(one, near) == null && (failed || one to near in spots)
  }

  private val found = MutableStateFlow(Known())
  val known: StateFlow<Known> = found.asStateFlow()

  /** Several parts of a page ask for the same. */
  private val turn = Mutex()

  /** Whether there is nothing more to ask. After a failure, try again in a minute. */
  suspend fun find(wanted: List<Unplaced>, near: List<Area>, language: String): Boolean =
    turn.withLock {
      try {
        val centers = near.mapNotNull { locate(it, language) }
        for (one in wanted) {
          if (one to near in found.value.spots) continue
          val point = find(one, centers, language)
          found.update { it.copy(spots = it.spots + ((one to near) to point), failed = false) }
        }
        found.update { it.copy(failed = false) }
        true
      } catch (stop: CancellationException) {
        throw stop
      } catch (_: Exception) {
        found.update { it.copy(failed = true) }
        false
      }
    }

  /** The list of cities knows most places. The map of the server knows the rest. */
  private suspend fun locate(area: Area, language: String): Point? {
    area.point?.let { return it }
    val before = found.value.areas
    if (area in before) return before[area]
    val point =
      withContext(Dispatchers.Default) { Cities.all.locate(area.name, area.country, area.timeZone) }
        ?.let { Point(it.latitude, it.longitude) }
        ?: world.findPlaces(area.words, language).firstOrNull()?.point
    found.update { it.copy(areas = it.areas + (area to point)) }
    return point
  }

  /**
   * Looks for the name around each destination, then for the address. A place of that name in
   * another part of the world is not the one, so rather none.
   */
  private suspend fun find(one: Unplaced, around: List<Point>, language: String): Point? {
    for (near in around) {
      for ((isName, words) in listOf(true to one.name, false to one.address)) {
        if (words.isNullOrBlank()) continue
        world
          .findPlaces(words, language, near.latitude, near.longitude)
          .find { near.kilometers(it.point) < REACH && (!isName || one.fits(it.name)) }
          ?.let { return it.point }
      }
    }
    return null
  }

  private companion object {
    /** How far from a destination something can be and still belong to the visit, in kilometers. */
    const val REACH = 80.0
  }
}
