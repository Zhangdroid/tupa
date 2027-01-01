package one.tupa.records

import java.nio.ByteBuffer
import java.util.UUID
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull

/** Reads what newer versions wrote, and leaves out what is not known. */
val tupaJson = Json {
  ignoreUnknownKeys = true
  explicitNulls = false
  encodeDefaults = true
}

/** The fields of a record. Fields that this version of an app does not know stay in it. */
typealias Payload = JsonObject

val JsonElement?.text: String?
  get() = (this as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull

val JsonElement?.whole: Long?
  get() = (this as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull

val JsonElement?.number: Double?
  get() = (this as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull

val JsonElement?.flag: Boolean?
  get() = (this as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull

val JsonElement?.fields: JsonObject?
  get() = this as? JsonObject

val JsonElement?.list: List<JsonElement>?
  get() = this as? JsonArray

/** Reads a part of a record as a class. Null if it does not have that shape. */
inline fun <reified T> JsonElement?.decoded(): T? =
  this?.let { runCatching { tupaJson.decodeFromJsonElement<T>(it) }.getOrNull() }

/** One record, as the server sends it. */
@Serializable
data class Record(
  val id: String,
  val zoneId: String,
  val type: String,
  val source: String? = null,
  val schemaVersion: Int = 1,
  val createdAt: String,
  val updatedAt: String,
  val updatedBy: String,
  /** When each field last changed, so two devices can edit different fields of one record. */
  val clocks: Map<String, String> = emptyMap(),
  val deleted: Boolean = false,
  val payload: Payload,
)

/** Something a screen asks to be saved. */
sealed interface Write {
  /**
   * Give an [id] from [uuid7] when other records in the same write refer to this one. [file] is a
   * small file of this record, such as a photo. The record names it in `assetId`.
   */
  class Create(
    val type: String,
    val payload: Payload,
    val id: String? = null,
    val file: ByteArray? = null,
  ) : Write

  class Update(
    val id: String,
    val patch: Payload,
    val unset: List<String> = emptyList(),
    val file: ByteArray? = null,
  ) : Write

  class Remove(val id: String) : Write

  class Restore(val id: String) : Write
}

/** What a person may do in a zone of someone else, and whose it is. */
@Serializable
data class JoinedZone(val role: Role, val owner: Owner) {
  @Serializable
  enum class Role(val id: String) {
    @SerialName("edit") Edit("edit"),
    @SerialName("view") View("view"),
  }

  @Serializable data class Owner(val name: String)
}

private object Ids {
  private var time = 0L
  private var count = 0

  @Synchronized
  fun next(now: Long, random: Int): Pair<Long, Int> {
    if (now > time) {
      time = now
      // Starting in the lower half leaves room to count up.
      count = random and 0x7FF
    } else if (count == 0xFFF) {
      time += 1
      count = 0
    } else {
      count += 1
    }
    return time to count
  }
}

/** A UUIDv7. Ids made by one app sort in the order they were made, also within a millisecond. */
fun uuid7(): String {
  val random = UUID.randomUUID()
  val (time, count) =
    Ids.next(System.currentTimeMillis(), (random.mostSignificantBits ushr 32).toInt())
  val bytes = ByteBuffer.allocate(16)
  bytes.putLong((time shl 16) or 0x7000L or count.toLong())
  // The other half of a random UUID has the variant bits already.
  bytes.putLong(random.leastSignificantBits)
  bytes.flip()
  return UUID(bytes.long, bytes.long).toString()
}
