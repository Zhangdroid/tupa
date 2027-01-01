package one.tupa.world

import kotlin.math.PI
import kotlin.math.asin
import kotlin.math.atan
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.log2
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sinh
import kotlin.math.sqrt
import kotlin.math.tan

// Where things are on a map, without anything of Android. All maps of the world use this projection.

data class Point(val latitude: Double, val longitude: Double) {
  /** From 0 in the west to 1 in the east. */
  internal val x
    get() = (longitude + 180) / 360

  /** From 0 in the north to 1 in the south. */
  internal val y: Double
    get() {
      val angle = Math.toRadians(latitude.coerceIn(-85.0, 85.0))
      return (1 - ln(tan(angle) + 1 / cos(angle)) / PI) / 2
    }

  fun kilometers(other: Point): Double {
    fun half(degrees: Double) = sin(Math.toRadians(degrees) / 2).pow(2)
    val part =
      half(other.latitude - latitude) +
        cos(Math.toRadians(latitude)) *
          cos(Math.toRadians(other.latitude)) *
          half(other.longitude - longitude)
    return 12_742 * asin(sqrt(min(1.0, part)))
  }
}

val WorldPlace.point
  get() = Point(latitude, longitude)

/** A place on the screen. All lengths on a map are in dp. */
data class Spot(val x: Float, val y: Float)

/** What lies over the edges of a map. Nothing important goes below it. */
data class MapRoom(val left: Float, val top: Float, val right: Float, val bottom: Float)

/** Which part of the world a map shows: its middle, and how wide the whole world would be. */
data class MapCamera internal constructor(val x: Double, val y: Double, val world: Double) {
  /** As the engine of the map counts it: at 0 the world is 512 wide. */
  val zoom
    get() = log2(world / TILE)

  val center
    get() = Point(Math.toDegrees(atan(sinh(PI * (1 - 2 * y)))), x * 360 - 180)

  fun spot(point: Point, width: Float, height: Float) =
    Spot(
      ((point.x - x) * world).toFloat() + width / 2,
      ((point.y - y) * world).toFloat() + height / 2,
    )

  companion object {
    private const val TILE = 512.0
    /** The way around the world, in meters. */
    private const val AROUND = 40_075_017.0

    fun of(center: Point, zoom: Double) = MapCamera(center.x, center.y, TILE * 2.0.pow(zoom))

    /**
     * Shows all of these, with room around them. [least] is how many meters it shows at least, for a
     * single place. Null without any place.
     */
    fun around(
      points: List<Point>,
      width: Float,
      height: Float,
      room: MapRoom,
      least: Double,
    ): MapCamera? {
      if (points.isEmpty()) return null
      val (west, east) = points.minOf { it.x } to points.maxOf { it.x }
      val (north, south) = points.minOf { it.y } to points.maxOf { it.y }
      val wide = (width - room.left - room.right).coerceAtLeast(40f)
      val high = (height - room.top - room.bottom).coerceAtLeast(40f)
      val small = least / (AROUND * cos(Math.toRadians(points.first().latitude)))
      val world = min(wide / maxOf(east - west, small), high / maxOf(south - north, small * high / wide))
      return MapCamera(
        (west + east) / 2 + (width / 2 - room.left - wide / 2) / world,
        (north + south) / 2 + (height / 2 - room.top - high / 2) / world,
        world,
      )
    }
  }
}

/**
 * The places that a map shows at first. A flight from another continent would make it a map of the
 * world.
 */
fun <T> nearby(places: List<T>, point: (T) -> Point): List<T> {
  val middle = places.map(point).sortedBy { it.latitude }.getOrNull(places.size / 2) ?: return emptyList()
  return places.filter { point(it).kilometers(middle) < 400 }
}

/** How much a place matters now. */
enum class MapRank {
  Chosen,
  Usual,
  Quiet,
}

/** Places too close together for a sign each. The first one gives the group its place. */
data class MapGroup<T>(val places: List<T>, val at: Spot, val rank: MapRank)

/** What was chosen comes first, then what matters now. */
fun <T> gather(places: List<Triple<T, Spot, MapRank>>): List<MapGroup<T>> {
  val groups = mutableListOf<MapGroup<T>>()
  for ((place, at, rank) in places.sortedBy { it.third }) {
    val near = groups.indexOfFirst { hypot(it.at.x - at.x, it.at.y - at.y) < APART }
    if (near < 0) groups += MapGroup(listOf(place), at, rank)
    // Something quiet hides behind what matters, and is not counted there.
    else if (groups[near].rank == MapRank.Quiet || rank != MapRank.Quiet) {
      groups[near] = groups[near].copy(places = groups[near].places + place)
    }
  }
  return groups
}

/** Signs closer than this would cover each other. */
private const val APART = 38f
