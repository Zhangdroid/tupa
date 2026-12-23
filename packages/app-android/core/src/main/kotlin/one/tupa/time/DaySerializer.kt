package one.tupa.time

import java.time.DateTimeException
import java.time.LocalDate
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder

/** A day in a record, such as `2027-04-06`. */
typealias Day = @Serializable(DaySerializer::class) LocalDate

object DaySerializer : KSerializer<LocalDate> {
  override val descriptor = PrimitiveSerialDescriptor("one.tupa.time.Day", PrimitiveKind.STRING)

  override fun serialize(encoder: Encoder, value: LocalDate) = encoder.encodeString(value.toString())

  override fun deserialize(decoder: Decoder): LocalDate =
    try {
      LocalDate.parse(decoder.decodeString())
    } catch (error: DateTimeException) {
      throw SerializationException("Not a day", error)
    }
}
