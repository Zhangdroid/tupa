package one.tupa.trip

import java.time.LocalDate
import java.time.ZoneId
import one.tupa.time.daysUntil
import one.tupa.time.zoneOf
import one.tupa.world.City
import one.tupa.world.WorldPhoto
import one.tupa.world.widest

val City.destination
  get() =
    TripDestination(name, detail, country, timeZone, currency, latitude, longitude)

/**
 * A trip while it is written. It needs only a place, which suggests the name, the local time, the
 * money and the photo.
 */
data class TripDraft(
  val plan: TripPlan? = null,
  /** The trip that a new one repeats. */
  val like: TripPlan? = null,
  /** The currency of a place that nobody knows. */
  val home: String,
  val here: ZoneId = ZoneId.systemDefault(),
  val places: List<TripDestination> = emptyList(),
  /** Text still in the field counts, because people expect the main button to include it. */
  val query: String = "",
  val title: String = "",
  val start: LocalDate? = null,
  val end: LocalDate? = null,
  val names: List<String> = emptyList(),
  val name: String = "",
  val budget: String = "",
  val offered: List<WorldPhoto> = emptyList(),
  val look: Look = Look.Open,
  val chosenScene: SceneChoice? = null,
  val chosenZone: String? = null,
  val chosenCurrency: String? = null,
  /** The place that the name of the trip spoke of. It follows the name until someone chooses. */
  val guessed: TripDestination? = null,
  /** The picture of the person's own, also while another one is chosen. */
  val own: Own? = null,
) {
  /** What stands behind the trip. */
  sealed interface Look {
    /** Nobody chose, so it follows the first place. */
    data object Open : Look

    data object Drawing : Look

    data object OwnPicture : Look

    data class Photo(val photo: WorldPhoto) : Look
  }

  sealed interface Own {
    /** The one that the trip has already. */
    data object Kept : Own

    class New(val picture: TripInput.OwnPicture) : Own
  }

  /** The same to a reader. What the app found by itself does not count. */
  fun says(other: TripDraft) =
    copy(offered = emptyList(), guessed = null) == other.copy(offered = emptyList(), guessed = null)

  val all: List<TripDestination>
    get() = places + listOfNotNull(query.trim().takeIf { it.isNotEmpty() }?.let { TripDestination(it) })

  private val first
    get() = all.firstOrNull()

  private val guess
    get() = first?.let { PlaceGuess.of(it.name) }

  /** Another first place brings its own time and money. */
  private val kept
    get() = from?.details?.takeIf { first?.name == from?.destinations?.firstOrNull()?.name }

  private val from
    get() = (plan ?: like)?.trip

  val scene
    get() = chosenScene ?: guess?.scene ?: SceneChoice.Arch

  val zone: String
    get() =
      chosenZone
        ?: kept?.timeZone
        ?: first?.timeZone
        ?: guess?.timeZone
        ?: from?.details?.timeZone
        ?: here.id

  val currency: String
    get() =
      chosenCurrency
        ?: kept?.currency
        ?: first?.currency
        ?: guess?.currency
        ?: from?.details?.currency
        ?: home

  val photo: WorldPhoto?
    get() =
      when (look) {
        Look.Open -> offered.widest
        is Look.Photo -> look.photo
        else -> null
      }

  /** The photo of the trip and the chosen one stay, whatever a later search finds. */
  val photos: List<WorldPhoto>
    get() = (listOfNotNull(from?.photo, photo) + offered).distinctBy { it.id }

  /** What the trip is called while nobody named it. */
  val suggested
    get() = defaultTitle(all, start, zoneOf(zone) ?: here)

  val shownTitle
    get() = title.trim().ifEmpty { suggested }

  val isReady
    get() = first != null

  fun adding(place: TripDestination) = copy(places = places + place, query = "", guessed = null)

  /** Takes the text in the field for a place as it stands. */
  fun settlePlace() = if (query.isBlank()) this else adding(TripDestination(query.trim()))

  fun without(place: TripDestination) = copy(places = places - place, guessed = null)

  /** The first place gives the trip its name, its photo and its clock. */
  fun leading(place: TripDestination) = copy(places = listOf(place) + (places - place))

  fun addingName() = if (name.isBlank()) this else copy(names = names + namesIn(name), name = "")

  /** Whether the name may still say where the trip goes. */
  val asksTitle
    get() = plan == null && query.isBlank() && places == listOfNotNull(guessed)

  /** What the name of the trip says about where it goes. */
  fun guessing(place: TripDestination?) =
    if (asksTitle) copy(places = listOfNotNull(place), guessed = place) else this

  /**
   * The first tap says when it begins, the second when it ends. Another first day keeps the length,
   * as a calendar does with an event.
   */
  fun choosing(day: LocalDate, ending: Boolean): TripDraft =
    when {
      ending && start != null && day >= start -> copy(end = day)
      !ending && start != null && end != null -> copy(start = day, end = day.plusDays(start.daysUntil(end).toLong()))
      else -> copy(start = day, end = day)
    }

  fun input(): Checked<TripInput> {
    val first = first ?: return Checked.Mistake("error.destination")
    val minor = budget.trim().takeIf { it.isNotEmpty() }?.let {
      parseAmount(it, currency) ?: return Checked.Mistake("error.budget")
    }
    val new = (own as? Own.New)?.picture
    val isOwn = look == Look.OwnPicture
    return Checked.Ready(
      TripInput(
        shownTitle,
        // What this form does not show stays, such as the currency to settle in.
        (plan?.trip?.details ?: TripDetails()).copy(
          destination = listOfNotNull(first.name, first.detail).joinToString(", "),
          destinations = all,
          startDay = start,
          endDay = end ?: start,
          timeZone = zone,
          currency = currency,
          budgetMinor = minor,
        ),
        scene,
        photo,
        drawn = look == Look.Drawing,
        own = new.takeIf { isOwn },
        keepsOwn = isOwn && new == null,
      )
    )
  }

  /** What new dates do to the plans, said before anyone saves them. */
  val datesNote: DatesNote?
    get() = start?.let { plan?.datesNote(TripDetails(startDay = it, endDay = end ?: it)) }

  /** Everyone added here, with the name still in the field. */
  val people
    get() = names + namesIn(name)

  companion object {
    /** The same trip again, the next time its days of the week come around in the same season. */
    fun like(plan: TripPlan, home: String, today: LocalDate): TripDraft {
      val again = of(plan, home)
      val start = again.start
      val weeks = start?.let { 364L * maxOf(1, (it.daysUntil(today) + 363) / 364) } ?: 0
      return again.copy(
        plan = null,
        like = plan,
        start = start?.plusDays(weeks),
        end = again.end?.plusDays(weeks),
        names = plan.trip.people.filter { it.id != plan.trip.me?.id }.map { it.name },
        // The picture belongs to the trip where it was taken.
        look = if (again.look == Look.OwnPicture) Look.Open else again.look,
        own = null,
      )
    }

    fun of(plan: TripPlan, home: String): TripDraft {
      val trip = plan.trip
      val known = trip.details
      // A name that nobody typed keeps following the places and the dates.
      val automatic = defaultTitle(trip.destinations, known.startDay, trip.timeZone)
      return TripDraft(
        plan,
        home = home,
        places = trip.destinations,
        title = trip.title.takeIf { it != automatic }.orEmpty(),
        start = known.startDay,
        end = known.endDay ?: known.startDay,
        budget =
          known.budgetMinor?.let { minor -> known.currency?.let { amountText(minor, it) } }.orEmpty(),
        look =
          when {
            trip.assetId != null -> Look.OwnPicture
            trip.photo != null -> Look.Photo(trip.photo)
            trip.drawn -> Look.Drawing
            // Nothing was chosen for a trip that only waits for its photo.
            else -> Look.Open
          },
        chosenScene = trip.scene,
        own = Own.Kept.takeIf { trip.assetId != null },
      )
    }
  }
}
