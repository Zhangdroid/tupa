package one.tupa.app

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredHeight
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import one.tupa.account.AccountProblem
import one.tupa.account.PairingLink
import one.tupa.account.ServerAddress
import one.tupa.design.Field
import one.tupa.design.OnPhoto
import one.tupa.design.PageStep
import one.tupa.design.PrimaryButton
import one.tupa.design.QuietButton
import one.tupa.design.SceneCover
import one.tupa.design.Tupa
import one.tupa.design.TupaTokens
import one.tupa.design.arrives
import one.tupa.design.pageChange
import one.tupa.design.tupaText

/** How to set up a server, for people who have none. */
private const val GUIDE = "https://github.com/Zhangdroid/tupa#run-it"

/** Where the ground lies in a tall picture. The words begin below it. */
internal const val GROUND = 0.7f

/**
 * Asks for the server first, then for the account on it. [scene] is the picture above, and [onBack]
 * leads to the pages before it.
 */
@Composable
fun SignIn(scene: String = "arch", onBack: (() -> Unit)? = null) = OnPhoto {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val words = speech.account
  val haptics = LocalHapticFeedback.current
  val scope = rememberCoroutineScope()
  val memory = session.memory
  var address by rememberSaveable { mutableStateOf(memory.read(LAST).orEmpty()) }
  var server by remember { mutableStateOf<ServerAddress?>(null) }
  var email by rememberSaveable { mutableStateOf("") }
  // Never kept, not even while the system stops the app for a while.
  var password by remember { mutableStateOf("") }
  var problem by remember { mutableStateOf<String?>(null) }
  var work by remember { mutableStateOf<Job?>(null) }
  var scanning by rememberSaveable { mutableStateOf(false) }
  val busy = work != null
  val (back, deeper) = pageChange(PageStep.Back) to pageChange(PageStep.Deeper)

  fun run(action: suspend () -> Unit) {
    if (work != null) return
    problem = null
    work = scope.launch {
      try {
        action()
      } catch (error: AccountProblem) {
        problem = words(explain(error))
        haptics.performHapticFeedback(HapticFeedbackType.Reject)
      }
      work = null
    }
  }
  fun connect() {
    if (address.isBlank()) return
    run {
      // Someone without a camera at hand can paste what the code holds.
      if ("/pair#" in address) {
        session.account.signIn(PairingLink.read(address.trim()))
        return@run
      }
      val next = ServerAddress(address)
      session.account.check(next)
      address = next.display
      memory.write(LAST, address)
      server = next
    }
  }
  fun signIn() {
    val at = server ?: return
    if (email.isBlank() || password.isEmpty()) return
    run { session.account.signIn(at, email.trim(), password) }
  }

  SystemBars(light = true)
  BackHandler((server != null || onBack != null) && !busy) {
    problem = null
    if (server == null) onBack?.invoke() else server = null
  }
  BoxWithConstraints(Modifier.fillMaxSize().background(Tupa.colors.page).imePadding()) {
    val density = LocalDensity.current
    val room = maxHeight
    var full by remember { mutableStateOf(room) }
    if (room > full) full = room
    var form by remember { mutableStateOf(0.dp) }
    // The picture stands on the words, and moves up with them when the keyboard comes.
    val top by animateDpAsState((room - form).coerceAtLeast(0.dp), TupaTokens.Motion.morph(), label = "")
    val height = maxOf(maxWidth * 1.39f, (full - form) / GROUND)
    val seen by animateFloatAsState(if (form > 0.dp && room - form > 110.dp) 1f else 0f, label = "")
    SceneCover(
      scene,
      Modifier.fillMaxWidth()
        .requiredHeight(height)
        .align(Alignment.TopCenter)
        .offset(y = top - height * GROUND)
        .alpha(seen),
    )
    Column(
      Modifier.align(Alignment.BottomCenter)
        .verticalScroll(rememberScrollState())
        .onSizeChanged { form = with(density) { it.height.toDp() } }
        .widthIn(max = 480.dp)
        .padding(horizontal = 24.dp)
        .navigationBarsPadding()
        .padding(bottom = 12.dp)
    ) {
      AnimatedContent(
        server,
        transitionSpec = { if (targetState == null) back else deeper },
        label = "step",
      ) { at ->
        if (at == null) {
          Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Heading(
              words("Where is your Tupa?"),
              words("%@ keeps your data on a server you own.", session.app.name),
            )
            Field(
              address,
              { address = it; problem = null },
              words("Server address"),
              Modifier.arrives(2),
              example = "my.example.com",
              enabled = !busy,
              options =
                KeyboardOptions(
                  autoCorrectEnabled = false,
                  keyboardType = KeyboardType.Uri,
                  imeAction = ImeAction.Go,
                ),
              actions = KeyboardActions { connect() },
            )
            Problem(problem)
            PrimaryButton(
              words("Continue"),
              Modifier.arrives(3),
              enabled = address.isNotBlank(),
              busy = busy,
              onClick = ::connect,
            )
            val context = LocalContext.current
            if (remember { context.hasCamera() }) {
              QuietButton(
                words("Scan a code"),
                Modifier.align(Alignment.CenterHorizontally).arrives(4),
                enabled = !busy,
              ) {
                problem = null
                scanning = true
              }
            }
            val guide = LocalUriHandler.current
            QuietButton(
              words("I don't have a server yet"),
              Modifier.align(Alignment.CenterHorizontally).arrives(5),
              weight = 400,
            ) {
              guide.openUri(GUIDE)
            }
          }
        } else {
          val first = remember { FocusRequester() }
          LaunchedEffect(Unit) { first.requestFocus() }
          Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Heading(words("Sign in"), at.display)
            Field(
              email,
              { email = it; problem = null },
              words("Email"),
              Modifier.focusRequester(first).arrives(0),
              enabled = !busy,
              options =
                KeyboardOptions(
                  autoCorrectEnabled = false,
                  keyboardType = KeyboardType.Email,
                  imeAction = ImeAction.Next,
                ),
              fills = ContentType.Username,
            )
            Field(
              password,
              { password = it; problem = null },
              words("Password"),
              Modifier.arrives(1),
              enabled = !busy,
              options =
                KeyboardOptions(
                  autoCorrectEnabled = false,
                  keyboardType = KeyboardType.Password,
                  imeAction = ImeAction.Go,
                ),
              actions = KeyboardActions { signIn() },
              hides = PasswordVisualTransformation(),
              fills = ContentType.Password,
            )
            Problem(problem)
            PrimaryButton(
              words("Sign in"),
              Modifier.arrives(2),
              enabled = email.isNotBlank() && password.isNotEmpty(),
              busy = busy,
              onClick = ::signIn,
            )
          }
        }
      }
    }
    if (scanning) {
      CodeScanner(onClosed = { scanning = false }) { link ->
        scanning = false
        run { session.account.signIn(link) }
      }
    }
    if (server == null) {
      TopShade()
      QuietButton(
        speech.t("front.samples"),
        Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(end = 8.dp).arrives(5),
        enabled = !busy,
      ) {
        session.openSamples(speech.t.language)
      }
    }
  }
}

@Composable
private fun Heading(title: String, detail: String) {
  Column(Modifier.padding(bottom = 10.dp).arrives(1), Arrangement.spacedBy(6.dp)) {
    Text(title, Modifier.semantics { heading() }, style = tupaText(30, 600, tight = true))
    Text(detail, style = tupaText(16, color = Tupa.colors.muted))
  }
}

/** Always takes up one line, which holds nearly every error, so that nothing jumps. */
@Composable
internal fun Problem(text: String?) {
  Box(Modifier.fillMaxWidth().heightIn(min = 20.dp).padding(horizontal = 20.dp)) {
    if (text != null) {
      Text(
        text,
        Modifier.semantics { liveRegion = LiveRegionMode.Assertive },
        style = tupaText(14, color = Tupa.colors.danger),
      )
    }
  }
}

/** What went wrong, for people. */
internal fun explain(problem: AccountProblem): String =
  when (problem) {
    is AccountProblem.Address -> "Enter an address such as my.example.com."
    is AccountProblem.Insecure -> "This address is not secure. Use one that starts with https."
    is AccountProblem.NotTupa -> "There is no Tupa server at this address."
    is AccountProblem.Unreachable ->
      "Could not reach the server. Check the address and your connection."
    is AccountProblem.WrongPassword -> "The email or password is not correct."
    is AccountProblem.PasskeyRequired ->
      "This account needs a passkey, which this app cannot use yet."
    is AccountProblem.NotPairingCode -> "This is not a Tupa sign-in code."
    is AccountProblem.PairingCodeExpired ->
      "This code no longer works. Show a new one and scan it."
    is AccountProblem.TooManyAttempts -> "Too many attempts. Try again in 15 minutes."
    else -> "Something went wrong. Try again."
  }

private const val LAST = "tupa.lastServer"
