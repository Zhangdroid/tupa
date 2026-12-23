package one.tupa.problems

import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonNull
import one.tupa.records.tupaJson
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

class ProblemsTest {
  private var time = 1_798_000_000_000
  private val box = ProblemBox(File(createTempDirectory().toFile(), "problems.json")) { time }
  private val letters = mutableListOf<String>()

  private fun report(name: String = "java.lang.IllegalStateException") =
    ProblemReport("trip", "2.0", "Android 16", "crash", name, listOf("one.tupa.A.b(A.kt:1)"), time)

  private fun send(answer: Boolean) = runBlocking {
    box.send {
      letters += it.decodeToString()
      answer
    }
  }

  @Test
  fun `an error gives its places and never its words`() {
    val (name, frames) =
      describe(RuntimeException("Dinner with Mia", IllegalStateException("Mia, 7 pm")))
    assertEquals("java.lang.IllegalStateException", name)
    assertTrue(frames.first().contains("ProblemsTest"))
    assertFalse(frames.any { "Mia" in it })
  }

  @Test
  fun `the same fault is sent once with a number`() {
    box.keep(report())
    box.keep(report())
    send(true)
    send(true)
    val sent = tupaJson.parseToJsonElement(letters.single()).jsonObject["items"]!!.jsonArray.single()
    assertEquals("2", sent.jsonObject["count"]!!.jsonPrimitive.content)
    // The server asks for these two in every report.
    assertEquals("android", sent.jsonObject["platform"]!!.jsonPrimitive.content)
    assertEquals(JsonNull, sent.jsonObject["message"])
    assertFalse("build" in sent.jsonObject)
  }

  @Test
  fun `a server that is away is asked again after an hour`() {
    box.keep(report())
    send(false)
    time += 50 * 60_000
    send(false)
    assertEquals(1, letters.size)
    time += 11 * 60_000
    send(true)
    assertEquals(2, letters.size)
  }

  @Test
  fun `a letter stays below what the server takes`() {
    repeat(20) { box.keep(report("E$it").copy(frames = List(12) { "x".repeat(190) })) }
    send(true)
    assertTrue(letters.single().length < 16_000)
  }

  @Test
  fun `what Android told once is not told again`() {
    assertEquals(listOf(5L, 9L), box.unseen(listOf(5L, 9L)) { it })
    assertEquals(listOf(12L), box.unseen(listOf(5L, 9L, 12L)) { it })
  }

  @Test
  fun `the number of a release build is said once`() {
    val frame = "one.tupa.A.b(r8-map-id-${"0a".repeat(32)}:12)"
    assertEquals("0a".repeat(32), buildOf(frame))
    assertEquals("one.tupa.A.b(SourceFile:12)", withoutBuild(frame))
  }

  @Test
  fun `a trace gives the main thread`() {
    val trace =
      """
      ----- pid 1 at 2026-12-23 -----
      "Signal Catcher" daemon prio=10
        at other.Thread.run(Other.java:1)

      "main" prio=5 tid=1 Sleeping
        | group="main" sCount=1
        native: #00 pc 000 /apex/libc.so
        at java.lang.Thread.sleep(Native method)
        - sleeping on <0x01> (a java.lang.Object)
        at one.tupa.trip.Plan.draw(Plan.kt:20)

      "later" prio=5
        at other.Thread.run(Other.java:2)
      """
        .trimIndent()
    assertContentEquals(
      listOf("java.lang.Thread.sleep(Native method)", "one.tupa.trip.Plan.draw(Plan.kt:20)"),
      framesOfHang(trace),
    )
    assertEquals(emptyList(), framesOfHang("nonsense"))
  }

  private fun varint(value: Long, out: ByteArrayOutputStream) {
    var left = value
    while (left > 127) {
      out.write((left and 127 or 128).toInt())
      left = left shr 7
    }
    out.write(left.toInt())
  }

  /** A message of numbers, texts and further messages. */
  private fun message(vararg fields: Pair<Int, Any>): ByteArray {
    val out = ByteArrayOutputStream()
    for ((field, value) in fields) {
      if (value is Long) {
        varint(field.toLong() shl 3, out)
        varint(value, out)
      } else {
        val bytes = if (value is String) value.toByteArray() else value as ByteArray
        varint((field.toLong() shl 3) or 2, out)
        varint(bytes.size.toLong(), out)
        out.write(bytes)
      }
    }
    return out.toByteArray()
  }

  @Test
  fun `a tombstone gives the thread that broke`() {
    fun thread(id: Long, vararg frames: ByteArray) =
      message(1 to id, 2 to message(1 to id, *frames.map { 4 to it }.toTypedArray()))
    val bytes =
      message(
        6 to 4200L,
        14 to "Dinner with Mia",
        16 to thread(1, message(1 to 5L, 6 to "/system/lib64/libc.so")),
        16 to
          thread(
            4200,
            message(1 to 0x1a2bL, 6 to "/data/app/x/lib/arm64/libmaplibre.so"),
            message(1 to 9L, 4 to "abort", 6 to "/apex/libc.so"),
          ),
      )
    assertEquals(listOf("libmaplibre.so+0x1a2b", "libc.so abort"), framesOfTombstone(bytes))
    assertEquals(emptyList(), framesOfTombstone(bytes.copyOf(bytes.size - 9)))
  }
}
