package one.tupa.account

import java.io.File
import java.io.IOException
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import one.tupa.records.fields
import one.tupa.records.text
import one.tupa.records.tupaJson

private class MemoryVault : DeviceVault {
  @Volatile private var value: DeviceSignIn? = null

  override fun read() = value

  override fun write(value: DeviceSignIn?) {
    this.value = value
  }
}

/** The parts of the server that sign-in uses. */
private class FakeServer : AccountTransport {
  private val keys = mutableMapOf<String, String>()
  private val tokens = mutableMapOf<String, String>()
  val codes = mutableMapOf<String, String>()
  val names = mutableMapOf<String, String>()
  private val photos = mutableMapOf<String, ByteArray>()
  private var count = 0
  var opened = 0
  var connected = true
  var twoStep = false
  private var removed = false
  val invitation = "ab".repeat(32)

  fun expireTokens() = tokens.clear()

  fun revokeEverything() {
    tokens.clear()
    keys.clear()
  }

  private fun reply(vararg values: Pair<String, String?>, status: Int = 200) =
    ServerAnswer(status, bodyOf(*values))

  override suspend fun send(request: ServerRequest) = synchronized(this) { answer(request) }

  private fun answer(request: ServerRequest): ServerAnswer {
    if (!connected) throw IOException("offline")
    val body =
      runCatching { tupaJson.parseToJsonElement(request.body!!.decodeToString()).fields }
        .getOrNull()
        .orEmpty()
        .mapValues { it.value.text }
    count++
    when (request.path) {
      "/health" -> return reply("service" to "tupa-cloud")
      "/v1/auth/login" -> {
        if (body["password"] != "correct") {
          return reply("error" to "invalid_credentials", status = 401)
        }
        if (twoStep) return reply("next" to "passkey", status = 202)
        tokens["login$count"] = body["email"]!!
        return reply("accessToken" to "login$count")
      }
      "/v1/auth/device/claim" -> {
        val person =
          codes.remove(body["code"]) ?: return reply("error" to "invalid_code", status = 400)
        keys["device$count"] = person
        return reply("deviceKey" to "device$count", status = 201)
      }
      "/v1/auth/device/session" -> {
        val person =
          keys[body["deviceKey"]] ?: return reply("error" to "invalid_token", status = 401)
        opened++
        tokens["access$count"] = person
        return reply("accessToken" to "access$count")
      }
      "/v1/auth/register" -> {
        if (body["join"] != invitation) return reply("error" to "invalid_invite", status = 400)
        tokens["new$count"] = body["email"]!!
        names[body["email"]!!] = body["name"]!!
        return reply("accessToken" to "new$count", status = 201)
      }
    }
    val person =
      tokens[request.token] ?: return reply("error" to "invalid_token", status = 401)
    fun forget() {
      keys.values.removeAll { it == person }
      tokens.values.removeAll { it == person }
    }
    return when (request.path) {
      "/v1/me" -> {
        if (request.method == "DELETE") {
          if (body["password"] != "correct") {
            return reply("error" to "invalid_credentials", status = 401)
          }
          forget()
          return ServerAnswer(204, ByteArray(0))
        }
        body["name"]?.let { names[person] = it }
        reply(
          "id" to person,
          "email" to person,
          "name" to (names[person] ?: person),
          "zoneId" to "zone-$person",
          "photo" to photos[person]?.let { "photo${it.size}" },
        )
      }
      "/v1/me/photo" ->
        when (request.method) {
          "PUT" -> {
            photos[person] = request.body!!
            reply("photo" to "photo${request.body.size}")
          }
          "DELETE" -> {
            photos -= person
            ServerAnswer(204, ByteArray(0))
          }
          else -> ServerAnswer(200, photos.getValue(person))
        }
      "/v1/join" ->
        if (body["secret"] == invitation) reply("zoneId" to "trip")
        else reply("error" to "invalid_invite", status = 404)
      "/v1/auth/device" -> {
        keys["device$count"] = person
        reply("deviceKey" to "device$count", status = 201)
      }
      "/v1/me/people" -> {
        val ann =
          """{"id":"ann","name":"Ann","email":"ann@example.test","admin":false,"createdAt":1000,"photo":null,"face":null,"bytes":14,"sharing":1,"zones":[{"id":"z","title":"Kyoto","joinedAt":1000}],"through":"z","leaving":false}"""
        ServerAnswer(200, """{"items":[${if (removed) "" else ann}]}""".toByteArray())
      }
      "/v1/me/people/ann" ->
        when {
          body["password"] != "correct" -> reply("error" to "invalid_credentials", status = 401)
          removed -> reply("error" to "person_not_found", status = 404)
          else -> {
            removed = true
            ServerAnswer(204, ByteArray(0))
          }
        }
      "/v1/auth/logout" -> {
        forget()
        ServerAnswer(204, ByteArray(0))
      }
      else -> reply("person" to person)
    }
  }
}

class AccountStoreTest {
  private val server = FakeServer()
  private val vault = MemoryVault()
  private val address = ServerAddress("my.example.com")
  private val folder: File = Files.createTempDirectory("account").toFile()

  @AfterTest fun clean() = folder.deleteRecursively().let {}

  /** Another folder is another app on the same device. */
  private fun app(name: String = "trip") = AccountStore(vault, File(folder, name), "Phone", server)

  private suspend fun signedIn(email: String = "one") =
    app().also { it.signIn(address, email, "correct") }

  private val AccountStore.user
    get() = signIn.value?.user

  private suspend fun AccountStore.person() =
    tupaJson.parseToJsonElement(data("anything").decodeToString()).fields!!["person"].text

  @Test
  fun readsInvitations() {
    val secret = server.invitation
    val web = JoinLink.read("https://my.example.com/join#$secret")
    assertEquals(address, web.server)
    assertEquals("https://my.example.com/join#$secret", web.web)
    val app =
      JoinLink.read("tupa-trip://join?server=https%3A%2F%2Fmy.example.com&secret=$secret")
    assertEquals(web, app)
    for (text in
      listOf(
        "https://my.example.com/join",
        "https://my.example.com/other#$secret",
        "tupa-trip://join?server=http%3A%2F%2Fmy.example.com&secret=$secret",
        "other://join?server=https%3A%2F%2Fmy.example.com&secret=$secret",
        "tupa-trip://join?server=%zz&secret=$secret",
      )) assertFailsWith<AccountProblem>(text) { JoinLink.read(text) }
  }

  @Test
  fun joinsWithANewAccount(): Unit = runBlocking {
    val store = app()
    val link = JoinLink.read("https://my.example.com/join#${server.invitation}")
    store.register(link, "Ken", "ken", "long enough")
    assertEquals("Ken", store.user?.name)
    assertEquals("trip", store.join(link))
    val ended = JoinLink.read("https://my.example.com/join#" + "0".repeat(64))
    assertFailsWith<AccountProblem.InvitationEnded> { store.join(ended) }
    val another = JoinLink.read("https://other.example.com/join#${server.invitation}")
    assertFailsWith<AccountProblem.AccountChanged> { store.join(another) }
    store.signOut()
    assertFailsWith<AccountProblem.InvitationEnded> {
      store.register(ended, "Ken", "ken", "long enough")
    }
  }

  @Test
  fun otherAppsAreSignedInToo() = runBlocking {
    val photos = app()
    val trip = signedIn()
    assertEquals("one", app().user?.email)
    assertNull(photos.user)
    photos.refresh()
    assertEquals("one", photos.person())
    assertEquals("one", trip.person())
  }

  @Test
  fun aScannedCodeSignsInOnce(): Unit = runBlocking {
    val code = "pair_" + "a".repeat(64)
    server.codes[code] = "one"
    val link = PairingLink.read("https://my.example.com/pair#$code")
    assertEquals(address, link.server)
    val trip = app()
    trip.signIn(link)
    assertEquals("one", trip.person())
    assertFailsWith<AccountProblem.PairingCodeExpired> { app().signIn(link) }
    assertEquals("one", vault.read()?.user?.email)
  }

  @Test
  fun otherCodesAreRefused() {
    val code = "pair_" + "a".repeat(64)
    for (text in
      listOf(
        "https://my.example.com/",
        "https://my.example.com/pair#pair_short",
        "hello",
        "https://my.example.com/other#$code",
        "http://my.example.com/pair#$code",
        "https://me:secret@my.example.com/pair#$code",
      )) assertFailsWith<AccountProblem>(text) { PairingLink.read(text) }
  }

  @Test
  fun signingOutEndsEveryAppEvenOffline(): Unit = runBlocking {
    val trip = signedIn()
    val photos = app()
    server.connected = false
    photos.signOut()
    assertNull(vault.read())
    trip.refresh()
    assertNull(trip.user)
    assertFailsWith<AccountProblem.SignedOut> { trip.data("anything") }
  }

  @Test
  fun deletingTheAccountNeedsThePasswordAndLeavesNothing() = runBlocking {
    val trip = signedIn()
    trip.setPhoto("face".toByteArray())
    var erased = 0
    trip.onDeletion = { erased++ }
    assertFailsWith<AccountProblem.WrongPassword> { trip.deleteAccount("guess") }
    assertEquals("one" to 0, trip.user?.email to erased)
    assertEquals(0, server.opened)
    trip.deleteAccount("correct")
    assertNull(trip.user)
    assertNull(trip.photo.value)
    assertEquals(1, erased)
    assertNull(app().user)
  }

  @Test
  fun concurrentRequestsRenewOnce() = runBlocking {
    val trip = signedIn()
    server.expireTokens()
    List(8) { async(Dispatchers.Default) { trip.data("anything") } }.awaitAll()
    assertEquals(1, server.opened)
  }

  @Test
  fun aRevokedSignInEndsAndIsErased() = runBlocking {
    val trip = signedIn()
    server.revokeEverything()
    assertFailsWith<AccountProblem.SignedOut> { trip.data("anything") }
    assertNull(trip.user)
    assertNull(vault.read())
  }

  @Test
  fun requestsNeverMoveToAnotherPerson() = runBlocking {
    val trip = signedIn()
    server.revokeEverything()
    signedIn("two")
    assertFailsWith<AccountProblem.AccountChanged> { trip.data("anything") }
    assertEquals("two", trip.user?.email)
    assertEquals("two", vault.read()?.user?.email)
  }

  @Test
  fun losingTheNetworkKeepsTheSignIn() = runBlocking {
    signedIn()
    server.connected = false
    val trip = app()
    assertFailsWith<AccountProblem.Unreachable> { trip.data("anything") }
    assertEquals("one", trip.user?.email)
  }

  @Test
  fun aPhotoShowsInEveryAppAndOffline() = runBlocking {
    val trip = signedIn()
    val photos = app("photos")
    val picture = "a picture".toByteArray()
    trip.setPhoto(picture)
    assertContentEquals(picture, trip.photo.value)
    photos.refresh()
    assertNull(photos.photo.value)
    photos.refreshProfile()
    assertContentEquals(picture, photos.photo.value)
    server.connected = false
    assertContentEquals(picture, app("photos").photo.value)
  }

  @Test
  fun aNewNameOrPhotoDoesNotEndTheSession() = runBlocking {
    val trip = signedIn()
    trip.rename("Ada")
    assertEquals("Ada" to "Ada", trip.user?.name to vault.read()?.user?.name)
    server.names["one"] = "Ada L"
    trip.refreshProfile()
    assertEquals("Ada L", trip.user?.name)
    assertEquals(0, server.opened)
  }

  @Test
  fun removesSomeoneFromTheServer() = runBlocking {
    val trip = signedIn()
    val ann = trip.people().single()
    assertEquals(Triple("Kyoto", 14L, 1000.0), Triple(ann.cameWith, ann.bytes, ann.createdAt))
    assertFailsWith<AccountProblem.WrongPassword> { trip.remove(ann, "guess") }
    assertEquals("one", trip.user?.email)
    trip.remove(ann, "correct")
    assertEquals(emptyList(), trip.people())
    // Another device was faster.
    trip.remove(ann, "correct")
  }

  @Test
  fun explainsWhySignInFailed() = runBlocking {
    val trip = app()
    assertFailsWith<AccountProblem.WrongPassword> { trip.signIn(address, "one", "wrong") }
    server.twoStep = true
    assertFailsWith<AccountProblem.PasskeyRequired> { trip.signIn(address, "one", "correct") }
    assertNull(vault.read())
  }

  @Test
  fun readsServerAddresses() {
    for ((typed, origin) in
      listOf(
        "my.example.com" to "https://my.example.com",
        " https://My.Example.com/ " to "https://my.example.com",
        "nas.example.com:8443" to "https://nas.example.com:8443",
        "https://my.example.com:443" to "https://my.example.com",
        "localhost:8787" to "http://localhost:8787",
      )) assertEquals(origin, ServerAddress(typed).origin)
    assertFailsWith<AccountProblem.Insecure> { ServerAddress("http://my.example.com") }
    for (text in listOf("", "server", "ftp://my.example.com", "my.example.com/path", "a b.com")) {
      assertFailsWith<AccountProblem.Address>(text) { ServerAddress(text) }
    }
  }
}
