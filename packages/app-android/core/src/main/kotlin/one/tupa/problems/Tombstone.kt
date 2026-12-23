package one.tupa.problems

/**
 * What Android wrote down about a crash in C or C++ code, such as the map or the database. It is a
 * protocol buffer, `debuggerd/proto/tombstone.proto` in Android. Only the thread that broke is read, and
 * of it only places in the code: the file also holds memory of the app.
 */
fun framesOfTombstone(bytes: ByteArray): List<String> =
  try {
    val tombstone = Fields(bytes)
    val broken = tombstone.number(6)
    // A map is a list of pairs: 1 is the number of the thread, 2 the thread.
    tombstone
      .all(16)
      .map(::Fields)
      .find { it.number(1) == broken }
      ?.all(2)
      ?.firstOrNull()
      ?.let { Fields(it) }
      ?.all(4)
      .orEmpty()
      .take(12)
      .map { place(Fields(it)) }
  } catch (_: IndexOutOfBoundsException) {
    // Cut off, or written in a way of the future.
    emptyList()
  }

private fun place(frame: Fields): String {
  val library = frame.text(6).substringAfterLast('/')
  val function = frame.text(4)
  val where = if (function.isEmpty()) "+0x%x".format(frame.number(1)) else " $function"
  return (library + where).replace(Regex("""[^\w@$#<>()\[\]{}.,:*+&?=/ -]"""), "?").take(200)
}

/** The fields of one message, by number. */
private class Fields(private val bytes: ByteArray) {
  private val numbers = mutableMapOf<Int, Long>()
  private val parts = mutableMapOf<Int, MutableList<ByteArray>>()
  private var at = 0

  init {
    while (at < bytes.size) {
      val key = varint().toInt()
      val field = key ushr 3
      when (key and 7) {
        0 -> numbers[field] = varint()
        1 -> at += 8
        2 -> {
          val length = varint().toInt()
          if (length < 0 || length > bytes.size - at) throw IndexOutOfBoundsException()
          parts.getOrPut(field, ::mutableListOf).add(bytes.copyOfRange(at, at + length))
          at += length
        }
        5 -> at += 4
        else -> throw IndexOutOfBoundsException()
      }
    }
  }

  private fun varint(): Long {
    var value = 0L
    var shift = 0
    while (true) {
      val byte = bytes[at++].toInt()
      value = value or ((byte and 0x7f).toLong() shl shift)
      if (byte >= 0) return value
      shift += 7
      if (shift > 63) throw IndexOutOfBoundsException()
    }
  }

  fun number(field: Int) = numbers[field] ?: 0
  fun all(field: Int): List<ByteArray> = parts[field].orEmpty()
  fun text(field: Int) = all(field).firstOrNull()?.decodeToString().orEmpty()
}
