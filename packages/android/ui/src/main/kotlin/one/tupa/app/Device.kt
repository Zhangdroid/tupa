package one.tupa.app

import android.content.Context
import android.icu.number.Notation
import android.icu.number.NumberFormatter
import android.icu.number.Precision
import android.icu.text.DateIntervalFormat
import android.icu.text.DateTimePatternGenerator
import android.icu.util.Currency
import android.icu.util.DateInterval
import android.icu.util.TimeZone
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.math.BigDecimal
import java.security.KeyStore
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import one.tupa.account.DeviceSignIn
import one.tupa.account.DeviceVault
import one.tupa.account.Memory
import one.tupa.records.tupaJson
import one.tupa.time.Patterns
import one.tupa.time.sharesSign

/** Small things an app remembers. */
class DeviceMemory(context: Context) : Memory {
  private val values = context.getSharedPreferences("tupa", Context.MODE_PRIVATE)

  override fun read(key: String): String? = values.getString(key, null)

  override fun write(key: String, value: String) = values.edit().putString(key, value).apply()
}

/**
 * Keeps the sign-in in a file that only a key inside the hardware of this device can open. The file
 * stays out of backups, because no other device could read it.
 */
class KeystoreVault(context: Context) : DeviceVault {
  private val file = File(context.noBackupFilesDir, "sign-in")

  private fun key(): SecretKey {
    val store = KeyStore.getInstance(STORE).apply { load(null) }
    (store.getKey(NAME, null) as? SecretKey)?.let { return it }
    val use = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE)
      .apply {
        init(
          KeyGenParameterSpec.Builder(NAME, use)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build()
        )
      }
      .generateKey()
  }

  @Synchronized
  override fun read(): DeviceSignIn? {
    if (!file.exists()) return null
    val bytes = file.readBytes()
    val size = bytes[0].toInt()
    val cipher = Cipher.getInstance(CIPHER)
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 1, size))
    val text = cipher.doFinal(bytes, 1 + size, bytes.size - 1 - size).decodeToString()
    return tupaJson.decodeFromString<DeviceSignIn>(text)
  }

  @Synchronized
  override fun write(value: DeviceSignIn?) {
    if (value == null) {
      check(file.delete() || !file.exists()) { "The sign-in is still there" }
      return
    }
    val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.ENCRYPT_MODE, key()) }
    val sealed = cipher.doFinal(tupaJson.encodeToString(value).toByteArray())
    val next = File(file.path + ".new")
    next.writeBytes(byteArrayOf(cipher.iv.size.toByte()) + cipher.iv + sealed)
    check(next.renameTo(file)) { "The sign-in could not be kept" }
  }

  private companion object {
    const val STORE = "AndroidKeyStore"
    const val NAME = "tupa.sign-in"
    const val CIPHER = "AES/GCM/NoPadding"
  }
}

/** How the region of a language writes dates and money, as Android knows it. */
object AndroidPatterns : Patterns {
  override fun best(skeleton: String, locale: Locale): String =
    DateTimePatternGenerator.getInstance(locale).getBestPattern(skeleton)

  override fun range(from: LocalDate, to: LocalDate, skeleton: String, locale: Locale): String {
    fun noon(day: LocalDate) = day.atTime(12, 0).toInstant(ZoneOffset.UTC).toEpochMilli()
    val style = DateIntervalFormat.getInstance(skeleton, locale)
    style.timeZone = TimeZone.GMT_ZONE
    return style.format(DateInterval(noon(from), noon(to)))
  }

  override fun money(
    amount: BigDecimal,
    currency: String,
    digits: Int,
    short: Boolean,
    locale: Locale,
  ): String {
    val style =
      NumberFormatter.withLocale(locale)
        .unit(Currency.getInstance(currency))
        .unitWidth(
          if (sharesSign(currency, locale)) NumberFormatter.UnitWidth.SHORT
          else NumberFormatter.UnitWidth.NARROW
        )
    return if (short) {
      style
        .notation(Notation.compactShort())
        .precision(Precision.minMaxSignificantDigits(1, 3))
        .format(amount)
        .toString()
    } else style.precision(Precision.fixedFraction(digits)).format(amount).toString()
  }
}
