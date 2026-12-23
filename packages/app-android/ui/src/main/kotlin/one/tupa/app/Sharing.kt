package one.tupa.app

import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import java.time.Instant
import java.time.ZoneId
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.launch
import one.tupa.account.AccountProblem
import one.tupa.account.JoinLink
import one.tupa.account.JoinPreview
import one.tupa.account.ZoneInvite
import one.tupa.design.Field
import one.tupa.design.Headline
import one.tupa.design.PrimaryButton
import one.tupa.design.QuietButton
import one.tupa.design.Segments
import one.tupa.design.Sheet
import one.tupa.design.Tupa
import one.tupa.design.TupaColors
import one.tupa.design.TupaTokens
import one.tupa.design.tupaText
import one.tupa.records.JoinedZone.Role
import one.tupa.time.day

/** The server shows a link once, so the app keeps it until it closes. */
private val made = ConcurrentHashMap<Pair<String, Role>, ZoneInvite>()

private sealed interface Making {
  data object Now : Making

  data class Ready(val link: ZoneInvite) : Making

  data object Off : Making

  data object Failed : Making
}

/**
 * One link that brings people into a zone. They need no account before: the link makes them one on
 * this server, and it shows them nothing but this zone.
 *
 * [record] stands for the whole zone. Nobody who joins can delete it. [path] is that of the app on
 * the web, such as `trip`, and [label] is what people read before they join. [prepare] runs before
 * the first link is made, for example to write down who the owner is.
 */
@Composable
fun InvitationSheet(
  zone: String,
  record: String,
  path: String,
  label: String,
  prepare: () -> Unit = {},
  onClosed: () -> Unit,
  /** Other ways to share it. */
  more: @Composable () -> Unit = {},
) {
  val open = LocalOpen.current
  val account = LocalSession.current.account
  val speech = LocalSpeech.current
  val t = speech.t
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var role by rememberSaveable { mutableStateOf(Role.Edit) }
  var step by remember { mutableStateOf<Making>(Making.Now) }
  var attempt by remember { mutableIntStateOf(0) }

  LaunchedEffect(role, attempt) {
    if (open.isDemo) return@LaunchedEffect
    val kept = made[zone to role]?.takeIf { it.until > Instant.now() }
    if (kept != null) {
      step = Making.Ready(kept)
      return@LaunchedEffect
    }
    step = Making.Now
    step =
      try {
        prepare()
        // What was made a moment ago may not be on the server yet.
        open.store?.sync()
        val link = account.invite(zone, record, path, label, role)
        made[zone to role] = link
        Making.Ready(link)
      } catch (_: AccountProblem) {
        Making.Failed
      }
  }
  Sheet(t("invite.title"), t("common.close"), onClosed) {
    if (open.isDemo) {
      Text(t("invite.demo"), Modifier.fillMaxWidth().padding(bottom = 12.dp))
      more()
      return@Sheet
    }
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(20.dp), Alignment.CenterHorizontally) {
      Text(
        t("invite.body", "label" to label),
        Modifier.fillMaxWidth(),
        style = tupaText(16, color = Tupa.colors.muted),
      )
      Code(step) { attempt++ }
      Segments(listOf(Role.Edit to t("invite.edit"), Role.View to t("invite.view")), role) { role = it }
      // The sheet does not jump while a link is made.
      Column(
        Modifier.fillMaxWidth().heightIn(min = 144.dp),
        Arrangement.spacedBy(8.dp),
        Alignment.CenterHorizontally,
      ) {
        val link = (step as? Making.Ready)?.link ?: return@Column
        PrimaryButton(t("invite.send")) {
          val send =
            Intent(Intent.ACTION_SEND)
              .setType("text/plain")
              .putExtra(Intent.EXTRA_SUBJECT, label)
              .putExtra(Intent.EXTRA_TEXT, t("invite.message", "label" to label) + "\n" + link.link)
          context.startActivity(Intent.createChooser(send, null))
        }
        val last = speech.days.short(link.until.day(ZoneId.systemDefault()))
        Text(
          // A short month may end with a point of its own.
          t("invite.until", "day" to last).replace("..", "."),
          style = tupaText(14, color = Tupa.colors.muted),
          textAlign = TextAlign.Center,
        )
        QuietButton(t("invite.end")) {
          scope.launch {
            step =
              try {
                account.endInvites(zone)
                for (one in Role.entries) made -= zone to one
                Making.Off
              } catch (_: AccountProblem) {
                Making.Failed
              }
          }
        }
      }
    }
    more()
  }
}

/** Dark on white in both schemes, because cameras expect it. */
@Composable
private fun Code(step: Making, onRetry: () -> Unit) {
  val t = LocalSpeech.current.t
  val ink = TupaColors.Light.ink
  Box(
    Modifier.size(248.dp).background(Color.White, RoundedCornerShape(28.dp)),
    Alignment.Center,
  ) {
    // The last code stays as a shadow below the words.
    var last by remember { mutableStateOf<ZoneInvite?>(null) }
    if (step is Making.Ready) last = step.link
    last?.let {
      val picture = remember(it.link) { codeOf(it.link) }
      Image(
        picture,
        t("invite.code"),
        Modifier.fillMaxSize().padding(22.dp).alpha(if (step is Making.Ready) 1f else 0.08f),
        filterQuality = FilterQuality.None,
      )
    }
    when (step) {
      is Making.Ready -> Unit
      Making.Now -> CircularProgressIndicator(Modifier.size(28.dp), ink, strokeWidth = 2.5.dp)
      else -> {
        val off = step == Making.Off
        Column(
          Modifier.padding(12.dp),
          Arrangement.spacedBy(12.dp),
          Alignment.CenterHorizontally,
        ) {
          Text(
            t(if (off) "invite.off" else "invite.failed"),
            style = tupaText(16, color = ink),
            textAlign = TextAlign.Center,
          )
          PrimaryButton(t(if (off) "invite.another" else "invite.retry"), onClick = onRetry)
        }
      }
    }
  }
}

private fun codeOf(text: String): androidx.compose.ui.graphics.ImageBitmap {
  val hints = mapOf(EncodeHintType.MARGIN to 0, EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M)
  // The smallest picture, one pixel for each square.
  val code = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, hints)
  val ink = TupaColors.Light.ink
  val dark =
    android.graphics.Color.rgb((ink.red * 255).toInt(), (ink.green * 255).toInt(), (ink.blue * 255).toInt())
  val pixels =
    IntArray(code.width * code.height) {
      if (code[it % code.width, it / code.width]) dark else android.graphics.Color.WHITE
    }
  return Bitmap.createBitmap(pixels, code.width, code.height, Bitmap.Config.ARGB_8888).asImageBitmap()
}

private sealed interface Joining {
  data object Looking : Joining

  data class Ready(val preview: JoinPreview) : Joining

  data object Ended : Joining

  data object Unreachable : Joining
}

/**
 * Someone opened an invitation. They read who invites them, make an account or sign in, and join.
 * It lies above all screens, because signing in replaces them. [onJoined] gets the zone that is open
 * to this person now.
 */
@Composable
fun JoinSheet(link: JoinLink, onClosed: () -> Unit, onJoined: (zone: String, label: String) -> Unit) {
  val account = LocalSession.current.account
  val t = LocalSpeech.current.t
  val haptics = LocalHapticFeedback.current
  val scope = rememberCoroutineScope()
  val signIn by account.signIn.collectAsStateWithLifecycle()
  var step by remember { mutableStateOf<Joining>(Joining.Looking) }
  var attempt by remember { mutableIntStateOf(0) }
  var problem by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }

  LaunchedEffect(link, attempt) {
    step = Joining.Looking
    step =
      try {
        Joining.Ready(account.preview(link))
      } catch (_: AccountProblem.InvitationEnded) {
        Joining.Ended
      } catch (_: AccountProblem) {
        Joining.Unreachable
      }
  }
  Sheet("", t("common.close"), onClosed) { dismiss ->
    fun go(preview: JoinPreview, enter: suspend () -> Unit) {
      if (busy) return
      problem = null
      busy = true
      scope.launch {
        try {
          // A first try may have signed in already and then lost the connection.
          if (account.signIn.value == null) enter()
          val zone = account.join(link)
          dismiss()
          onJoined(zone, preview.label)
        } catch (_: AccountProblem.InvitationEnded) {
          step = Joining.Ended
        } catch (error: AccountProblem) {
          problem = t(explainJoining(error))
          haptics.performHapticFeedback(HapticFeedbackType.Reject)
        }
        busy = false
      }
    }
    AnimatedContent(step, label = "step") { now ->
      Column(
        Modifier.fillMaxWidth().animateContentSize(TupaTokens.Motion.morph()),
        Arrangement.spacedBy(18.dp),
      ) {
        when (now) {
          Joining.Looking ->
            Box(Modifier.fillMaxWidth().heightIn(min = 240.dp), Alignment.Center) {
              CircularProgressIndicator(Modifier.size(28.dp), Tupa.colors.ink, strokeWidth = 2.5.dp)
            }
          Joining.Ended -> {
            Headline(t("join.ended"), size = 34)
            Text(t("join.endedBody"), style = tupaText(17, color = Tupa.colors.muted))
            PrimaryButton(t("common.close"), onClick = dismiss)
          }
          Joining.Unreachable -> {
            Text(t("join.unreachable"))
            PrimaryButton(t("join.retry")) { attempt++ }
          }
          is Joining.Ready -> {
            val preview = now.preview
            Headline(t("join.title", "label" to preview.label), size = 34)
            val here = signIn
            if (here != null && here.server != link.server) {
              Elsewhere(here.server.display, preview.label, link.web, dismiss)
              return@Column
            }
            val who = preview.inviter.name.ifEmpty { t("join.someone") }
            Text(t(if (preview.role == Role.Edit) "join.edit" else "join.view", "name" to who))
            if (here == null) Entry(link, preview, problem, busy, { problem = null }) { go(preview, it) }
            else {
              // Any web page can open an invitation, so the address is always there to read.
              Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(link.server.display, style = tupaText(17, 600))
                Text(
                  t("join.as", "name" to here.user.name),
                  style = tupaText(17, color = Tupa.colors.muted),
                )
              }
              Problem(problem)
              PrimaryButton(t("join.join"), busy = busy) { go(preview) {} }
            }
          }
        }
      }
    }
  }
}

/** An app shows one server at a time. */
@Composable
private fun ColumnScope.Elsewhere(server: String, label: String, web: String, dismiss: () -> Unit) {
  val t = LocalSpeech.current.t
  val links = LocalUriHandler.current
  Text(t("join.elsewhere", "server" to server), style = tupaText(17, 600))
  Text(t("join.elsewhereBody", "label" to label), style = tupaText(17, color = Tupa.colors.muted))
  PrimaryButton(t("join.browser")) {
    links.openUri(web)
    dismiss()
  }
}

/** Making an account comes first, because most people who are invited have none. */
@Composable
private fun ColumnScope.Entry(
  link: JoinLink,
  preview: JoinPreview,
  problem: String?,
  busy: Boolean,
  onType: () -> Unit,
  onEnter: (suspend () -> Unit) -> Unit,
) {
  val account = LocalSession.current.account
  val t = LocalSpeech.current.t
  var known by rememberSaveable { mutableStateOf(false) }
  var name by rememberSaveable { mutableStateOf("") }
  var email by rememberSaveable { mutableStateOf("") }
  // Never kept, not even while the system stops the app for a while.
  var password by remember { mutableStateOf("") }
  val signsIn = known || !preview.newAccounts
  val ready =
    email.isNotBlank() && password.length >= (if (signsIn) 1 else 8) && (signsIn || name.isNotBlank())
  val enter = {
    if (ready) {
      onEnter {
        if (signsIn) account.signIn(link.server, email.trim(), password)
        else account.register(link, name.trim(), email.trim(), password)
      }
    }
  }
  Text(
    t(if (preview.newAccounts) "join.account" else "join.signInOnly", "server" to link.server.display),
    style = tupaText(17, color = Tupa.colors.muted),
  )
  Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    if (!signsIn) {
      Field(
        name,
        { name = it; onType() },
        t("join.name"),
        enabled = !busy,
        options =
          KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
        fills = ContentType.PersonFullName,
      )
    }
    Field(
      email,
      { email = it; onType() },
      t("join.email"),
      enabled = !busy,
      options =
        KeyboardOptions(
          autoCorrectEnabled = false,
          keyboardType = KeyboardType.Email,
          imeAction = ImeAction.Next,
        ),
      fills = if (signsIn) ContentType.Username else ContentType.NewUsername,
    )
    Field(
      password,
      { password = it; onType() },
      t(if (signsIn) "join.password" else "join.newPassword"),
      enabled = !busy,
      options =
        KeyboardOptions(
          autoCorrectEnabled = false,
          keyboardType = KeyboardType.Password,
          imeAction = ImeAction.Go,
        ),
      // The keyboard covers the button, so its own key joins too.
      actions = KeyboardActions { enter() },
      hides = PasswordVisualTransformation(),
      fills = if (signsIn) ContentType.Password else ContentType.NewPassword,
    )
  }
  Problem(problem)
  PrimaryButton(t(if (signsIn) "join.signIn" else "join.create"), enabled = ready, busy = busy, onClick = enter)
  if (preview.newAccounts) {
    QuietButton(
      t(if (signsIn) "join.newHere" else "join.haveAccount"),
      Modifier.align(Alignment.CenterHorizontally),
      enabled = !busy,
    ) {
      onType()
      known = !known
    }
  }
}

private fun explainJoining(problem: AccountProblem): String =
  when (problem) {
    is AccountProblem.EmailTaken -> "join.taken"
    is AccountProblem.WrongPassword -> "join.wrong"
    is AccountProblem.TooManyAttempts -> "join.tooMany"
    is AccountProblem.PasskeyRequired -> "join.passkey"
    is AccountProblem.Unreachable -> "join.unreachable"
    else -> "join.failed"
  }
