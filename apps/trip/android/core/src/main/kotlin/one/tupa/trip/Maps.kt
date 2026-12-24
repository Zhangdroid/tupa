package one.tupa.trip

import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import one.tupa.world.Area
import one.tupa.world.Point
import one.tupa.world.Spots
import one.tupa.world.Unplaced
import one.tupa.world.nearby

private fun address(base: String, vararg query: Pair<String, String>) =
  base + "?" +
    query.joinToString("&") { (key, value) ->
      URLEncoder.encode(key, "UTF-8") + "=" + URLEncoder.encode(value, "UTF-8").replace("+", "%20")
    }

/** Ways to get to a plan. A position is exact, a name is what the person wrote. */
class MapLinks(stop: Stop, near: String?) {
  private val name = stop.place ?: stop.title
  private val point =
    stop.details.latitude?.let { latitude ->
      stop.details.longitude?.let { longitude -> latitude to longitude }
    }

  val google =
    address(
      "https://www.google.com/maps/dir/",
      "api" to "1",
      "destination" to
        (point?.let { "${it.first},${it.second}" }
          ?: listOfNotNull(name, stop.details.address ?: near).joinToString(", ")),
    )

  /** Null without a position, because a ride cannot start from a name. */
  val uber = point?.let { (latitude, longitude) ->
    address(
      "uber://",
      "action" to "setPickup",
      "pickup" to "my_location",
      "dropoff[latitude]" to "$latitude",
      "dropoff[longitude]" to "$longitude",
      "dropoff[nickname]" to name,
    )
  }

  val lyft = point?.let { (latitude, longitude) ->
    address(
      "lyft://ridetype",
      "id" to "lyft",
      "destination[latitude]" to "$latitude",
      "destination[longitude]" to "$longitude",
    )
  }
}

/** A position that lies on this world, or null. */
internal fun pointOf(latitude: Double?, longitude: Double?): Point? {
  if (latitude == null || longitude == null) return null
  return Point(latitude, longitude).takeIf { latitude in -90.0..90.0 && longitude in -180.0..180.0 }
}

val StopDetails.point: Point?
  get() = pointOf(latitude, longitude)

/** What to look for when this plan has no position. Flights and trains lie between places. */
val Stop.unplaced: Unplaced?
  get() =
    if (details.point != null || kind in setOf(StopKind.Flight, StopKind.Train, StopKind.Transport)) null
    else Unplaced(place ?: title, details.address, loose = place == null)

/** The same for an idea, which may be anything, such as "Try a public bath". */
val Idea.unplaced: Unplaced?
  get() = if (point != null) null else Unplaced(planned?.place ?: name, address, loose = planned?.place == null)

/** Where the trip goes, for looking things up near it. */
val Trip.areas: List<Area>
  get() = destinations.map { area(it) }

/** A destination that is only a name lies in the time zone of the trip. */
fun Trip.area(place: TripDestination) =
  Area(
    place.name,
    place.detail,
    place.country,
    place.timeZone ?: timeZone.id,
    pointOf(place.latitude, place.longitude),
  )

/** A plan or an idea and where it is, by its own position or the one that was found for its name. */
data class Placed(val stop: Stop, val point: Point, val isIdea: Boolean = false) {
  /** Null for an idea, which has none yet. */
  val day: LocalDate?
    get() = stop.day.takeUnless { isIdea }
}

/** What a map of a trip can show. */
data class TripPlaces(
  val placed: List<Placed>,
  /** Plans whose place nobody knows. Those that are still looked for are in neither list. */
  val lost: List<Stop>,
  /** Where the trip goes, for a map without any plans. */
  val center: Point?,
  val ideas: List<Placed> = emptyList(),
  val lostIdeas: List<Idea> = emptyList(),
) {
  /** The way through each day. Lines from one day to the next would only cross them. */
  fun ways(day: LocalDate? = null): List<List<Point>> =
    nearby(placed) { it.point }
      .filter { day == null || it.stop.day == day }
      .groupBy { it.stop.day }
      .toSortedMap()
      .values
      .filter { it.size > 1 }
      .map { way -> way.map { it.point } }
}

/** An idea as a plan without its time, for what only asks where it is, such as directions. */
private fun Idea.at(point: Point, trip: Trip) =
  Stop(
    record,
    name,
    kind,
    Instant.EPOCH,
    null,
    trip.timeZone,
    trip.timeZone,
    planned?.place,
    notes,
    StopDetails(address = address, latitude = point.latitude, longitude = point.longitude),
    anytime = true,
  )

/** [isDemo] looks nothing up, so what has no position is lost at once. */
fun TripPlan.places(known: Spots.Known, isDemo: Boolean): TripPlaces {
  val areas = trip.areas
  val placed = mutableListOf<Placed>()
  val lost = mutableListOf<Stop>()
  for (stop in stops) {
    val one = stop.unplaced
    val point = stop.details.point ?: one?.let { known.point(it, areas) }
    if (point != null) placed += Placed(stop, point)
    else if (one != null && (isDemo || known.isLost(one, areas))) lost += stop
  }
  val thoughts = mutableListOf<Placed>()
  val lostIdeas = mutableListOf<Idea>()
  for (idea in ideas) {
    val one = idea.unplaced
    val point = idea.point ?: one?.let { known.point(it, areas) }
    if (point != null) thoughts += Placed(idea.at(point, trip), point, isIdea = true)
    else if (one != null && (isDemo || known.isLost(one, areas))) lostIdeas += idea
  }
  val center = areas.firstNotNullOfOrNull(known::point)
  return TripPlaces(placed, lost, center, thoughts, lostIdeas)
}
