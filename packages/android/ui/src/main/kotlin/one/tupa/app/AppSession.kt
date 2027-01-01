package one.tupa.app

import android.content.Context
import android.os.Build
import java.io.File
import java.time.LocalDate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import one.tupa.account.AccountProblem
import one.tupa.account.AccountStore
import one.tupa.account.AccountTransport
import one.tupa.account.NetworkTransport
import one.tupa.account.DeviceSignIn
import one.tupa.account.DeviceVault
import one.tupa.account.Preferences
import one.tupa.records.RecordServer
import one.tupa.records.RecordStore
import one.tupa.records.ServerFailure
import one.tupa.records.saveAccountCopy
import one.tupa.understanding.Understanding
import one.tupa.world.World

/** What is particular to one app. */
class AppInfo(
  /** `app.` and the path on the web, such as `app.reading`. */
  val id: String,
  /** What people call it, after "Tupa". */
  val name: String,
  /** The record type of a zone header. It finds the zones of this app. */
  val directory: String,
  /** What the app's own record types mean, so that search and an assistant can find them. */
  val types: JsonObject? = null,
  val addSamples: (store: RecordStore, language: String) -> Unit,
)

/**
 * Chooses where records come from: the server of whoever is signed in, or samples that vanish with
 * the app. There is one for the whole app, so turning the phone changes nothing.
 */
class AppSession(
  context: Context,
  val app: AppInfo,
  vault: DeviceVault = KeystoreVault(context.applicationContext),
  transport: AccountTransport = NetworkTransport,
) {
  /** What the screens show. [store] is null while nobody is signed in and no samples are open. */
  class Open(
    val store: RecordStore?,
    val world: World,
    /** Reads sentences into forms. Samples have nobody for it. */
    val understanding: Understanding = Understanding(),
    val isDemo: Boolean = false,
  )

  private val context = context.applicationContext
  private val problems = ProblemWatch(this.context, app)
  val memory = DeviceMemory(this.context)
  val account =
    AccountStore(vault, File(this.context.filesDir, "account"), Build.MODEL, transport)
  val preferences = Preferences(memory)

  private val server = RecordServer { path, method, zone, body ->
    try {
      account.data(path, method, zone, body)
    } catch (error: AccountProblem) {
      throw when (error) {
        is AccountProblem.SignedOut,
        is AccountProblem.AccountChanged -> ServerFailure.SignedOut()
        is AccountProblem.Rejected -> ServerFailure.Refused(error.status)
        is AccountProblem.Unreachable -> ServerFailure.Unreachable()
        else -> ServerFailure.Invalid()
      }
    }
  }

  private val shown = MutableStateFlow(open(account.signIn.value))
  val open: StateFlow<Open> = shown.asStateFlow()

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private var isActive = false
  private var asking: Job? = null

  init {
    account.onDeletion = { erase() }
    scope.launch {
      account.signIn
        .map { it?.server?.origin to it?.user?.id }
        .distinctUntilChanged()
        .collectLatest { person ->
          val signIn = account.signIn.value
          // The first one is open already.
          val isNew = person != opened
          if (isNew) change(open(signIn))
          if (signIn == null) return@collectLatest
          if (isNew) shown.value.understanding.update()
          declare(signIn.server.origin + "/" + signIn.user.id)
        }
    }
    scope.launch {
      // A choice goes out a moment later, together with the next one.
      preferences.choices.collectLatest {
        if (!it.isWaiting) return@collectLatest
        delay(400)
        syncChoices()
      }
    }
  }

  private var opened: Pair<String?, String?> = account.signIn.value.let { it?.server?.origin to it?.user?.id }

  private fun folder(signIn: DeviceSignIn): File {
    // The same person can have an account on two servers.
    val server = signIn.server.origin.toByteArray().joinToString("") { "%02x".format(it) }
    return File(context.filesDir, "servers/$server/${signIn.user.id}")
  }

  /** Everything in the account as one ZIP file. */
  suspend fun saveCopy(to: File) = saveAccountCopy(server, "tupa-${LocalDate.now()}", to)

  private fun open(signIn: DeviceSignIn?): Open {
    if (signIn == null) return Open(null, World(memory))
    val request = World.Request { path, method, body -> account.data(path, method, body = body) }
    return Open(
      RecordStore(
        folder(signIn), signIn.user.id, app.directory, server,
        DeviceSQL(File(folder(signIn), "sync.sqlite")),
      ),
      World(memory, request),
      Understanding(request),
    )
  }

  private fun change(next: Open) {
    shown.value.store?.close()
    opened = account.signIn.value.let { it?.server?.origin to it?.user?.id }
    shown.value = next
    if (isActive) next.store?.resume()
  }

  fun openSamples(language: String) {
    val samples = RecordStore()
    app.addSamples(samples, language)
    change(Open(samples, World(memory), isDemo = true))
  }

  fun leaveSamples() = change(open(account.signIn.value))

  /** The app came to the front. */
  fun resume() {
    isActive = true
    shown.value.store?.resume()
    asking?.cancel()
    asking =
      scope.launch {
        withContext(Dispatchers.IO) { account.refresh() }
        if (account.signIn.value == null) return@launch
        runCatching { account.refreshProfile() }.exceptionOrNull()?.let {
          if (it !is AccountProblem) throw it
        }
        syncChoices()
        problems.send(account)
        // Someone may have chosen a model on another device in the meantime.
        shown.value.understanding.update()
      }
  }

  fun pause() {
    isActive = false
    shown.value.store?.pause()
  }

  private suspend fun syncChoices() {
    val person = account.signIn.value ?: return
    try {
      preferences.sync(person.server.origin + "/" + person.user.id) { path, method, body ->
        account.data(path, method, body = body)
      }
    } catch (_: AccountProblem) {
      // They stay on the device and go out the next time.
    }
  }

  /**
   * Tells the server what the app's record types mean. Once for each person and version, so that
   * taking it out on the server lasts.
   */
  private suspend fun declare(person: String) {
    val types = app.types ?: return
    val manifest =
      JsonObject(
          mapOf("version" to JsonPrimitive(2), "appId" to JsonPrimitive(app.id), "types" to types)
        )
        .toString()
    if (memory.read(TYPES) == "$person $manifest") return
    try {
      val _ = account.data("me/apps/${app.id}", "PUT", body = manifest.toByteArray())
      memory.write(TYPES, "$person $manifest")
    } catch (_: AccountProblem) {
      // The records work without it. The next visit tries again.
    }
  }

  /** Someone who deleted their account leaves nothing on the device either. */
  private fun erase() {
    val (origin, user) = opened
    if (origin == null || user == null) return
    val server = origin.toByteArray().joinToString("") { "%02x".format(it) }
    val folder = File(context.filesDir, "servers/$server/$user")
    shown.value.store?.close()
    folder.deleteRecursively()
    // Its name is the address of the server. Someone else may have records there.
    folder.parentFile?.let { if (it.list().isNullOrEmpty()) it.delete() }
  }

  private companion object {
    const val TYPES = "tupa.types"
  }
}
