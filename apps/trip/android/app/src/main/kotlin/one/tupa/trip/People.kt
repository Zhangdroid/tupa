package one.tupa.trip.app

import android.content.Intent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import one.tupa.account.AccountProblem
import one.tupa.account.PersonFace
import one.tupa.account.Preferences
import one.tupa.account.ZoneMember
import one.tupa.account.lookOf
import one.tupa.account.setLook
import one.tupa.app.AccountAvatar
import one.tupa.app.CropSheet
import one.tupa.app.Face
import one.tupa.app.InvitationSheet
import one.tupa.app.LocalNotices
import one.tupa.app.LocalOpen
import one.tupa.app.LocalSession
import one.tupa.app.LocalSpeech
import one.tupa.app.OwnPicture
import one.tupa.app.PersonLook
import one.tupa.app.rememberPicturePicker
import one.tupa.design.Field
import one.tupa.design.FormGroup
import one.tupa.design.HoldButton
import one.tupa.design.Icon
import one.tupa.design.PrimaryButton
import one.tupa.design.Segments
import one.tupa.design.Sheet
import one.tupa.design.SoftButton
import one.tupa.design.TextRow
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.edgeToEdge
import one.tupa.design.pressable
import one.tupa.design.tupaText
import one.tupa.records.JoinedZone.Role as Access
import one.tupa.records.RecordStore
import one.tupa.trip.OwnLook
import one.tupa.trip.Person
import one.tupa.trip.TripPlan
import one.tupa.trip.addPeople
import one.tupa.trip.claim
import one.tupa.trip.copyLink
import one.tupa.trip.dress
import one.tupa.trip.namesIn
import one.tupa.trip.remove
import one.tupa.trip.rename

/** What a trip should know about the person who uses the app. Null in the samples. */
@Composable
internal fun ownLook(): OwnLook? {
  val account = LocalSession.current.account
  val user = account.signIn.collectAsStateWithLifecycle().value?.user ?: return null
  val photo by account.photo.collectAsStateWithLifecycle()
  val chosen = LocalSpeech.current.choices[Preferences.Key.Face]
  return remember(user, chosen, photo) {
    lookOf(user, chosen, photo).run { OwnLook(user.id, user.name, face, this.photo, isChosen) }
  }
}

private val names =
  KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done)

/** Who comes along. A person opens in place, to change the name and the face, or to leave the trip. */
@Composable
fun PeopleSheet(
  plan: TripPlan,
  store: RecordStore,
  onInvite: () -> Unit,
  onLeft: () -> Unit,
  onClosed: () -> Unit,
) {
  val t = LocalFormats.current.t
  val trip = plan.trip
  val account = LocalSession.current.account
  val isDemo = LocalOpen.current.isDemo
  val notices = LocalNotices.current
  val scope = rememberCoroutineScope()
  val me = account.signIn.collectAsStateWithLifecycle().value?.user?.id
  val isOwner = trip.owner == null
  var opened by remember { mutableStateOf<String?>(null) }
  /** Everyone with access. Nobody while only the owner has it, or without a connection. */
  var members by remember { mutableStateOf(emptyList<ZoneMember>()) }
  /** Without a connection nobody knows who is still in it. */
  var isKnown by remember { mutableStateOf(false) }
  var round by remember { mutableIntStateOf(0) }
  LaunchedEffect(round, trip.zoneId) {
    if (isDemo || me == null) return@LaunchedEffect
    try {
      val all = account.members(trip.zoneId)
      members = all.takeIf { it.size > 1 }.orEmpty()
      isKnown = all.isNotEmpty()
    } catch (_: AccountProblem) {
      // Without a connection the people of the trip still show.
    }
  }
  fun change(action: suspend () -> Unit) {
    scope.launch {
      try {
        action()
      } catch (_: AccountProblem) {
        notices.show(t("common.saveFailed"))
      }
      round++
    }
  }
  fun access(member: ZoneMember): (@Composable () -> Unit)? {
    val role = member.access
    // Only the owner of the trip decides what someone who joined may do.
    if (role == null || !isOwner) return null
    return {
      Segments(
        listOf(Access.Edit to t("invite.edit"), Access.View to t("invite.view")),
        role,
        Modifier.semantics { contentDescription = t("people.access", "name" to member.name) },
      ) {
        change { account.setRole(trip.zoneId, member.id, it) }
      }
      SoftButton(t("people.takeOut"), removes = true) {
        change {
          account.removeMember(trip.zoneId, member.id)
          notices.show(t("people.takenOut", "name" to member.name))
        }
      }
    }
  }

  Sheet(
    t("form.people"),
    t("common.close"),
    onClosed,
    // Only the owner of a trip invites people into it.
    foot =
      if (isOwner) ({ PrimaryButton(t("people.invite"), onClick = onInvite) }) else null,
  ) { dismiss ->
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(16.dp)) {
      FormGroup {
        trip.people.forEachIndexed { index, person ->
          key(person.id) {
            PersonRow(
              plan,
              store,
              person,
              index,
              members.find { it.id == person.member },
              isKnown,
              opened == person.id,
              { member -> access(member) },
            ) {
              opened = person.id.takeIf { it != opened }
            }
          }
        }
        // They joined, but did not say yet which of the people they are.
        for (member in members) {
          if (member.access == null || trip.people.any { it.member == member.id }) continue
          key(member.id) {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 11.dp), Arrangement.spacedBy(12.dp)) {
              // Whoever only looks is never asked.
              val standing = if (member.access == Access.View) "people.joinedView" else "people.waiting"
              Who(PersonLook(member.name, null, null, trip.zoneId), trip.people.size, t(standing))
              access(member)?.invoke()
            }
          }
        }
      }
      if (!trip.readOnly) {
        var added by remember { mutableStateOf("") }
        FormGroup {
          TextRow(
            t("form.addPerson"),
            added,
            { added = it },
            options = names,
            // The keyboard stays for the next name.
            actions =
              KeyboardActions(
                onDone = {
                  store.addPeople(trip, namesIn(added))
                  added = ""
                }
              ),
          )
        }
      }
      if (!isOwner && members.any { it.id == me }) {
        HoldButton(t("people.leave")) {
          scope.launch {
            try {
              account.removeMember(trip.zoneId, me!!)
              dismiss()
              onLeft()
              store.left(trip.zoneId)
              notices.show(t("people.left", "title" to trip.title))
            } catch (_: AccountProblem) {
              notices.show(t("common.saveFailed"))
            }
          }
        }
      }
    }
  }
}

@Composable
private fun Who(
  look: PersonLook,
  index: Int,
  standing: String,
  modifier: Modifier = Modifier,
  end: @Composable () -> Unit = {},
) {
  Row(modifier, Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
    Face(look, index, 46.dp)
    Column(Modifier.weight(1f)) {
      Text(look.name, style = tupaText(17, 600))
      Text(standing, style = tupaText(14, color = Tupa.colors.muted))
    }
    end()
  }
}

@Composable
private fun PersonRow(
  plan: TripPlan,
  store: RecordStore,
  person: Person,
  index: Int,
  member: ZoneMember?,
  isKnown: Boolean,
  open: Boolean,
  access: (ZoneMember) -> (@Composable () -> Unit)?,
  onOpen: () -> Unit,
) {
  val t = LocalFormats.current.t
  val trip = plan.trip
  val notices = LocalNotices.current
  val isMe = person.id == trip.me?.id
  val standing =
    when {
      isMe -> if (trip.owner == null) "people.owner" else "people.you"
      // They joined once, and were taken out or left.
      member == null && isKnown && person.member != null -> "people.tookOut"
      member == null -> "people.notJoined"
      member.access == Access.Edit -> "people.joined"
      member.access == Access.View -> "people.joinedView"
      else -> "people.owner"
    }
  val turn by animateFloatAsState(if (open) 180f else 0f, label = "turn")
  Column(Modifier.fillMaxWidth()) {
    Who(
      trip.look(person),
      index,
      t(standing),
      Modifier.fillMaxWidth()
        .clickable(enabled = !trip.readOnly, role = Role.Button, onClick = onOpen)
        .padding(horizontal = 16.dp, vertical = 11.dp),
    ) {
      if (!trip.readOnly) Icon(TupaIcon.Down, Modifier.rotate(turn), size = 18.dp, color = Tupa.colors.muted)
    }
    AnimatedVisibility(
      open,
      enter = expandVertically(TupaTokens.Motion.morph()) + fadeIn(),
      exit = shrinkVertically(TupaTokens.Motion.morph()) + fadeOut(),
    ) {
      Column(
        Modifier.padding(start = 16.dp, end = 16.dp, top = 2.dp, bottom = 16.dp)
          .animateContentSize(TupaTokens.Motion.morph()),
        Arrangement.spacedBy(12.dp),
      ) {
        var name by remember { mutableStateOf(person.name) }
        // What was typed counts without another tap.
        val rename = { store.rename(trip, person, name) }
        DisposableEffect(Unit) { onDispose { rename() } }
        Field(name, { name = it }, t("people.name"), options = names, actions = KeyboardActions { onOpen() })
        PersonFaces(plan, store, person)
        when {
          member?.access != null -> access(member)?.invoke()
          member != null || trip.people.size < 2 -> Unit
          plan.expenses.none { it.purchase.involves(person.id) } ->
            SoftButton(t("form.remove", "name" to person.name), removes = true) {
              onOpen()
              val undo = store.remove(trip, person.id)
              notices.show(t("common.deleted"), t("common.undo"), undo)
            }
          !isMe -> Text(t("people.kept"), style = tupaText(14, color = Tupa.colors.muted))
        }
      }
    }
  }
}

/** The faces that people choose from everywhere in Tupa, and a photo of their own. */
@Composable
private fun PersonFaces(plan: TripPlan, store: RecordStore, person: Person) {
  val t = LocalFormats.current.t
  val notices = LocalNotices.current
  /** Chosen, but not cut out yet. */
  var photo by remember { mutableStateOf<OwnPicture?>(null) }
  val pick = rememberPicturePicker { own ->
    if (own == null) notices.show(t("photo.unreadable"))
    else photo = own
  }
  val session = LocalSession.current
  val scope = rememberCoroutineScope()
  // Someone looks the same in their trips and in the settings, so one changes the other.
  val signIn by session.account.signIn.collectAsStateWithLifecycle()
  val isMe = signIn != null && person.id == plan.trip.me?.id
  photo?.let { own ->
    CropSheet(person.name, own, { photo = null }) {
      store.dress(plan.trip, person, file = it)
      if (isMe)
        scope.launch {
          try {
            session.account.setLook(it, session.preferences)
          } catch (_: AccountProblem) {
            // Without a connection the server brings it to the account later.
          }
        }
    }
  }
  val ink = Tupa.colors.ink
  Row(
    Modifier.edgeToEdge().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp).semantics {
      contentDescription = t("people.face", "name" to person.name)
    },
    Arrangement.spacedBy(4.dp),
  ) {
    Box(
      Modifier.pressable(depth = 0.92f, onClick = pick)
        .size(48.dp)
        .background(ink.copy(alpha = if (person.assetId == null) 0.06f else 0.14f), CircleShape),
      Alignment.Center,
    ) {
      Icon(TupaIcon.Camera, label = t("photo.choose"))
    }
    for (face in PersonFace.all) {
      val on = person.emoji == face && person.assetId == null
      Box(
        Modifier.selectable(on, interactionSource = null, indication = null, role = Role.RadioButton) {
            store.dress(plan.trip, person, emoji = face)
            if (isMe) session.preferences.setLook(face)
          }
          .size(48.dp)
          .background(ink.copy(alpha = if (on) 0.14f else 0f), CircleShape),
        Alignment.Center,
      ) {
        Text(face, style = TextStyle(fontSize = 25.sp))
      }
    }
  }
}

@Composable
fun InviteSheet(plan: TripPlan, store: RecordStore, onClosed: () -> Unit) {
  val trip = plan.trip
  val own = ownLook()
  InvitationSheet(
    trip.zoneId,
    trip.id,
    "trip",
    trip.title,
    prepare = {
      // "Me" would be someone else for everyone who joins.
      val me = trip.me
      if (own != null && me != null && me.member == null) store.claim(trip, me, own, naming = true)
    },
    onClosed,
  ) {
    SendCopy(plan)
  }
}

/** For someone who wants the plan and not the company. */
@Composable
private fun SendCopy(plan: TripPlan) {
  val t = LocalFormats.current.t
  val context = LocalContext.current
  val link = remember(plan) { plan.copyLink() }
  Column(Modifier.fillMaxWidth().padding(top = 28.dp), Arrangement.spacedBy(8.dp)) {
    Text(t("copy.title"), Modifier.semantics { heading() }, style = tupaText(18, 600))
    Text(
      t(if (link == null) "copy.large" else "copy.body"),
      style = tupaText(16, color = Tupa.colors.muted),
    )
    if (link != null) {
      SoftButton(t("copy.send"), Modifier.padding(top = 6.dp)) {
        val send =
          Intent(Intent.ACTION_SEND)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_SUBJECT, plan.trip.title)
            .putExtra(Intent.EXTRA_TEXT, link)
        context.startActivity(Intent.createChooser(send, null))
      }
    }
  }
}

/**
 * Someone who has just joined says which of the people they are, so that plans and debts are theirs.
 * One tap answers it.
 */
@Composable
fun WhoSheet(plan: TripPlan, store: RecordStore, onClosed: () -> Unit) {
  val t = LocalFormats.current.t
  val trip = plan.trip
  val notices = LocalNotices.current
  val own = ownLook() ?: return
  Sheet(t("who.title"), t("common.close"), onClosed) { dismiss ->
    val be = { person: Person? ->
      store.claim(trip, person, own)
      dismiss()
      notices.show(t("who.welcome", "name" to (person?.name ?: own.name)))
    }
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
      Text(
        t("who.body", "title" to trip.title),
        Modifier.padding(bottom = 8.dp),
        style = tupaText(16, color = Tupa.colors.muted),
      )
      trip.people.forEachIndexed { index, person ->
        if (person.member == null) {
          Choice(person.name, null, { be(person) }) { Face(trip.look(person), index, 46.dp) }
        }
      }
      Choice(own.name, t("who.new"), { be(null) }) { AccountAvatar(size = 46.dp) }
    }
  }
}

@Composable
private fun Choice(name: String, detail: String?, onChoose: () -> Unit, face: @Composable () -> Unit) {
  Row(
    Modifier.fillMaxWidth()
      .pressable(onClick = onChoose)
      .background(Tupa.colors.field, RoundedCornerShape(24.dp))
      .heightIn(min = 70.dp)
      .padding(horizontal = 14.dp, vertical = 10.dp),
    Arrangement.spacedBy(14.dp),
    Alignment.CenterVertically,
  ) {
    face()
    Column(Modifier.weight(1f)) {
      Text(name, style = tupaText(17, 600))
      if (detail != null) Text(detail, style = tupaText(14, color = Tupa.colors.muted))
    }
    Icon(TupaIcon.Right, size = 18.dp, color = Tupa.colors.muted)
  }
}
