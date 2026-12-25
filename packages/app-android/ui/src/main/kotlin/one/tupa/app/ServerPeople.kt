package one.tupa.app

import android.content.Context
import android.content.res.Configuration
import android.icu.text.ListFormatter
import android.text.format.Formatter
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Instant
import java.time.ZoneId
import java.util.Locale
import one.tupa.account.AccountProblem
import one.tupa.account.ServerPerson
import one.tupa.design.Fold
import one.tupa.design.RoundButton
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.besideIcon
import one.tupa.design.tupaText
import one.tupa.time.day

/** Who has an account here, for the one who runs the server. */
@Composable
internal fun PeopleFold() {
  val account = LocalSession.current.account
  val words = LocalSpeech.current.account
  val signIn by account.signIn.collectAsStateWithLifecycle()
  val user = signIn?.user?.takeIf { it.admin == true } ?: return
  var people by remember(user.id) { mutableStateOf<List<ServerPerson>?>(null) }
  var problem by remember { mutableStateOf<String?>(null) }
  var leaving by remember { mutableStateOf<ServerPerson?>(null) }
  suspend fun load() {
    try {
      people = account.people()
      problem = null
    } catch (error: AccountProblem) {
      // Those who are shown stay.
      if (people == null) problem = words(explain(error))
    }
  }
  // The line has to know how many there are before someone opens the list.
  LaunchedEffect(user.id) { load() }
  Fold(
    words("People on this server"),
    people?.let { if (it.size > 1) words("%lld people", it.size) else words("Only you") } ?: " ",
    TupaIcon.Person,
  ) {
    LaunchedEffect(Unit) { load() }
    val others = people?.filter { it.id != user.id }
    val hint =
      if (others?.isEmpty() == true) "People you invite, for example to a trip, appear here."
      else "You see who is here and how much space they use, not what they keep."
    Text(
      problem ?: words(hint),
      Modifier.besideIcon(),
      style = tupaText(15, color = if (problem == null) Tupa.colors.muted else Tupa.colors.danger),
    )
    for (person in others.orEmpty()) key(person.id) { PersonRow(person) { leaving = person } }
  }
  leaving?.let { person ->
    RemovePersonSheet(
      person,
      onClosed = { leaving = null },
      onBegun = {
        people = people?.map { if (it.id == person.id) it.copy(leaving = true) else it }
      },
      onRemoved = {
        people = people?.filter { it.id != person.id }
        leaving = null
      },
    )
  }
}

/** “Kyoto” and “Lisbon”. */
@Composable
private fun quoted(titles: List<String>): String? {
  if (titles.isEmpty()) return null
  val speech = LocalSpeech.current
  return ListFormatter.getInstance(speech.days.locale).format(titles.map { speech.account("“%@”", it) })
}

@Composable
private fun PersonRow(person: ServerPerson, onRemove: () -> Unit) {
  val speech = LocalSpeech.current
  val words = speech.account
  val context = LocalContext.current
  val day = Instant.ofEpochMilli(person.createdAt.toLong()).day(ZoneId.systemDefault())
  val date = speech.days.range(day, day)
  val arrival =
    person.cameWith?.let { words("Came with your link to “%@”, %@", it, date) }
      ?: words("Joined %@", date)
  val space =
    when {
      person.leaving -> words("Not fully removed yet")
      person.bytes == 0L -> words("No files")
      else -> words("%@ of files", fileSize(context, person.bytes, speech.days.locale))
    }
  val lines: @Composable (Modifier) -> Unit = { modifier ->
    Column(modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(4.dp)) {
      Text(person.name, style = tupaText(17, 500))
      // A long address breaks after the @ rather than inside a word.
      val opens = quoted(person.opens)?.let { words("Can open %@", it) }
      for (line in listOfNotNull(person.email.replace("@", "@\u200B"), arrival, opens, space)) {
        Text(line, style = tupaText(14, color = Tupa.colors.muted))
      }
    }
  }
  val remove: @Composable () -> Unit = {
    RoundButton(TupaIcon.Trash, words("Remove %@", person.name), onClick = onRemove)
  }
  if (Tupa.largeText) {
    Column(Modifier.padding(vertical = 4.dp), Arrangement.spacedBy(10.dp)) {
      ServerPersonAvatar(person)
      lines(Modifier.fillMaxWidth())
      remove()
    }
  } else {
    Row(Modifier.padding(vertical = 4.dp), Arrangement.spacedBy(12.dp)) {
      ServerPersonAvatar(person)
      lines(Modifier.weight(1f))
      remove()
    }
  }
}

/** The size of files, in the language of the app and not that of the phone. */
private fun fileSize(context: Context, bytes: Long, locale: Locale): String {
  val configuration = Configuration(context.resources.configuration)
  configuration.setLocale(locale)
  return Formatter.formatShortFileSize(context.createConfigurationContext(configuration), bytes)
}

@Composable
private fun RemovePersonSheet(
  person: ServerPerson,
  onClosed: () -> Unit,
  onBegun: () -> Unit,
  onRemoved: () -> Unit,
) {
  val account = LocalSession.current.account
  val speech = LocalSpeech.current
  val words = speech.account
  val context = LocalContext.current
  ErasingSheet(
    title = words("Remove %@", person.name),
    hold = words("Hold to remove for good"),
    busy = words("Removing"),
    refusal = { words(refusal(it)) },
    onClosed = onClosed,
    erase = { password ->
      try {
        account.remove(person, password)
      } catch (error: AccountProblem.Rejected) {
        if (error.status == 409 || error.status == 503) onBegun()
        throw error
      }
      onRemoved()
    },
  ) {
    ErasingText(
      if (person.bytes == 0L)
        words(
          "This erases the account of %@ and everything they keep in every Tupa app on this server. Nobody can bring it back.",
          person.name,
        )
      else
        words(
          "This erases the account of %@ and everything they keep in every Tupa app on this server, with %@ of files. Nobody can bring it back.",
          person.name,
          fileSize(context, person.bytes, speech.days.locale),
        )
    )
    if (person.sharing == 1) {
      ErasingText(
        words("They share one thing with others, such as a trip. It is gone for those people too.")
      )
    } else if (person.sharing > 1) {
      ErasingText(
        words(
          "They share %lld things with others, such as trips. Those are gone for those people too.",
          person.sharing,
        )
      )
    }
    quoted(person.losing.mapNotNull { it.title })?.let {
      ErasingText(words("You lose %@ too, because it belongs to them.", it))
    }
    if (person.zones.isNotEmpty()) {
      val shared = quoted(person.zones.mapNotNull { it.title }) ?: words("what you share with them")
      ErasingText(words("They leave %@. What they added there stays.", shared))
    }
    ErasingText(
      words(
        "All invitation links you sent before stop working, so that they can’t come back through one."
      )
    )
    ErasingText(words("If they want to keep anything, ask them to download a copy first."))
  }
}

private fun refusal(error: AccountProblem) =
  when {
    error is AccountProblem.WrongPassword -> "The password is not correct."
    error is AccountProblem.PasskeyRequired ->
      "Your account has no password. Remove people in a browser, in the settings of your Tupa."
    error is AccountProblem.Rejected && error.status == 503 ->
      "Not everything is gone yet. Hold again to finish."
    error is AccountProblem.Rejected && error.status == 409 ->
      "They have no access any more, but a file of theirs is still on its way. Hold again in a while to finish."
    else -> explain(error)
  }
