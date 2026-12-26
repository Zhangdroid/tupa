package one.tupa.trip.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import one.tupa.account.AccountProblem
import one.tupa.account.Memory
import one.tupa.account.latestLook
import one.tupa.app.LocalOpen
import one.tupa.app.LocalSession
import one.tupa.records.RecordStore
import one.tupa.records.SyncState
import one.tupa.records.tupaJson
import one.tupa.trip.Trip
import one.tupa.trip.dress
import one.tupa.world.widest

/**
 * A trip can come without a photo: an assistant wrote it, or the photos did not answer in time. It
 * gets one as soon as there is one, unless the person chose the drawing.
 */
@Composable
fun Dress(trips: List<Trip>, store: RecordStore) {
  val open = LocalOpen.current
  // Trips whose photo search came back empty. They wait until the app opens again.
  var tried by remember { mutableStateOf(emptySet<String>()) }
  val bare =
    if (open.isDemo) null
    else
      trips.firstOrNull {
        it.photo == null && it.assetId == null && !it.drawn && !it.readOnly &&
          it.destinations.isNotEmpty() && it.id !in tried
      }
  LaunchedEffect(bare?.id) {
    val trip = bare ?: return@LaunchedEffect
    val photo = open.world.photos(trip.destinations.first().searchName()).widest
    if (photo == null) {
      tried = tried + trip.id
      return@LaunchedEffect
    }
    store.dress(trip, photo)
    open.world.use(photo)
  }
}

/** Which look each person of a trip last took over from their account, by the ID of their record. */
private object Seen {
  private const val PLACE = "tupa.trip.looks"
  private val kind = MapSerializer(String.serializer(), String.serializer())

  fun read(memory: Memory): Map<String, String> =
    memory.read(PLACE)?.let { runCatching { tupaJson.decodeFromString(kind, it) }.getOrNull() }.orEmpty()

  fun write(memory: Memory, looks: Map<String, String>) =
    memory.write(PLACE, tupaJson.encodeToString(kind, looks))
}

/**
 * Someone who changes the face or photo of their account looks like that in every trip too, one trip
 * after the other. Only their own devices write it, so nobody else has to look their account up.
 */
@Composable
fun FollowLook(trips: List<Trip>, store: RecordStore) {
  val session = LocalSession.current
  if (LocalOpen.current.isDemo) return
  val own = ownLook() ?: return
  val content by store.content.collectAsStateWithLifecycle()
  val mine = trips.filter { !it.readOnly && it.me?.member == own.member }
  LaunchedEffect(mine.map { it.me }, own.id) {
    val seen = Seen.read(session.memory)
    val next = seen + mine.mapNotNull { it.me }.filter { it.wears(own) }.associate { it.id to own.id }
    if (next != seen) Seen.write(session.memory, next)
  }
  val seen = Seen.read(session.memory)
  // Without a connection it waits for the next one.
  val behind =
    if (content.sync != SyncState.Synced) null
    else mine.firstOrNull { trip -> trip.me!!.isBehind(own, seen[trip.me!!.id]) }
  LaunchedEffect(behind?.me?.id, own.id) {
    val me = behind?.me ?: return@LaunchedEffect
    val latest =
      try {
        val look = session.account.latestLook(session.preferences) ?: return@LaunchedEffect
        look.of(session.account.signIn.value?.user ?: return@LaunchedEffect)
      } catch (_: AccountProblem) {
        return@LaunchedEffect
      }
    if (!me.isBehind(latest, Seen.read(session.memory)[me.id])) return@LaunchedEffect
    store.dress(behind, me, latest.face.takeIf { latest.photo == null }, latest.photo)
  }
}
