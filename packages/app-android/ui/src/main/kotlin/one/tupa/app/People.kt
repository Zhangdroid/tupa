package one.tupa.app

import android.graphics.BitmapFactory
import android.graphics.drawable.AdaptiveIconDrawable
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.semantics.heading
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import one.tupa.account.AccountProblem
import one.tupa.account.PersonFace
import one.tupa.account.Preferences
import one.tupa.account.ServerPerson
import one.tupa.design.Tupa
import one.tupa.design.TupaTokens
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.RecordStore

// design: the soft colors behind a face, the same in both schemes, as behind a sticker.
private fun behind(face: String) =
  when (PersonFace.tint(face)) {
    PersonFace.Tint.Sky -> Color(0xFFE0F0F7)
    PersonFace.Tint.Leaf -> Color(0xFFD9F0E0)
    PersonFace.Tint.Warm -> Color(0xFFFFE8C9)
    PersonFace.Tint.Lilac -> Color(0xFFF2E0F5)
  }

/** An emoji as a picture. It does not grow with the text of the device. */
@Composable
internal fun Emoji(text: String, size: Dp) {
  val font = with(LocalDensity.current) { size.toSp() }
  Text(text, style = TextStyle(fontSize = font))
}

/** The signed-in person: the face they chose, else their photo, else a face of their own. */
@Composable
fun AccountAvatar(modifier: Modifier = Modifier, size: Dp = TupaTokens.Size.Touch) {
  val session = LocalSession.current
  val signIn by session.account.signIn.collectAsStateWithLifecycle()
  val photo by session.account.photo.collectAsStateWithLifecycle()
  val chosen = LocalSpeech.current.choices[Preferences.Key.Face]
  val face = chosen ?: PersonFace.first(signIn?.user?.id.orEmpty())
  val picture =
    remember(photo, chosen) {
      photo?.takeIf { chosen == null }?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
        ?.asImageBitmap()
    }
  RoundFace(face, picture, modifier, size)
}

@Composable
private fun RoundFace(face: String, picture: ImageBitmap?, modifier: Modifier, size: Dp) {
  Box(modifier.size(size).clip(CircleShape).background(behind(face)), Alignment.Center) {
    if (picture == null) Emoji(face, size * 0.5f)
    else Image(picture, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
  }
}

/** Someone else on the server, with the face or photo they chose. */
@Composable
internal fun ServerPersonAvatar(person: ServerPerson, size: Dp = TupaTokens.Size.Touch) {
  val account = LocalSession.current.account
  val chosen = person.face?.takeIf { it in PersonFace.all }
  val face = chosen ?: PersonFace.first(person.id)
  val hasPhoto = chosen == null && person.photo != null
  // Null while it is on its way. Its place stays empty until then, because another face would flash.
  val photo by
    produceState<Result<ImageBitmap?>?>(null, person.id, person.photo) {
      if (!hasPhoto) return@produceState
      value =
        withContext(Dispatchers.IO) {
          try {
            val bytes = account.photo(person)
            Result.success(BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap())
          } catch (error: AccountProblem) {
            Result.failure(error)
          }
        }
    }
  if (hasPhoto && photo == null) Box(Modifier.size(size))
  else RoundFace(face, photo?.getOrNull(), Modifier, size)
}

/** Stands at the top right of every app and opens the settings. */
@Composable
fun AccountButton(onClick: () -> Unit) {
  val label = LocalSpeech.current.t("settings.title")
  AccountAvatar(
    Modifier.pressable(depth = 0.92f, onClick = onClick).clearAndSetSemantics {
      contentDescription = label
    }
  )
}

/**
 * The icon of the app from the launcher, without the shape that the launcher cuts. The layers of an
 * icon are half again as large as what shows of them.
 */
@Composable
private fun AppMark(modifier: Modifier) {
  val context = LocalContext.current
  val resources = LocalResources.current
  val layers =
    remember(context, resources) {
      val name = context.applicationInfo.icon
      val icon = if (name == 0) null else resources.getDrawable(name, context.theme)
      if (icon is AdaptiveIconDrawable) listOfNotNull(icon.background, icon.foreground)
      else listOfNotNull(icon)
    }
  Canvas(modifier) {
    val (width, height) = size.width.roundToInt() to size.height.roundToInt()
    for (layer in layers) {
      val (x, y) = if (layers.size > 1) width / 4 to height / 4 else 0 to 0
      layer.setBounds(-x, -y, width + x, height + y)
      layer.draw(drawContext.canvas.nativeCanvas)
    }
  }
}

/**
 * The icon of the app and its name after the name of the house, at the top left of its first
 * screen. The house is strong, and the room in it steps back.
 */
@Composable
fun Brand(
  modifier: Modifier = Modifier,
  note: String? = null,
  app: String = LocalSession.current.app.name,
) {
  Row(
    modifier.clearAndSetSemantics {
      contentDescription = listOfNotNull("Tupa $app", note).joinToString()
      heading()
    },
    Arrangement.spacedBy(12.dp),
    Alignment.CenterVertically,
  ) {
    val shape = RoundedCornerShape(11.dp)
    AppMark(Modifier.shadow(3.dp, shape).size(40.dp).clip(shape))
    Column {
      Text(
        buildAnnotatedString {
          withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Tupa") }
          append(" $app")
        },
        style = tupaText(21, tight = true),
      )
      if (note != null) Text(note, style = tupaText(14, color = Tupa.colors.muted))
    }
  }
}

/** What a list says about a person. [zone] holds the file that [assetId] names. */
data class PersonLook(val name: String, val emoji: String?, val assetId: String?, val zone: String)

// design: the tints and animals of `packages/app-web`, which tell people in one list apart.
private val tints =
  listOf(0xFFF2C98C, 0xFFA9CDE0, 0xFFE3B3A6, 0xFFB5CFAE, 0xFFCBBFE0).map { Color(it) }
private val rest = Color(0xFFE7E3D6)
private val animals = listOf("🦊", "🐳", "🐨", "🐥", "🐼", "🦉", "🐢", "🐰")

/** What an app writes for the person who uses it. The name stays when the language changes. */
private val own = setOf("Me", "我", "自分", "나", "Moi", "Ich", "Yo")

/** Whether a name only means the person who uses the app. To anybody else it says nothing. */
fun isOwnWord(name: String) = name in own

/** A picture that lies in a record. Null until it is here. */
@Composable
fun recordPicture(store: RecordStore?, hash: String?, zone: String): ImageBitmap? {
  val picture by
    produceState<ImageBitmap?>(null, store, hash) {
      value =
        withContext(Dispatchers.IO) {
          val bytes = hash?.let { store?.file(it, zone) } ?: return@withContext null
          BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
        }
    }
  return picture
}

/**
 * One person: their own picture or the face that was chosen for them. The one who is signed in
 * looks as in the corner of the app, the others are an animal each.
 */
@Composable
fun Face(look: PersonLook, index: Int, size: Dp = 32.dp) {
  val signIn by LocalSession.current.account.signIn.collectAsStateWithLifecycle()
  val picture = recordPicture(LocalOpen.current.store, look.assetId, look.zone)
  if (look.emoji == null && look.assetId == null) {
    if (look.name in own || look.name == signIn?.user?.name) return AccountAvatar(size = size)
  }
  Box(
    Modifier.size(size).clip(CircleShape).background(tints[index % tints.size]),
    Alignment.Center,
  ) {
    if (picture == null) Emoji(look.emoji ?: animals[index % animals.size], size * 0.54f)
    else Image(picture, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
  }
}

/** Who comes along. More than four people become three and a number. */
@Composable
fun Faces(people: List<PersonLook>, label: String, modifier: Modifier = Modifier, size: Dp = 32.dp) {
  // Large ones stand in a bar, where the name of the page needs room too.
  val most = if (size > 32.dp) 3 else 4
  val shown = if (people.size > most) people.take(most - 1) else people
  Row(
    modifier.clearAndSetSemantics { contentDescription = label },
    Arrangement.spacedBy(size * -0.25f),
  ) {
    shown.forEachIndexed { index, person -> Face(person, index, size) }
    if (people.size > shown.size) {
      Box(Modifier.size(size).background(rest, CircleShape), Alignment.Center) {
        Text(
          "+${people.size - shown.size}",
          style = tupaText(13, 700, TupaTokens.ColorValue.Ink.light),
        )
      }
    }
  }
}
