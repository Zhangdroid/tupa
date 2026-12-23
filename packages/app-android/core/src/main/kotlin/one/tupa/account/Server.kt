package one.tupa.account

import java.io.IOException
import java.net.URI
import java.net.URISyntaxException
import java.time.Duration
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import one.tupa.records.fields
import one.tupa.records.text
import one.tupa.records.tupaJson

sealed class AccountProblem(message: String) : Exception(message) {
  /** The text is not a server address. */
  class Address : AccountProblem("address")

  /** The address uses HTTP outside this device. */
  class Insecure : AccountProblem("insecure")

  /** Something answers at the address, but it is not a Tupa server. */
  class NotTupa : AccountProblem("not_tupa")

  class Unreachable : AccountProblem("unreachable")

  class WrongPassword : AccountProblem("wrong_password")

  /** The account needs a passkey, which apps cannot offer for a person's own server yet. */
  class PasskeyRequired : AccountProblem("passkey_required")

  class TooManyAttempts : AccountProblem("too_many_attempts")

  /** The scanned text is not a sign-in code. */
  class NotPairingCode : AccountProblem("not_pairing_code")

  /** The sign-in code was used before or is too old. */
  class PairingCodeExpired : AccountProblem("pairing_code_expired")

  /** The link of an invitation is too old, was withdrawn or never existed. */
  class InvitationEnded : AccountProblem("invitation_ended")

  /** Someone has an account with this email already. */
  class EmailTaken : AccountProblem("email_taken")

  class SignedOut : AccountProblem("signed_out")

  /** Another app signed in as someone else while this request was running. */
  class AccountChanged : AccountProblem("account_changed")

  /** Any other answer, with the server's code. */
  class Rejected(val status: Int, val code: String) : AccountProblem("rejected_${status}_$code")
}

/** The origin of a person's own server, such as `https://my.example.com`. */
@JvmInline
value class ServerAddress private constructor(val origin: String) {
  /** The short form for people, without `https://`. */
  val display: String
    get() = origin.removePrefix("https://")

  companion object {
    private fun isLoopback(host: String) =
      host.lowercase() in listOf("localhost", "127.0.0.1")

    /** Accepts what a person types: a host alone, with `https://`, or with a trailing slash. */
    operator fun invoke(input: String): ServerAddress {
      var text = input.trim()
      if ("://" !in text) {
        text = (if (isLoopback(text.split(':', '/').first())) "http://" else "https://") + text
      }
      val parts =
        try {
          URI(text)
        } catch (_: URISyntaxException) {
          throw AccountProblem.Address()
        }
      val scheme = parts.scheme?.lowercase()
      val host = parts.host?.lowercase()
      if (
        host.isNullOrEmpty() ||
          parts.rawUserInfo != null ||
          parts.rawQuery != null ||
          parts.rawFragment != null ||
          parts.rawPath !in listOf("", "/") ||
          '.' !in host && !isLoopback(host)
      ) {
        throw AccountProblem.Address()
      }
      // A password must never cross a network in the clear.
      if (scheme == "http" && !isLoopback(host)) throw AccountProblem.Insecure()
      if (scheme != "http" && scheme != "https") throw AccountProblem.Address()
      val usual = if (scheme == "https") 443 else 80
      val port = if (parts.port == -1 || parts.port == usual) "" else ":${parts.port}"
      return ServerAddress("$scheme://$host$port")
    }
  }
}

/** What the QR code on a signed-in device says: the server, and a code that works once. */
data class PairingLink(val server: ServerAddress, internal val code: String) {
  companion object {
    fun read(text: String): PairingLink {
      val (address, code) = text.trim().split("/pair#").takeIf { it.size == 2 } ?: refuse()
      if (!code.matches(Regex("pair_[0-9a-f]{64}")) || "://" !in address) refuse()
      // The address must pass the same checks as a typed one, HTTPS included.
      return PairingLink(ServerAddress(address), code)
    }

    private fun refuse(): Nothing = throw AccountProblem.NotPairingCode()
  }
}

/**
 * An invitation into one thing on someone's server, such as a trip. It is the address that people
 * send, `https://my.example.com/join#…`, or the one that a web page opens an app with,
 * `tupa-trip://join?server=…&secret=…`.
 */
data class JoinLink(val server: ServerAddress, internal val secret: String) {
  /** For the browser, where someone can use another account. */
  val web: String
    get() = "${server.origin}/join#$secret"

  companion object {
    fun read(text: String): JoinLink {
      val address: String
      val secret: String?
      val app = Regex("tupa[a-z-]*://join/?\\?(.*)").matchEntire(text)
      if (app != null) {
        val values =
          try {
            app.groupValues[1].split("&").associate {
              it.substringBefore("=") to
                java.net.URLDecoder.decode(it.substringAfter("=", ""), "UTF-8")
            }
          } catch (_: IllegalArgumentException) {
            // Any web page can open such an address.
            refuse()
          }
        address = values["server"] ?: refuse()
        secret = values["secret"]
      } else {
        address = text.substringBefore("/join#")
        secret = text.substringAfter("/join#", "")
        if ("://" !in address) refuse()
      }
      if (secret == null || !secret.matches(Regex("[0-9a-f]{64}"))) refuse()
      return JoinLink(ServerAddress(address), secret)
    }

    private fun refuse(): Nothing = throw AccountProblem.NotPairingCode()
  }
}

/** One request to the server. `path` starts with a slash. */
class ServerRequest(
  val server: ServerAddress,
  val path: String,
  val method: String = "GET",
  val token: String? = null,
  val zone: String? = null,
  val body: ByteArray? = null,
)

class ServerAnswer(val status: Int, val body: ByteArray)

/** Sends one request. Throws an [IOException] when there is no answer. */
fun interface AccountTransport {
  suspend fun send(request: ServerRequest): ServerAnswer
}

/** Follows no redirects and keeps no cookies, so a key only ever goes to the server itself. */
object NetworkTransport : AccountTransport {
  private val client =
    OkHttpClient.Builder()
      .followRedirects(false)
      .followSslRedirects(false)
      .callTimeout(Duration.ofSeconds(60))
      .connectTimeout(Duration.ofSeconds(20))
      .readTimeout(Duration.ofSeconds(20))
      .build()

  override suspend fun send(request: ServerRequest): ServerAnswer {
    val isFile = request.path.startsWith("/v1/assets/") || request.path == "/v1/me/photo"
    val type = if (isFile) "application/octet-stream" else "application/json"
    val body =
      request.body?.toRequestBody(type.toMediaType())
        // OkHttp insists on a body for these.
        ?: ByteArray(0).toRequestBody().takeIf { request.method in listOf("PUT", "POST", "PATCH") }
    val call =
      client.newCall(
        Request.Builder()
          .url(request.server.origin + request.path)
          .method(request.method, body)
          .header("Cache-Control", "no-cache")
          .apply {
            request.token?.let { header("Authorization", "Bearer $it") }
            request.zone?.let { header("X-Zone-Id", it) }
          }
          .build()
      )
    return suspendCancellableCoroutine { waiting ->
      waiting.invokeOnCancellation { call.cancel() }
      call.enqueue(
        object : Callback {
          override fun onFailure(call: Call, e: IOException) = waiting.resumeWithException(e)

          override fun onResponse(call: Call, response: Response) {
            try {
              waiting.resume(response.use { ServerAnswer(it.code, it.body.bytes()) })
            } catch (error: IOException) {
              waiting.resumeWithException(error)
            }
          }
        }
      )
    }
  }
}

internal class ServerClient(
  private val server: ServerAddress,
  private val transport: AccountTransport,
) {
  suspend fun send(
    path: String,
    method: String = "GET",
    token: String? = null,
    zone: String? = null,
    body: ByteArray? = null,
  ): ByteArray {
    val answer =
      try {
        transport.send(ServerRequest(server, path, method, token, zone, body))
      } catch (_: IOException) {
        throw AccountProblem.Unreachable()
      }
    if (answer.status in 200..299) return answer.body
    val code =
      runCatching { tupaJson.parseToJsonElement(answer.body.decodeToString()).fields?.get("error") }
        .getOrNull()
        .text
    throw AccountProblem.Rejected(answer.status, code ?: "request_failed")
  }

  suspend inline fun <reified T> json(
    path: String,
    method: String = "GET",
    token: String? = null,
    body: ByteArray? = null,
  ): T = read(send(path, method, token, body = body))
}

internal inline fun <reified T> read(bytes: ByteArray): T =
  try {
    tupaJson.decodeFromString(bytes.decodeToString())
  } catch (_: SerializationException) {
    throw AccountProblem.NotTupa()
  } catch (_: IllegalArgumentException) {
    throw AccountProblem.NotTupa()
  }

internal fun bodyOf(vararg values: Pair<String, String?>): ByteArray =
  JsonObject(values.associate { (key, value) -> key to JsonPrimitive(value) })
    .toString()
    .toByteArray()
