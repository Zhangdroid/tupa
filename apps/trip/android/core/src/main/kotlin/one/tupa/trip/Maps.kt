package one.tupa.trip

import java.net.URLEncoder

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
