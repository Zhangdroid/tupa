package one.tupa.account

import java.io.File
import java.time.Instant
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import one.tupa.records.JoinedZone
import one.tupa.records.replaceWith

@Serializable
data class AccountUser(
  val id: String,
  val email: String,
  val name: String,
  val zoneId: String,
  /** Another one for every new photo. Null without one. */
  val photo: String? = null,
  /** Runs this server. */
  val admin: Boolean? = null,
)

/** What the Tupa apps on one device share. */
@Serializable
data class DeviceSignIn(
  private val origin: String,
  val user: AccountUser,
  internal val deviceKey: String,
) {
  val server: ServerAddress
    get() = ServerAddress(origin)

  /** The same person may have a new name or photo. */
  internal fun isSame(other: DeviceSignIn?) =
    other != null &&
      origin == other.origin &&
      user.id == other.user.id &&
      deviceKey == other.deviceKey

  // A key must never end up in a log.
  override fun toString() = "DeviceSignIn($origin, ${user.id})"
}

/** Keeps the sign-in where only Tupa apps can read it. Throws an [java.io.IOException]. */
interface DeviceVault {
  fun read(): DeviceSignIn?

  fun write(value: DeviceSignIn?)
}

/** One place where the person is signed in. */
@Serializable
data class AccountDevice(
  val id: String,
  val label: String? = null,
  val createdAt: Double = 0.0,
  val lastSeenAt: Double? = null,
  val current: Boolean = false,
)

/** Someone with an account on the server, as the one who runs it sees them. */
@Serializable
data class ServerPerson(
  val id: String,
  val name: String,
  val email: String,
  val createdAt: Double,
  /** Another one for every new photo. */
  val photo: String? = null,
  val face: String? = null,
  /** Files in their own zones. */
  val bytes: Long = 0,
  /** How many of their own zones other people are in. */
  val sharing: Int = 0,
  val zones: List<Zone> = emptyList(),
  /** Zones of theirs that this person is in, and loses with them. */
  val losing: List<Zone> = emptyList(),
  /** The zone whose invitation made the account. */
  val through: String? = null,
  /** A removal that was interrupted. */
  val leaving: Boolean = false,
) {
  @Serializable data class Zone(val id: String, val title: String? = null)

  /** What the invitation was about. */
  val cameWith: String?
    get() = zones.find { it.id == through }?.title

  /** What they can open, unless the invitation names the only one already. */
  val opens: List<String>
    get() = if (zones.size == 1 && cameWith != null) emptyList() else zones.mapNotNull { it.title }
}

/** The sign-in that every Tupa app on this device shares. */
class AccountStore(
  private val vault: DeviceVault,
  /** Where this app keeps the picture of the person. */
  private val folder: File,
  private val deviceName: String,
  private val transport: AccountTransport = NetworkTransport,
) {
  private val shownSignIn = MutableStateFlow(runCatching { vault.read() }.getOrNull())
  private val shownPhoto = MutableStateFlow(readPhoto(shownSignIn.value?.user?.photo))
  val signIn: StateFlow<DeviceSignIn?> = shownSignIn.asStateFlow()

  /** The picture of the person, also without a network. */
  val photo: StateFlow<ByteArray?> = shownPhoto.asStateFlow()

  /** Called after the account was deleted, so that an app erases what it keeps of it. */
  @Volatile var onDeletion: (() -> Unit)? = null

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val lock = Any()
  private var access: String? = null
  private var renewal: Deferred<String>? = null

  /** Picks up a sign-in or sign-out made in another app. Call it when the app comes back. */
  fun refresh() {
    // A vault that cannot be read is not a sign-out.
    runCatching { vault.read() }.onSuccess(::adopt)
  }

  /** Checks that a Tupa server answers, before anyone types a password. */
  suspend fun check(server: ServerAddress) {
    @Serializable class Health(val service: String)
    try {
      val health: Health = client(server).json("/health")
      if (health.service != "tupa-cloud") throw AccountProblem.NotTupa()
    } catch (_: AccountProblem.Rejected) {
      throw AccountProblem.NotTupa()
    }
  }

  @Serializable private class Token(val accessToken: String? = null, val next: String? = null)

  @Serializable private class DeviceKey(val deviceKey: String)

  suspend fun signIn(server: ServerAddress, email: String, password: String) {
    val login: Token =
      try {
        client(server)
          .json("/v1/auth/login", "POST", body = bodyOf("email" to email, "password" to password))
      } catch (error: AccountProblem.Rejected) {
        throw when (error.status) {
          401 -> AccountProblem.WrongPassword()
          429 -> AccountProblem.TooManyAttempts()
          else -> error
        }
      }
    enter(
      server,
      login.accessToken
        ?: throw if (login.next == "passkey") AccountProblem.PasskeyRequired()
        else AccountProblem.NotTupa(),
    )
  }

  /** Turns the session of a sign-in into one that every Tupa app on this device can use. */
  private suspend fun enter(server: ServerAddress, token: String) {
    val client = client(server)
    val user: AccountUser = client.json("/v1/me", token = token)
    val device: DeviceKey =
      client.json("/v1/auth/device", "POST", token, bodyOf("label" to deviceName))
    keep(DeviceSignIn(server.origin, user, device.deviceKey), token)
  }

  private fun keep(value: DeviceSignIn, token: String) {
    vault.write(value)
    adopt(value)
    synchronized(lock) { access = token }
  }

  /** Signs in with the QR code that a signed-in device shows. */
  suspend fun signIn(link: PairingLink) {
    val client = client(link.server)
    val device: DeviceKey =
      try {
        client.json(
          "/v1/auth/device/claim",
          "POST",
          body = bodyOf("code" to link.code, "label" to deviceName),
        )
      } catch (error: AccountProblem.Rejected) {
        throw when (error.status) {
          400 -> AccountProblem.PairingCodeExpired()
          429 -> AccountProblem.TooManyAttempts()
          else -> error
        }
      }
    val token = open(device.deviceKey, client)
    val user: AccountUser = client.json("/v1/me", token = token)
    keep(DeviceSignIn(link.server.origin, user, device.deviceKey), token)
  }

  // Invitations

  /** What an invitation leads to. It changes nothing. */
  suspend fun preview(link: JoinLink): JoinPreview =
    try {
      client(link.server).json("/v1/join/preview", "POST", body = bodyOf("secret" to link.secret))
    } catch (error: AccountProblem.Rejected) {
      throw if (error.status < 500 && error.status != 429) AccountProblem.InvitationEnded()
      else error
    }

  /** Makes an account on the server of the invitation, and signs in to it. */
  suspend fun register(link: JoinLink, name: String, email: String, password: String) {
    val body =
      bodyOf("email" to email, "name" to name, "password" to password, "join" to link.secret)
    val session: Token =
      try {
        client(link.server).json("/v1/auth/register", "POST", body = body)
      } catch (error: AccountProblem.Rejected) {
        throw when {
          error.code == "invalid_invite" -> AccountProblem.InvitationEnded()
          error.status == 409 -> AccountProblem.EmailTaken()
          error.status == 429 -> AccountProblem.TooManyAttempts()
          else -> error
        }
      }
    enter(link.server, session.accessToken ?: throw AccountProblem.NotTupa())
  }

  /** Joins as the signed-in person. Returns the zone that opens. Joining twice does no harm. */
  suspend fun join(link: JoinLink): String {
    @Serializable class Answer(val zoneId: String)
    if (link.server != signIn.value?.server) throw AccountProblem.AccountChanged()
    try {
      return read<Answer>(data("join", "POST", body = bodyOf("secret" to link.secret))).zoneId
    } catch (error: AccountProblem.Rejected) {
      throw if (error.code == "invalid_invite") AccountProblem.InvitationEnded() else error
    }
  }

  /**
   * Makes a link into a zone. [record] stands for the whole zone, [app] is the path of the app on
   * the web, and [label] is what people read before they join.
   */
  suspend fun invite(
    zone: String,
    record: String,
    app: String,
    label: String,
    role: JoinedZone.Role,
  ): ZoneInvite =
    read(
      data(
        "zones/$zone/invites",
        "POST",
        body =
          bodyOf("role" to role.id, "label" to label.take(120), "app" to app, "recordId" to record),
      )
    )

  /** Ends every link into this zone. Whoever joined stays. */
  suspend fun endInvites(zone: String) {
    @Serializable class Item(val id: String)
    @Serializable class Answer(val items: List<Item>)
    for (link in read<Answer>(data("zones/$zone/invites")).items) {
      data("zones/$zone/invites/${link.id}", "DELETE")
    }
  }

  /** Everyone with access to a zone, its owner first. */
  suspend fun members(zone: String): List<ZoneMember> {
    @Serializable class Answer(val items: List<ZoneMember>)
    return read<Answer>(data("zones/$zone/members")).items
  }

  suspend fun setRole(zone: String, member: String, role: JoinedZone.Role) {
    data("zones/$zone/members/$member", "PATCH", body = bodyOf("role" to role.id))
  }

  /** Takes someone out and ends every link. Someone who removes themselves leaves. */
  suspend fun removeMember(zone: String, member: String) {
    data("zones/$zone/members/$member", "DELETE")
  }

  // The people on the server, for the one who runs it

  suspend fun people(): List<ServerPerson> {
    @Serializable class Answer(val items: List<ServerPerson>)
    return read<Answer>(data("me/people")).items
  }

  suspend fun photo(of: ServerPerson): ByteArray = data("me/people/${of.id}/photo")

  /**
   * Erases someone else's account and everything in it. After an answer of 409 or 503 the server
   * has begun, and the same call finishes it.
   */
  suspend fun remove(person: ServerPerson, password: String) {
    try {
      confirming {
        data("me/people/${person.id}", "DELETE", body = bodyOf("password" to password))
      }
    } catch (error: AccountProblem.Rejected) {
      // Another device was faster.
      if (error.code != "person_not_found") throw error
    }
  }

  // Leaving

  /**
   * Signs out every Tupa app on this device. It works offline: the key is erased here even if the
   * server cannot be told.
   */
  suspend fun signOut() {
    val value = signIn.value ?: return
    vault.write(null)
    adopt(null)
    try {
      val client = client(value.server)
      val token = open(value.deviceKey, client)
      client.send("/v1/auth/logout", "POST", token, body = "{}".toByteArray())
    } catch (_: AccountProblem) {
      // The key is gone from here. The person can end the session from another device.
    }
  }

  /** Whether this person runs the server, which has no other owner. */
  suspend fun isOwner(): Boolean {
    @Serializable class Role(val admin: Boolean)
    return read<Role>(data("me")).admin
  }

  /**
   * Erases the account and everything in it from the server. After an answer of 503 the server has
   * begun, and the same call finishes it. [leaving] runs once it is gone, before the screens change.
   */
  suspend fun deleteAccount(password: String, leaving: suspend () -> Unit = {}) {
    confirming { data("me", "DELETE", body = bodyOf("password" to password)) }
    leaving()
    photoFolder.deleteRecursively()
    onDeletion?.invoke()
    vault.write(null)
    adopt(null)
  }

  /** What the server says about the password that confirms a deletion. */
  private inline fun <T> confirming(action: () -> T): T =
    try {
      action()
    } catch (error: AccountProblem.Rejected) {
      throw when {
        error.status == 401 -> AccountProblem.WrongPassword()
        error.status == 429 -> AccountProblem.TooManyAttempts()
        // Only an account without a password is asked for this.
        error.code == "recent_login_required" -> AccountProblem.PasskeyRequired()
        else -> error
      }
    }

  // Requests

  /** Sends a request as the signed-in person. [path] starts after `/v1/`. */
  suspend fun data(
    path: String,
    method: String = "GET",
    zone: String? = null,
    body: ByteArray? = null,
  ): ByteArray {
    val value = signIn.value ?: throw AccountProblem.SignedOut()
    val client = client(value.server)
    suspend fun attempt(token: String): ByteArray {
      val answer = client.send("/v1/$path", method, token, zone, body)
      if (!value.isSame(signIn.value)) throw AccountProblem.AccountChanged()
      return answer
    }
    val token = token(value, rejected = null)
    try {
      return attempt(token)
    } catch (error: AccountProblem.Rejected) {
      // A wrong password is not a sign-in that ran out.
      if (error.status != 401 || error.code == "invalid_credentials") throw error
    }
    return attempt(token(value, rejected = token))
  }

  private fun client(server: ServerAddress) = ServerClient(server, transport)

  private suspend fun open(deviceKey: String, client: ServerClient): String {
    val session: Token =
      client.json("/v1/auth/device/session", "POST", body = bodyOf("deviceKey" to deviceKey))
    return session.accessToken ?: throw AccountProblem.NotTupa()
  }

  /** Everyone who needs a new token waits for the same one. */
  private suspend fun token(value: DeviceSignIn, rejected: String?): String {
    val waiting =
      synchronized(lock) {
        if (!value.isSame(signIn.value)) throw AccountProblem.AccountChanged()
        access?.takeIf { it != rejected }?.let { CompletableDeferred(it) }
          ?: renewal
          ?: scope
            .async { open(value.deviceKey, client(value.server)) }
            .also { renewal = it }
      }
    try {
      val token = waiting.await()
      synchronized(lock) {
        if (!value.isSame(signIn.value)) throw AccountProblem.AccountChanged()
        access = token
        if (renewal === waiting) renewal = null
      }
      return token
    } catch (error: AccountProblem) {
      synchronized(lock) { if (renewal === waiting) renewal = null }
      if (error !is AccountProblem.Rejected || error.status != 401) throw error
      // Another app may have signed in again. Erase only the key that failed.
      val stored = runCatching { vault.read() }.getOrNull()
      if (stored != null && !value.isSame(stored)) {
        adopt(stored)
        throw AccountProblem.AccountChanged()
      }
      val _ = runCatching { vault.write(null) }
      if (value.isSame(signIn.value)) adopt(null)
      throw AccountProblem.SignedOut()
    }
  }

  private fun adopt(value: DeviceSignIn?) {
    synchronized(lock) {
      val before = shownSignIn.value
      if (value == before) return
      if (value?.isSame(before) != true) {
        renewal?.cancel()
        renewal = null
        access = null
      }
      val next = readPhoto(value?.user?.photo)
      // The earlier photo stays until the new one is here.
      if (next != null || value?.user?.photo == null || value.user.id != before?.user?.id) {
        shownPhoto.value = next
      }
      shownSignIn.value = value
    }
  }

  // Profile

  /** Fetches the name and photo, which may have changed on another device. */
  suspend fun refreshProfile() {
    val value = signIn.value ?: return
    val user: AccountUser = read(data("me"))
    if (!value.isSame(signIn.value)) return
    show(user)
    val id = user.photo ?: return
    if (readPhoto(id) != null) return
    val bytes = data("me/photo")
    if (signIn.value?.user?.photo == id) keepPhoto(bytes, id)
  }

  suspend fun rename(name: String) {
    data("me", "PATCH", body = bodyOf("name" to name))
    signIn.value?.user?.let { show(it.copy(name = name)) }
  }

  /** Takes a JPEG, PNG or WebP of at most 256 KB. */
  suspend fun setPhoto(bytes: ByteArray) {
    @Serializable class Answer(val photo: String)
    val answer: Answer = read(data("me/photo", "PUT", body = bytes))
    signIn.value?.user?.let { show(it.copy(photo = answer.photo)) }
    keepPhoto(bytes, answer.photo)
  }

  suspend fun removePhoto() {
    data("me/photo", "DELETE")
    signIn.value?.user?.let { show(it.copy(photo = null)) }
  }

  /** The other apps on this device read it from the vault. */
  private fun show(user: AccountUser) {
    val value = signIn.value ?: return
    if (user.id != value.user.id || user == value.user) return
    // Another app may have signed out meanwhile.
    if (!value.isSame(vault.read())) return refresh()
    val next = value.copy(user = user)
    vault.write(next)
    adopt(next)
  }

  private val photoFolder
    get() = File(folder, "account-photo")

  private fun photoFile(id: String) =
    // The id comes from a server and becomes a file name.
    File(photoFolder, one.tupa.records.sha256(id.toByteArray()))

  private fun readPhoto(id: String?): ByteArray? =
    id?.let { photoFile(it).takeIf(File::exists)?.readBytes() }

  private fun keepPhoto(bytes: ByteArray, id: String) {
    val _ = runCatching {
      photoFolder.deleteRecursively()
      photoFolder.mkdirs()
      photoFile(id).replaceWith(bytes)
    }
    shownPhoto.value = bytes
  }

  // Devices

  /** Where the person is signed in. This device comes first. */
  suspend fun devices(): List<AccountDevice> {
    @Serializable class Answer(val items: List<AccountDevice>)
    return read<Answer>(data("me/sessions")).items.sortedByDescending { it.current }
  }

  /** Ends every Tupa app on a device. */
  suspend fun signOut(device: AccountDevice) {
    data("me/sessions/" + device.id, "DELETE")
  }
}

/** What someone reads before they join. */
@Serializable
data class JoinPreview(
  val label: String,
  val app: String,
  val role: JoinedZone.Role,
  val inviter: JoinedZone.Owner,
  /** Whether someone without an account on this server can make one with the link. */
  val newAccounts: Boolean,
)

/** Someone with access to a zone. */
@Serializable
data class ZoneMember(
  val id: String,
  val name: String,
  /** `owner`, or what the person may do. */
  private val role: String,
) {
  /** Null for the owner. */
  val access: JoinedZone.Role?
    get() = JoinedZone.Role.entries.find { it.id == role }
}

/** A link that brings people into a zone. The server shows it once. */
@Serializable
data class ZoneInvite(
  val id: String,
  val link: String,
  /** In milliseconds. */
  @SerialName("expires") private val ends: Double,
) {
  val until: Instant
    get() = Instant.ofEpochMilli(ends.toLong())
}
