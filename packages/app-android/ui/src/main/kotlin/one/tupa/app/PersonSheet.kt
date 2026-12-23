package one.tupa.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.core.graphics.createBitmap
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import one.tupa.account.AccountProblem
import one.tupa.account.Crop
import one.tupa.account.PersonFace
import one.tupa.account.Preferences
import one.tupa.design.Field
import one.tupa.design.HoldButton
import one.tupa.design.PageStep
import one.tupa.design.PrimaryButton
import one.tupa.design.QuietButton
import one.tupa.design.Sheet
import one.tupa.design.SoftButton
import one.tupa.design.Tupa
import one.tupa.design.TupaTokens
import one.tupa.design.arrives
import one.tupa.design.pageChange
import one.tupa.design.tupaText

/**
 * The face or photo of the person, and their name. A face counts at once, the name when it is
 * saved. A new photo is cut out in the same place where it will be shown.
 */
@Composable
internal fun PersonSheet(onClosed: () -> Unit) {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val words = speech.account
  val haptics = LocalHapticFeedback.current
  val scope = rememberCoroutineScope()
  val signIn by session.account.signIn.collectAsStateWithLifecycle()
  val user = signIn?.user
  var picture by remember { mutableStateOf<Bitmap?>(null) }
  var crop by remember { mutableStateOf(Crop(0.5f, 0.5f)) }
  var name by rememberSaveable { mutableStateOf(user?.name.orEmpty()) }
  var problem by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }
  val pick = rememberPicturePicker { own ->
    val next = own?.file?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
    if (next == null) problem = words("This photo cannot be opened. Try another.")
    else {
      problem = null
      crop = Crop.first(next.width, next.height)
      picture = next
    }
  }

  fun run(action: suspend () -> Unit) {
    if (busy) return
    busy = true
    problem = null
    scope.launch {
      try {
        action()
      } catch (error: AccountProblem) {
        problem = words(explain(error))
        haptics.performHapticFeedback(HapticFeedbackType.Reject)
      }
      busy = false
    }
  }

  val (back, deeper) = pageChange(PageStep.Back) to pageChange(PageStep.Deeper)
  Sheet(words("About you"), words("Cancel"), onClosed) { dismiss ->
    BackHandler(picture != null) { picture = null }
    AnimatedContent(
      picture,
      transitionSpec = { if (targetState == null) back else deeper },
      contentKey = { it == null },
      label = "person",
    ) { photo ->
      Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(18.dp), Alignment.CenterHorizontally) {
        if (photo != null) {
          CropFrame(photo, crop) { crop = it }
          Text(
            words("Drag and pinch until it fits."),
            textAlign = TextAlign.Center,
            style = tupaText(15, color = Tupa.colors.muted),
          )
          Column(horizontalAlignment = Alignment.CenterHorizontally) {
            PrimaryButton(words("Save"), busy = busy) {
              run {
                session.account.setPhoto(cut(photo, crop))
                // A face would stand in front of it.
                session.preferences[Preferences.Key.Face] = null
                picture = null
              }
            }
            QuietButton(words("Choose another"), Modifier.padding(top = 6.dp), enabled = !busy, onClick = pick)
          }
        } else {
          Nodding(Modifier.arrives(0)) { AccountAvatar(size = 128.dp) }
          Faces(user?.id.orEmpty(), hasPhoto = user?.photo != null, Modifier.arrives(1))
          Photos(user?.photo != null, Modifier.arrives(2), pick) {
            run { session.account.removePhoto() }
          }
          fun rename() {
            val next = name.trim().take(100)
            when (next) {
              "" -> problem = words("Enter your name.")
              user?.name -> dismiss()
              else -> run {
                session.account.rename(next)
                dismiss()
              }
            }
          }
          Field(
            name,
            { name = it; problem = null },
            words("Name"),
            Modifier.arrives(3),
            enabled = !busy,
            options =
              KeyboardOptions(
                capitalization = KeyboardCapitalization.Words,
                imeAction = ImeAction.Done,
              ),
            actions = KeyboardActions { rename() },
            fills = ContentType.PersonFullName,
          )
          PrimaryButton(words("Save"), Modifier.arrives(4), busy = busy, onClick = ::rename)
        }
        Problem(problem)
      }
    }
  }
}

/** It answers a tap with a nod. */
@Composable
private fun Nodding(modifier: Modifier, content: @Composable () -> Unit) {
  val scope = rememberCoroutineScope()
  val turn = remember { Animatable(0f) }
  val calm = Tupa.reduceMotion
  Box(
    modifier
      .graphicsLayer { rotationZ = turn.value }
      .pointerInput(calm) {
        detectTapGestures {
          if (!calm) scope.launch { turn.animateTo(0f, TupaTokens.Motion.lift(), 220f) }
        }
      }
  ) {
    content()
  }
}

@Composable
private fun Faces(id: String, hasPhoto: Boolean, modifier: Modifier) {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val haptics = LocalHapticFeedback.current
  // Nothing is chosen while the photo shows.
  val chosen =
    speech.choices[Preferences.Key.Face] ?: if (hasPhoto) null else PersonFace.first(id)
  Column(
    modifier
      .fillMaxWidth()
      .background(Tupa.colors.field, RoundedCornerShape(28.dp))
      .padding(8.dp)
      .semantics { contentDescription = speech.account("Your face") }
      .selectableGroup(),
    Arrangement.spacedBy(6.dp),
  ) {
    for (row in PersonFace.all.chunked(6)) {
      Row {
        for (face in row) {
          val on = face == chosen
          val size by
            animateFloatAsState(if (on) 1f else 0.86f, TupaTokens.Motion.lift(), label = "face")
          Box(
            Modifier.weight(1f)
              .heightIn(min = 50.dp)
              .selectable(on, interactionSource = null, indication = null, role = Role.RadioButton) {
                haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                session.preferences[Preferences.Key.Face] = face
              },
            Alignment.Center,
          ) {
            if (on) {
              Box(
                Modifier.scale(size)
                  .shadow(4.dp, CircleShape)
                  .size(48.dp)
                  .background(Tupa.colors.floating, CircleShape)
              )
            }
            Box(Modifier.scale(size)) { Emoji(face, 29.dp) }
          }
        }
      }
    }
  }
}

@Composable
private fun Photos(hasPhoto: Boolean, modifier: Modifier, onPick: () -> Unit, onRemove: () -> Unit) {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val words = speech.account
  val hidden = speech.choices[Preferences.Key.Face] != null
  Column(
    modifier.animateContentSize(TupaTokens.Motion.morph()),
    Arrangement.spacedBy(10.dp),
    Alignment.CenterHorizontally,
  ) {
    if (hasPhoto && hidden) {
      SoftButton(words("Use my photo")) { session.preferences[Preferences.Key.Face] = null }
    }
    SoftButton(words(if (hasPhoto) "Choose another" else "Choose a photo"), onClick = onPick)
    if (hasPhoto && !hidden) HoldButton(words("Hold to remove"), small = true, onHeld = onRemove)
  }
}

/** The picture under a round window. */
@Composable
private fun CropFrame(picture: Bitmap, crop: Crop, onChange: (Crop) -> Unit) {
  val label = LocalSpeech.current.account("Your photo")
  val image = remember(picture) { picture.asImageBitmap() }
  val now by rememberUpdatedState(crop)
  Canvas(
    Modifier.size(240.dp)
      .clip(CircleShape)
      .semantics { contentDescription = label }
      .pointerInput(picture) {
        detectTransformGestures { _, way, zoom, _ ->
          val (w, h) = picture.width to picture.height
          onChange(
            now
              .copy(zoom = now.zoom * zoom)
              .inside(w, h)
              .moved(way.x / size.width, way.y / size.height, w, h)
          )
        }
      }
  ) {
    val side = crop.side(picture.width, picture.height)
    drawImage(
      image,
      IntOffset(
        (crop.x * picture.width - side / 2).roundToInt(),
        (crop.y * picture.height - side / 2).roundToInt(),
      ),
      IntSize(side.roundToInt(), side.roundToInt()),
      dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()),
    )
  }
}

/** Sharp at the largest size on any screen, and about 40 KB. */
private suspend fun cut(picture: Bitmap, crop: Crop): ByteArray =
  withContext(Dispatchers.Default) {
    val side = crop.side(picture.width, picture.height)
    val left = crop.x * picture.width - side / 2
    val top = crop.y * picture.height - side / 2
    val out = createBitmap(PHOTO, PHOTO)
    val scale = PHOTO / side
    android.graphics.Canvas(out).apply {
      scale(scale, scale)
      translate(-left, -top)
      drawBitmap(picture, 0f, 0f, android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG))
    }
    ByteArrayOutputStream().also { out.compress(Bitmap.CompressFormat.JPEG, 86, it) }.toByteArray()
  }

private const val PHOTO = 384
