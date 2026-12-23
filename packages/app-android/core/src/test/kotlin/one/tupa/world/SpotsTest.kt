package one.tupa.world

import java.io.IOException
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import one.tupa.account.Memory

private object Forgetful : Memory {
  override fun read(key: String): String? = null

  override fun write(key: String, value: String) = Unit
}

private const val ZOO = """{"name":"Ueno Zoo","latitude":35.716,"longitude":139.771}"""

class SpotsTest {
  private val tokyo = Area("Tokyo", country = "JP", timeZone = "Asia/Tokyo")
  private val near = listOf(tokyo)

  private fun world(offers: Boolean = true, answer: (String) -> String) =
    World(Forgetful) { path, _, _ ->
      (if (path == "world") """{"places":$offers}""" else """{"items":[${answer(path)}]}""")
        .toByteArray()
    }

  @Test
  fun takesAPlaceNearTheDestination() = runBlocking {
    val far = """{"name":"Ueno Zoo","latitude":40,"longitude":-80}"""
    val spots = world { "$far,$ZOO" }.spots
    val zoo = Unplaced("Ueno Zoo")
    assertFalse(spots.known.value.isLost(zoo, near))
    assertTrue(spots.find(listOf(zoo), near, "en"))
    assertEquals(35.716, spots.known.value.point(zoo, near)?.latitude)
    // The list of cities knew where Tokyo is.
    assertEquals(35, spots.known.value.point(tokyo)?.latitude?.toInt())
  }

  @Test
  fun triesTheAddress() = runBlocking {
    val spots = world { if ("9-83" in it) ZOO else "" }.spots
    val zoo = Unplaced("The zoo", "9-83 Uenokoen")
    spots.find(listOf(zoo), near, "en")
    assertNotNull(spots.known.value.point(zoo, near))
  }

  @Test
  fun saysSoWhenNothingFits() = runBlocking {
    val spots = world { ZOO.replace("Ueno Zoo", "Lunch Box Deli") }.spots
    val lunch = Unplaced("Lunch", loose = true)
    assertTrue(spots.find(listOf(lunch), near, "en"))
    assertTrue(spots.known.value.isLost(lunch, near))
    // Without a destination the name alone could be anywhere.
    val deli = Unplaced("Lunch Box Deli")
    spots.find(listOf(deli), emptyList(), "en")
    assertNull(spots.known.value.point(deli, emptyList()))
    // A server without a map is an answer too.
    val none = world(offers = false) { ZOO }.spots
    assertTrue(none.find(listOf(deli), near, "en"))
  }

  @Test
  fun asksAgainAfterAFailure() = runBlocking {
    var works = false
    val spots = world { if (works) ZOO else throw IOException("offline") }.spots
    val zoo = Unplaced("Ueno Zoo")
    assertFalse(spots.find(listOf(zoo), near, "en"))
    assertTrue(spots.known.value.isLost(zoo, near))
    works = true
    assertTrue(spots.find(listOf(zoo), near, "en"))
    assertNotNull(spots.known.value.point(zoo, near))
  }

  @Test
  fun comparesATitleWithWhatIsFound() {
    fun fits(title: String, found: String) = Unplaced(title, loose = true).fits(found)
    assertTrue(fits("Ueno Park", "Ueno Park, Tokyo"))
    assertTrue(fits("故宫博物院", "故宫博物院"))
    assertTrue(fits("东京国立博物馆", "东京国立博物馆本馆"))
    assertTrue(fits("Café de Flore", "Cafe de Flore, Paris"))
    assertFalse(fits("Lunch", "Lunch Box Deli"))
    assertFalse(fits("Sleep in", "Sleep Inn Tokyo"))
    assertTrue(Unplaced("The zoo").fits("Ueno Zoo"))
  }
}

class MapViewTest {
  private val tokyo = Point(35.68, 139.69)
  private val kyoto = Point(35.01, 135.77)

  private fun close(a: Number, b: Number, by: Double) =
    assertTrue(abs(a.toDouble() - b.toDouble()) < by, "$a is not $b")

  @Test
  fun showsAllPlacesInTheirRoom() {
    val room = MapRoom(40f, 88f, 40f, 34f)
    val camera = MapCamera.around(listOf(tokyo, kyoto), 380f, 236f, room, 1500.0)!!
    val (a, b) = camera.spot(tokyo, 380f, 236f) to camera.spot(kyoto, 380f, 236f)
    // The way from east to west fills the room, and lies in the middle of its height.
    close(a.x, 340, 0.1)
    close(b.x, 40, 0.1)
    close((a.y + b.y) / 2, 88 + (236 - 88 - 34) / 2, 0.1)
  }

  @Test
  fun aSinglePlaceShowsItsPartOfTheTown() {
    val room = MapRoom(0f, 0f, 0f, 0f)
    val camera = MapCamera.around(listOf(tokyo), 400f, 400f, room, 1500.0)!!
    val edge = Point(tokyo.latitude, tokyo.longitude + 0.75 / 90.4)
    close(camera.spot(edge, 400f, 400f).x, 400, 1.0)
    assertNull(MapCamera.around(emptyList(), 400f, 400f, room, 1500.0))
  }

  @Test
  fun theEngineShowsTheSamePart() {
    val camera = MapCamera.of(kyoto, 11.5)
    close(camera.zoom, 11.5, 1e-6)
    close(camera.center.latitude, kyoto.latitude, 1e-6)
    close(camera.center.longitude, kyoto.longitude, 1e-6)
    close(tokyo.kilometers(kyoto), 364, 5.0)
  }

  @Test
  fun signsThatWouldTouchShareOne() {
    val all =
      listOf(
        Triple("a", Spot(100f, 100f), MapRank.Usual),
        Triple("b", Spot(120f, 110f), MapRank.Usual),
        Triple("c", Spot(110f, 100f), MapRank.Quiet),
        Triple("d", Spot(300f, 100f), MapRank.Quiet),
        Triple("e", Spot(118f, 108f), MapRank.Chosen),
      )
    assertEquals(listOf(listOf("e", "a", "b"), listOf("d")), gather(all).map { it.places })
  }

  @Test
  fun aFlightFromAfarDoesNotMakeAMapOfTheWorld() {
    val all = listOf(tokyo, kyoto, Point(35.7, 139.8), Point(37.6, -122.4))
    assertEquals(3, nearby(all) { it }.size)
    assertEquals(emptyList(), nearby(emptyList<Point>()) { it })
  }
}
