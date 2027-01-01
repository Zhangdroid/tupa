package one.tupa.account

/**
 * How the signed-in person looks in every app: the face they chose, else their photo, else a face of
 * their own. `packages/web/account/src/look.ts` does the same on the web.
 */
class AccountLook(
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
    isChosen = chosen != null || shown != null,
    face = face,
    photo = shown,
  )
}

/** Gives them another face, here and in every app. */
fun Preferences.setLook(face: String) {
  this[Preferences.Key.Face] = face
}

/** The same with a photo. */
suspend fun AccountStore.setLook(photo: ByteArray, preferences: Preferences) {
  setPhoto(photo)
  preferences[Preferences.Key.Face] = null
}
