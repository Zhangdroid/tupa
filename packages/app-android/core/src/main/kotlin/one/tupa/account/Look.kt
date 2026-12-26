package one.tupa.account

/**
 * How the signed-in person looks in every app: the face they chose, else their photo, else a face of
 * their own. `packages/account/src/look.ts` does the same on the web.
 */
class AccountLook(
  /** Another one for every other look: the face, or the id of the photo. */
  val id: String,
  /** False while they show the face that everyone starts with. */
  val isChosen: Boolean,
  val face: String,
  val photo: ByteArray?,
)

/** [photo] is null until it is here. Then there is nothing to show of it. */
fun lookOf(user: AccountUser, chosen: String?, photo: ByteArray?): AccountLook {
  val face = chosen ?: PersonFace.first(user.id)
  val shown = photo.takeIf { chosen == null && user.photo != null }
  return AccountLook(
    id = if (shown == null) face else user.photo ?: face,
    isChosen = chosen != null || shown != null,
    face = face,
    photo = shown,
  )
}

/**
 * How they look now, asked from the server. What this device remembers may be older than a change on
 * another one, so ask before writing it down where others see it.
 */
suspend fun AccountStore.latestLook(preferences: Preferences): AccountLook? {
  val before = signIn.value ?: return null
  refreshProfile()
  preferences.sync(before.server.origin + "/" + before.user.id) { path, method, body ->
    data(path, method, body = body)
  }
  val user = signIn.value?.user?.takeIf { it.id == before.user.id } ?: return null
  return lookOf(user, preferences[Preferences.Key.Face], photo.value)
}
