package one.tupa.world

import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import one.tupa.account.Memory

private class Server(vararg answers: Pair<String, String>) : World.Request {
  private val answers = answers.toMap()
  val paths = mutableListOf<String>()

  override suspend fun send(path: String, method: String, body: ByteArray?): ByteArray {
    paths += path
    return (answers[path.substringBefore("?")] ?: throw IOException("offline")).toByteArray()
  }
}

private class Notes : Memory {
  private val values = mutableMapOf<String, String>()

  override fun read(key: String) = values[key]

  override fun write(key: String, value: String) = values.set(key, value)
}

class WorldTest {
  @Test
  fun asksForWeatherOnceInHalfAnHour() = runBlocking {
    val server =
      Server(
        "world" to """{"photos":false,"places":false,"weather":true}""",
        "world/weather" to
          """{"now":{"temperature":9,"condition":"partly-cloudy","daylight":true},"days":[],"source":"x"}""",
      )
    val world = World(Notes(), server)
    val now = Instant.now()
    for (later in listOf(0L, 60L)) world.updateWeather(35.0, 135.8, now.plusSeconds(later))
    assertEquals(listOf("world", "world/weather?latitude=35.0&longitude=135.8"), server.paths)
    val known = world.known.value
    assertEquals(WeatherCondition.PartlyCloudy, known.weather(35.0, 135.8)?.now?.condition)
    assertNull(known.weather(35.0, 135.8, now.plusSeconds(7200)))
  }

  @Test
  fun knowsWhatIsUsualBeyondTheForecast() = runBlocking {
    val server =
      Server(
        "world" to """{"photos":false,"weather":true,"weatherDays":true}""",
        "world/weather" to
          """{"now":{"temperature":9,"condition":"clear","daylight":true},"days":[{"day":"2026-05-15","high":20,"low":11,"condition":"rain"}]}""",
        "world/weather/days" to
          """{"days":[{"day":"2026-05-15","high":25,"low":14,"condition":"clear","kind":"usual"},{"day":"2026-05-16","high":26,"low":15,"condition":"clear","kind":"usual"}]}""",
      )
    val world = World(Notes(), server)
    val now = Instant.parse("2026-05-01T12:00:00Z")
    val days = listOf("2026-05-15", "2026-05-16").map(LocalDate::parse)
    assertTrue(world.updateWeather(35.0, 135.0, now))
    // A forecast that reaches every day leaves nothing to ask.
    assertTrue(world.updateWeather(days.take(1), 35.0, 135.0, now))
    assertEquals(2, server.paths.size)
    repeat(2) { assertTrue(world.updateWeather(days, 35.0, 135.0, now)) }
    assertEquals(
      "world/weather/days?end=2026-05-16&latitude=35.0&longitude=135.0&start=2026-05-15",
      server.paths.drop(2).single(),
    )
    val known = world.known.value.weather(days, 35.0, 135.0, now)
    assertEquals(
      listOf(20.0 to WorldWeatherDays.Kind.Forecast, 26.0 to WorldWeatherDays.Kind.Usual),
      days.map { known.getValue(it).run { high to kind } },
    )
    // Offline it says so, to be asked again. An older server has nothing to say.
    assertFalse(World(Notes(), Server()).updateWeather(days, 1.0, 1.0, now))
    val old = Server("world" to """{"weather":true}""")
    assertTrue(World(Notes(), old).updateWeather(days, 1.0, 1.0, now))
    // A plan far outside the trip asks for itself.
    val apart = Server("world" to """{"weatherDays":true}""", "world/weather/days" to """{"days":[]}""")
    World(Notes(), apart).updateWeather(days + days.last().plusYears(1), 1.0, 1.0, now)
    // The forecast reaches the first day.
    assertEquals(3, apart.paths.size)
  }

  @Test
  fun staysEmptyWithoutServiceOrConnection() = runBlocking {
    val server = Server("world" to """{"photos":false,"weather":false}""")
    assertTrue(World(Notes(), server).photos("Kyoto").isEmpty())
    assertEquals(listOf("world"), server.paths)
    val offline = World(Notes(), Server())
    offline.updateWeather(1.0, 1.0)
    assertNull(offline.known.value.weather(1.0, 1.0))
    assertTrue(World(Notes()).photos("Kyoto").isEmpty())
  }

  @Test
  fun keepsRatesForLater() = runBlocking {
    val notes = Notes()
    val server =
      Server(
        "world" to """{"photos":false,"weather":false,"rates":true}""",
        "world/rates" to
          """{"days":[{"day":"2026-05-29","rate":0.0062},{"day":"2026-06-01","rate":0.0064}]}""",
      )
    val world = World(notes, server)
    val need =
      WorldRateNeed("JPY", "USD", LocalDate.parse("2026-05-30"), LocalDate.parse("2026-06-03"))
    repeat(2) { world.updateRates(listOf(need), Instant.parse("2026-07-01T00:00:00Z")) }
    assertEquals(
      listOf("world", "world/rates?end=2026-06-03&from=JPY&start=2026-05-22&to=USD"),
      server.paths,
    )
    // Banks rest on Sundays.
    val sunday = LocalDate.parse("2026-05-31")
    assertEquals(0.0062, world.known.value.rate("JPY", "USD", sunday))
    assertNull(world.known.value.rate("USD", "JPY", sunday))
    assertEquals(0.0064, World(notes).known.value.rate("JPY", "USD", need.end))
  }

  @Test
  fun looksUpASightOnce() = runBlocking {
    val server =
      Server(
        "world" to """{"photos":false,"weather":false,"landmarks":true}""",
        "world/landmark" to """{"item":{"summary":{"text":"A shrine.","url":"https://x.org"}}}""",
      )
    val world = World(Notes(), server)
    repeat(2) { assertEquals("A shrine.", world.landmark("X", 1.0, 2.0, "en")?.summary?.text) }
    assertEquals(2, server.paths.size)
    val old = World(Notes(), Server("world" to """{"photos":true,"weather":true}"""))
    assertNull(old.landmark("X", 1.0, 2.0, "en"))
  }

  @Test
  fun findsPlacesNearAPoint() = runBlocking {
    val server =
      Server(
        "world" to """{"photos":false,"weather":false,"places":true}""",
        "world/places" to """{"items":[{"name":"Nishiki","latitude":35.0,"longitude":135.7}]}""",
      )
    val world = World(Notes(), server)
    assertEquals(emptyList(), world.places("N", "en"))
    assertEquals("Nishiki", world.places("Nishiki", "en", 35.0, 135.8).single().name)
    assertEquals(
      setOf("q=Nishiki", "language=en", "latitude=35.0", "longitude=135.8"),
      server.paths.last().substringAfter('?').split('&').toSet(),
    )
  }

  @Test
  fun escapesWhatAPersonTyped() = runBlocking {
    val server =
      Server("world" to """{"photos":true,"weather":false}""", "world/photos" to """{"items":[]}""")
    val _ = World(Notes(), server).photos(" A&B + 京 ")
    assertEquals("world/photos?q=A%26B%20%2B%20%E4%BA%AC", server.paths.last())
  }

  @Test
  fun sizesAPhotoAndKeepsItsParameters() {
    val photo =
      WorldPhoto(
        id = "a",
        url = "https://images.unsplash.com/p?ixid=9&w=1",
        width = 1,
        height = 1,
        color = "#000000",
        author = "A",
        authorUrl = "https://x.org",
        source = "S",
        sourceUrl = "https://x.org",
      )
    assertEquals(
      "https://images.unsplash.com/p?fit=max&fm=jpg&ixid=9&q=75&w=300",
      photo.address(300),
    )
  }

  @Test
  fun feelsWarmAndCold() {
    assertEquals(listOf(true, false, false, true), listOf(17.9, 18.0, 25.9, 26.0).map { warmth(it) != 0.0 })
    assertEquals(listOf("9°", "48°"), listOf(false, true).map { degreesText(9.0, it) })
    assertEquals(listOf("0°", "−4°"), listOf(-0.3, -4.0).map { degreesText(it, false) })
  }

  @Test
  fun findsAFlight() = runBlocking {
    val server =
      Server(
        "world" to """{"photos":false,"places":false,"weather":false,"flights":true}""",
        "world/flights" to
          """{"items":[{"number":"NH 106","from":{"airport":"Haneda","code":"HND","timeZone":"Asia/Tokyo","day":"2026-12-22","time":"22:55"},"to":{"airport":"Los Angeles","timeZone":"America/Los_Angeles","day":"2026-12-22","time":"15:55"}}],"source":"x","sourceUrl":"https://example.com"}""",
      )
    val world = World(Notes(), server)
    assertTrue(world.offersFlights())
    val found = world.flights("NH 106", LocalDate.parse("2026-12-22"))
    assertEquals("HND", found?.items?.single()?.from?.code)
    assertEquals("world/flights?day=2026-12-22&number=NH%20106", server.paths.last())
    // An older server says nothing about flights, and without a connection nobody answers.
    assertFalse(World(Notes(), Server("world" to """{"photos":false}""")).offersFlights())
    assertFalse(World(Notes(), Server()).offersFlights())
    assertNull(World(Notes(), Server()).flights("NH 106", LocalDate.parse("2026-12-22")))
  }
}
