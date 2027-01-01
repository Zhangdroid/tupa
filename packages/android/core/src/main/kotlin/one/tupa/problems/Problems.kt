package one.tupa.problems

import java.io.File
import java.io.IOException
import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/**
 * What broke in the app, as `packages/typescript/schemas/src/problems.ts` describes it. It says where in the code,
 * never what someone was doing: the words of an error stay out, because they can quote a person.
 */
@Serializable
data class ProblemReport(
  val app: String,
  val version: String,
  val system: String,
  /** `crash`, `hang` or `error`. */
  val kind: String,
  val name: String,
  val frames: List<String>,
  val at: Long,
  val count: Int = 1,
  val platform: String = "android",
  val message: String? = null,
  /** Which `mapping.txt` tells the exact lines. The server wants none rather than `null`. */
  @EncodeDefault(EncodeDefault.Mode.NEVER) val build: String? = null,
) {
  internal fun isSame(other: ProblemReport) =
    kind == other.kind && name == other.name && build == other.build && frames.take(5) == other.frames.take(5)
}

private const val MOST = 20
private const val FRAMES = 12
private const val MINUTE = 60_000L
/** The server takes 16 KB. */
private const val ROOM = 14_000

private val json = Json {
  encodeDefaults = true
  ignoreUnknownKeys = true
}

private fun clean(frame: String) =
  frame.replace(Regex("""[^\w@$#<>()\[\]{}.,:*+&?=/ -]"""), "?").take(200)

/**
 * A release build writes the number of its `mapping.txt` where the name of the file belongs, because
 * making the code faster also moves its lines. It stands in the report once, not in every place.
 */
private val mapping = Regex("r8-map-id-([0-9a-f]{1,64})")

fun buildOf(frame: String): String? = mapping.find(frame)?.groupValues?.get(1)

fun withoutBuild(frame: String): String = frame.replace(mapping, "SourceFile")

/** Name and places of what ended the app. The innermost cause says the most. */
fun describe(error: Throwable): Pair<String, List<String>> {
  var cause = error
  // Causes can go in a circle.
  repeat(10) { cause = cause.cause ?: cause }
  val name = cause.javaClass.name.takeIf { it.matches(Regex("""[A-Za-z][\w.$]{0,79}""")) }
  return (name ?: "Error") to cause.stackTrace.take(FRAMES).map { clean(it.toString()) }
}

/** Where the main thread stood when Android gave up waiting for it. */
fun framesOfHang(trace: String): List<String> =
  trace
    .lineSequence()
    .dropWhile { !it.startsWith("\"main\"") }
    .drop(1)
    .takeWhile(String::isNotBlank)
    .map(String::trim)
    .filter { it.startsWith("at ") }
    .take(FRAMES)
    .map { clean(it.removePrefix("at ")) }
    .toList()

/** Keeps reports in a file until the server has them. One fault is one report with a number. */
class ProblemBox(private val file: File, private val now: () -> Long = System::currentTimeMillis) {
  @Serializable
  private data class Kept(
    val items: List<ProblemReport> = emptyList(),
    /** Nothing is sent before. */
    val next: Long = 0,
    /** Up to when Android has told how the app ended. */
    val seen: Long = 0,
  )

  private fun read(): Kept =
    try {
      json.decodeFromString(file.readText())
    } catch (_: IOException) {
      Kept()
    } catch (_: SerializationException) {
      Kept()
    }

  private fun write(kept: Kept) {
    try {
      val _ = file.parentFile?.mkdirs()
      val next = File(file.path + ".next")
      next.writeText(json.encodeToString(kept))
      val _ = next.renameTo(file)
    } catch (_: IOException) {
      // A full disk is no reason to break as well.
    }
  }

  @Synchronized
  fun keep(report: ProblemReport) {
    val kept = read()
    val same = kept.items.find(report::isSame)
    val items =
      if (same != null)
        kept.items - same + report.copy(count = minOf(1000, same.count + report.count))
      else (kept.items + report).take(MOST)
    write(kept.copy(items = items))
  }

  /** Hands on what happened after the last time, and remembers how far that was. */
  @Synchronized
  fun <T> unseen(all: List<T>, time: (T) -> Long): List<T> {
    val kept = read()
    val fresh = all.filter { time(it) > kept.seen }
    if (fresh.isNotEmpty()) write(kept.copy(seen = fresh.maxOf(time)))
    return fresh
  }

  @Synchronized
  private fun take(): List<ProblemReport> {
    val kept = read()
    if (kept.items.isEmpty() || kept.next > now()) return emptyList()
    // Before the request, so an app that ends meanwhile does not ask again at once.
    write(kept.copy(next = now() + 60 * MINUTE))
    var size = 0
    return kept.items.takeWhile {
      size += json.encodeToString(it).length + 1
      size < ROOM
    }
  }

  @Synchronized
  private fun leave(sent: List<ProblemReport>) {
    val kept = read()
    val left =
      kept.items.mapNotNull { one ->
        val count = one.count - (sent.find(one::isSame)?.count ?: 0)
        if (count > 0) one.copy(count = count) else null
      }
    write(kept.copy(items = left, next = now() + 10 * MINUTE))
  }

  @Serializable private class Letter(val items: List<ProblemReport>)

  /**
   * [post] says whether the server is done with them, also when it refused them for good. At most once
   * in ten minutes, and once in an hour while the server does not take them.
   */
  suspend fun send(post: suspend (ByteArray) -> Boolean) {
    val items = take()
    if (items.isNotEmpty() && post(json.encodeToString(Letter(items)).toByteArray())) leave(items)
  }
}
