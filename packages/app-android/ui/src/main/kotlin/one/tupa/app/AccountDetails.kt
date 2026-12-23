package one.tupa.app

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.CreateDocument
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import java.io.File
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import one.tupa.account.AccountDevice
import one.tupa.account.AccountProblem
import one.tupa.design.Card
import one.tupa.design.Field
import one.tupa.design.Fold
import one.tupa.design.HoldButton
import one.tupa.design.SettingRow
import one.tupa.design.Sheet
import one.tupa.design.SoftButton
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.besideIcon
import one.tupa.design.tupaText
import one.tupa.records.ServerFailure
import one.tupa.time.day

/** What a card is about, and one line that explains it. */
@Composable
internal fun CardTitle(title: String, detail: String) {
  Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
    Text(title, Modifier.semantics { heading() }, style = tupaText(20, 700))
    Text(detail, style = tupaText(15, color = Tupa.colors.muted))
  }
}

/** What people need once in a while takes one line each. Signing out is always in view. */
@Composable
internal fun AccountDetails(onSignOut: () -> Unit, onDeleted: () -> Unit) {
  val words = LocalSpeech.current.account
  Card {
    DataFold(onDeleted)
    DevicesFold()
    PeopleFold()
    HoldButton(words("Hold to sign out"), Modifier.padding(top = 10.dp), onHeld = onSignOut)
  }
}

/** A copy of everything, and the way to erase it. */
@Composable
private fun DataFold(onDeleted: () -> Unit) {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val t = speech.t
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var preparing by remember { mutableStateOf(false) }
  var failed by remember { mutableStateOf(false) }
  var deleting by remember { mutableStateOf(false) }
  // The copy is not encrypted, so none stays behind in the app.
  val copy = remember { File(context.cacheDir, "copy/tupa.zip") }
  val place =
    rememberLauncherForActivityResult(CreateDocument("application/zip")) { target: Uri? ->
      scope.launch {
        failed = target != null && !withContext(Dispatchers.IO) {
          try {
            context.contentResolver.openOutputStream(target, "wt")!!.use { out ->
              copy.inputStream().use { it.copyTo(out) }
            }
            true
          } catch (_: IOException) {
            false
          }
        }
        copy.delete()
        preparing = false
      }
    }
  Fold(t("data.title"), t("data.summary"), TupaIcon.Parcel) {
    SettingRow(
      t("data.copy"),
      Modifier.besideIcon(),
      detail = t(if (failed) "data.failed" else if (preparing) "data.preparing" else "data.hint"),
      isProblem = failed,
    ) {
      SoftButton(t("data.save"), enabled = !preparing) {
        preparing = true
        failed = false
        scope.launch {
          try {
            session.saveCopy(copy)
            place.launch("tupa-${LocalDate.now()}.zip")
          } catch (_: ServerFailure) {
            failed = true
            preparing = false
          } catch (_: IOException) {
            failed = true
            preparing = false
          }
        }
      }
    }
    val words = speech.account
    SettingRow(
      words("Delete account"),
      Modifier.besideIcon(),
      detail = words("Erases everything here, for good."),
    ) {
      SoftButton(words("Delete")) { deleting = true }
    }
  }
  if (deleting) DeleteAccountSheet({ deleting = false }, onDeleted)
}

/** Where the person is signed in, with a way to sign out a lost phone. */
@Composable
private fun DevicesFold() {
  val session = LocalSession.current
  val speech = LocalSpeech.current
  val words = speech.account
  val scope = rememberCoroutineScope()
  var devices by remember { mutableStateOf(emptyList<AccountDevice>()) }
  var problem by remember { mutableStateOf<String?>(null) }
  // This device is known at once and without a connection. The others follow.
  LaunchedEffect(Unit) {
    try {
      devices = session.account.devices()
    } catch (error: AccountProblem) {
      // Without a connection the list would be empty for no reason.
      problem = words(explain(error))
    }
  }
  val here = devices.find { it.current }?.label
  Fold(
    words("Your devices"),
    if (devices.size > 1) words("%lld signed in", devices.size) else here ?: words("This device"),
    TupaIcon.Phone,
  ) {
    Text(
      problem ?: words("Signing out a device ends every Tupa app on it."),
      Modifier.besideIcon(),
      style = tupaText(15, color = if (problem == null) Tupa.colors.muted else Tupa.colors.danger),
    )
    SettingRow(
      here ?: words("This device"),
      detail = if (here == null) null else words("This device"),
      icon = TupaIcon.Phone,
    )
    for (device in devices.filter { !it.current }) {
      val label = device.label?.lowercase().orEmpty()
      SettingRow(
        device.label ?: words("Unnamed device"),
        detail =
          words(
            "Since %@",
            speech.days.short(Instant.ofEpochMilli(device.createdAt.toLong()).day(ZoneId.systemDefault())),
          ),
        icon = if ("phone" in label || "android" in label) TupaIcon.Phone else TupaIcon.Computer,
        lit = false,
      ) {
        HoldButton(words("Hold to end"), small = true) {
          problem = null
          scope.launch {
            try {
              session.account.signOut(device)
              devices = devices - device
            } catch (error: AccountProblem) {
              problem = words(explain(error))
            }
          }
        }
      }
    }
  }
}

@Composable
private fun DeleteAccountSheet(onClosed: () -> Unit, onDeleted: () -> Unit) {
  val session = LocalSession.current
  val words = LocalSpeech.current.account
  val server = remember { session.account.signIn.value?.server?.display.orEmpty() }
  val isOwner by
    produceState(false) {
      value =
        try {
          session.account.isOwner()
        } catch (_: AccountProblem) {
          false
        }
    }
  ErasingSheet(
    title = words("Delete account"),
    hold = words("Hold to delete for good"),
    busy = words("Deleting"),
    refusal = { words(refusal(it)) },
    onClosed = onClosed,
    erase = { session.account.deleteAccount(it, leaving = { onDeleted() }) },
  ) {
    ErasingText(
      words(
        "This erases everything you keep in every Tupa app on %@, also for the people you share it with. Nobody can bring it back.",
        server,
      )
    )
    AnimatedVisibility(isOwner) {
      ErasingText(
        words(
          "You own this server. Without your account, it has to be installed again to get a new owner."
        )
      )
    }
  }
}

/** One paragraph about what will be gone. */
@Composable
internal fun ErasingText(text: String) {
  Text(text, style = tupaText(17, color = Tupa.colors.muted))
}

/** Says in [content] what will be gone, asks for the password and waits for a long press. */
@Composable
internal fun ErasingSheet(
  title: String,
  hold: String,
  busy: String,
  refusal: (AccountProblem) -> String,
  onClosed: () -> Unit,
  erase: suspend (password: String) -> Unit,
  content: @Composable () -> Unit,
) {
  val words = LocalSpeech.current.account
  val haptics = LocalHapticFeedback.current
  val scope = rememberCoroutineScope()
  var password by remember { mutableStateOf("") }
  var problem by remember { mutableStateOf<String?>(null) }
  var erasing by remember { mutableStateOf(false) }
  Sheet(title, words("Cancel"), onClosed) {
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(18.dp)) {
      content()
      Field(
        password,
        { password = it; problem = null },
        words("Your password"),
        enabled = !erasing,
        options =
          KeyboardOptions(
            autoCorrectEnabled = false,
            keyboardType = KeyboardType.Password,
            imeAction = ImeAction.Done,
          ),
        hides = PasswordVisualTransformation(),
        fills = ContentType.Password,
      )
      HoldButton(if (erasing) busy else hold) {
        if (erasing) return@HoldButton
        if (password.isEmpty()) {
          problem = words("Enter your password.")
          return@HoldButton
        }
        erasing = true
        problem = null
        scope.launch {
          try {
            erase(password)
          } catch (error: AccountProblem) {
            problem = refusal(error)
            haptics.performHapticFeedback(HapticFeedbackType.Reject)
            erasing = false
          }
        }
      }
      Problem(problem)
    }
  }
}

private fun refusal(error: AccountProblem) =
  when {
    error is AccountProblem.WrongPassword -> "The password is not correct."
    error is AccountProblem.PasskeyRequired ->
      "This account has no password. Delete it in a browser, in the settings of your Tupa."
    error is AccountProblem.Rejected && error.status == 503 ->
      "Not everything is gone yet. Hold again to finish."
    error is AccountProblem.Rejected && error.status == 409 ->
      "A file is still on its way. Try again in a while."
    else -> explain(error)
  }
