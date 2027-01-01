import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// Who comes along. A person opens in place, to change the name or to leave the trip.
struct PeopleSheet: View {
  let plan: TripPlan
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var opened: String?
  @State private var name = ""
  @State private var added = ""
  @FocusState private var adding: Bool
  @Environment(AccountStore.self) private var account
  @Environment(Router.self) private var router
  /// Everyone with access. Nobody while only the owner has it, or without a connection.
  @State private var members: [ZoneMember] = []
  /// Without a connection nobody knows who is still in it.
  @State private var isKnown = false
  @State private var inviting = false
  /// Whose photo was just chosen and is not cut out yet.
  @State private var cropping: Cropping?
  private struct Cropping: Identifiable {
    let person: Person
    let photo: Data
    var id: String { person.id }
  }

  private var motion: Animation? { reduceMotion ? nil : .smooth(duration: 0.38) }

  var body: some View {
    GlassSheet(t("form.people"), close: t("common.close")) {
      ScrollViewReader { reader in
        ScrollView {
          VStack(alignment: .leading, spacing: 18) {
            cover
            VStack(spacing: 0) {
              ForEach(Array(plan.people.enumerated()), id: \.element.id) { index, person in
                if index > 0 { separator }
                row(person, index).id(person.id)
              }
              ForEach(strangers) { member in
                separator
                stranger(member)
              }
            }
            .padding(.horizontal, 14)
            .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
            if !plan.readOnly { entry }
            if plan.owner != nil, let me = members.first(where: { $0.id == account.user?.id }) {
              HoldButton(t("people.leave")) { leave(as: me) }.frame(maxWidth: .infinity)
            }
          }
          .padding(.horizontal, 20).padding(.bottom, 24)
        }
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: opened) { _, person in
          if let person { withAnimation(motion) { reader.scrollTo(person, anchor: .center) } }
        }
        .scrolls(above: invite)
      }
    }
    .animation(motion, value: plan.people)
    .animation(motion, value: members)
    .task { await load() }
    .sheet(isPresented: $inviting, onDismiss: { Task { await load() } }) {
      InviteSheet(trip: plan.trip).preferredColorScheme(router.open == nil ? nil : .dark)
    }
    .sheet(item: $cropping) { chosen in
      CropSheet(chosen.person.name, photo: chosen.photo) { file in
        attempt {
          try store.dress(chosen.person, file: file, in: plan.trip)
          guard isMe(chosen.person) else { return }
          // Without a connection the server brings it to the account later.
          Task { try? await account.setLook(photo: file, preferences) }
        }
      }
      .preferredColorScheme(router.open == nil ? nil : .dark)
    }
    .presentationDetents([.fraction(0.8), .large])
  }

  private var entry: some View {
    HStack(spacing: 12) {
      TupaIconView(.personAdd).frame(width: 24, height: 24).foregroundStyle(.muted)
        .frame(width: 46, height: 46).background(.ink.opacity(0.08), in: .circle)
        .accessibilityHidden(true)
      TextField(t("form.addPerson"), text: $added, prompt: hint("form.addPerson"))
        .focused($adding).submitLabel(.done).onSubmit(add)
      if !blank {
        Button(action: add) {
          IconLabel(t("common.add"), .check, size: 20).foregroundStyle(.onInk)
            .frame(width: 34, height: 34).background(.ink, in: .circle)
        }
        .transition(.scale(scale: 0.6).combined(with: .opacity))
      }
    }
    .padding(.horizontal, 14).frame(minHeight: 68)
    .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
    .animation(TupaTokens.Motion.lift, value: blank)
  }
  private var separator: some View {
    Rectangle().fill(.line).frame(height: 1).padding(.leading, 60)
  }

  /// Only the owner of a trip invites people into it.
  @ViewBuilder private var invite: some View {
    if plan.owner == nil {
      Button {
        inviting = true
      } label: {
        HStack(spacing: 8) {
          TupaIconView(.personAdd).frame(width: 22, height: 22)
          Text(t("people.invite"))
        }
      }
      .buttonStyle(PrimaryButton())
      .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 8)
    }
  }

  /// They joined, but did not say yet which of the people they are.
  private var strangers: [ZoneMember] {
    members.filter { member in
      member.access != nil && !plan.people.contains { $0.member == member.id }
    }
  }
  private func stranger(_ member: ZoneMember) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 14) {
        Face(member.name, index: plan.people.count, side: 46)
        VStack(alignment: .leading, spacing: 4) {
          Text(member.name).font(tupaFont(17, .semibold))
          // Whoever only looks is never asked.
          Text(t(member.access == .view ? "people.joinedView" : "people.waiting"))
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        Spacer(minLength: 0)
      }
      .padding(.vertical, 11)
      if plan.owner == nil { access(member).padding(.bottom, 14) }
    }
  }

  /// What someone who joined may do. Only the owner of the trip decides it.
  @ViewBuilder private func access(_ member: ZoneMember) -> some View {
    if let role = member.access {
      VStack(alignment: .leading, spacing: 10) {
        Segments(
          t("people.access", ["name": member.name]),
          selection: Binding(
            get: { role },
            set: { next in
              change { try await account.setRole(next, of: member.id, in: plan.zoneId) }
            }),
          items: [(.edit, t("invite.edit")), (.view, t("invite.view"))])
        Button(t("people.takeOut")) {
          change {
            try await account.remove(member.id, from: plan.zoneId)
            toasts.show(t("people.takenOut", ["name": member.name]))
          }
        }
        .buttonStyle(QuietButton()).foregroundStyle(.danger)
      }
    }
  }
  private func change(_ action: @escaping () async throws -> Void) {
    Task {
      do { try await action() } catch { toasts.show(t("common.saveFailed")) }
      await load()
    }
  }
  private func load() async {
    guard store.state != .demo, account.user != nil else { return }
    // Without a connection the people of the trip still show.
    guard let all = try? await account.members(of: plan.zoneId) else { return }
    members = all.count > 1 ? all : []
    isKnown = !all.isEmpty
  }
  private func leave(as me: ZoneMember) {
    Task {
      do {
        try await account.remove(me.id, from: plan.zoneId)
        router.leaving = plan.id
        await closeSheets()
        router.form = nil
        router.open = nil
        await store.sync()
        toasts.show(t("people.left", ["title": plan.title]))
      } catch {
        toasts.show(t("common.saveFailed"))
      }
    }
  }

  private var cover: some View {
    PhotoPicture(plan.trip.backdrop) { SceneCover(plan.scene.rawValue, .wide) }
      .overlay {
        LinearGradient(
          colors: [.shade.opacity(0), .shade.opacity(0.72)], startPoint: .top, endPoint: .bottom)
      }
      .overlay(alignment: .bottomLeading) {
        VStack(alignment: .leading, spacing: 4) {
          Text(formats.caption(plan.trip)).font(tupaFont(13, .semibold, relativeTo: .caption))
          Text(plan.title).font(tupaFont(26, .bold, relativeTo: .title2)).tracking(-0.4)
        }
        .foregroundStyle(.onPhoto).padding(18)
      }
      .frame(height: 158)
      .clipShape(.rect(cornerRadius: 24, style: .continuous))
  }

  private func row(_ person: Person, _ index: Int) -> some View {
    let open = opened == person.id
    let count = plan.expenses.count { $0.purchase.involves(person.id) }
    let member = members.first { $0.id == person.member }
    return VStack(alignment: .leading, spacing: 0) {
      Button {
        // What was typed counts without another tap.
        if let before = plan.people.first(where: { $0.id == opened }) { rename(before) }
        withAnimation(motion) {
          name = person.name
          opened = open ? nil : person.id
        }
      } label: {
        HStack(spacing: 14) {
          Face(plan.trip.look(person), index: index, side: 46)
          VStack(alignment: .leading, spacing: 4) {
            Text(person.name).font(tupaFont(17, .semibold))
            Text(standing(person, member))
              .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
          Spacer(minLength: 0)
          if !plan.readOnly {
            TupaIconView(.down).frame(width: 18, height: 18).foregroundStyle(.muted)
              .rotationEffect(.degrees(open ? 180 : 0))
          }
        }
        .padding(.vertical, 11)
      }
      .buttonStyle(RowButton()).disabled(plan.readOnly)
      if open {
        VStack(alignment: .leading, spacing: 10) {
          TextField(t("people.name"), text: $name, prompt: hint("people.name"))
            .submitLabel(.done)
            .padding(.horizontal, 16).frame(minHeight: 50)
            .background(.ink.opacity(0.06), in: .rect(cornerRadius: 16, style: .continuous))
            .onSubmit { rename(person) }
          faces(person)
          if let member, member.access != nil {
            if plan.owner == nil { access(member) }
          } else if member == nil, plan.people.count > 1 {
            if count > 0, person.id != plan.me?.id {
              Text(t("people.kept")).font(tupaFont(14, relativeTo: .footnote))
                .foregroundStyle(.muted)
            } else if count == 0 {
              Button(t("form.remove", ["name": person.name])) { remove(person) }
                .buttonStyle(QuietButton()).foregroundStyle(.danger)
            }
          }
        }
        .padding(.bottom, 14)
        .transition(.opacity)
      }
    }
    .clipped()
  }

  private func standing(_ person: Person, _ member: ZoneMember?) -> String {
    if person.id == plan.me?.id { return t(plan.owner == nil ? "people.owner" : "people.you") }
    // They joined once, and were taken out or left.
    guard let member else {
      return t(isKnown && person.member != nil ? "people.tookOut" : "people.notJoined")
    }
    return switch member.access {
    case .edit: t("people.joined")
    case .view: t("people.joinedView")
    case nil: t("people.owner")
    }
  }

  /// Someone looks the same in their trips and in the settings, so one changes the other.
  private func isMe(_ person: Person) -> Bool { account.user != nil && person.id == plan.me?.id }

  /// The faces that people choose from everywhere in Tupa.
  private func faces(_ person: Person) -> some View {
    ScrollView(.horizontal) {
      HStack(spacing: 4) {
        OwnPhotoButton { picture in
          guard let picture else { return toasts.show(t("photo.unreadable")) }
          cropping = Cropping(person: person, photo: picture.file)
        } label: {
          IconLabel(t("photo.choose"), .camera, size: 24).frame(width: 46, height: 46)
            .background(.ink.opacity(person.assetId == nil ? 0.08 : 0.14), in: .circle)
        }
        .buttonStyle(PressButton())
        .accessibilityAddTraits(person.assetId == nil ? [] : .isSelected)
        ForEach(PersonFace.all, id: \.self) { face in
          let on = person.emoji == face
          Button {
            attempt {
              try store.dress(person, emoji: face, in: plan.trip)
              if isMe(person) { account.setLook(face: face, preferences) }
            }
          } label: {
            Text(verbatim: face).font(.system(size: 26)).frame(width: 46, height: 46)
              .background(.ink.opacity(on ? 0.14 : 0), in: .circle)
          }
          .buttonStyle(PressButton())
          .accessibilityAddTraits(on ? .isSelected : [])
        }
      }
      .padding(.horizontal, 14)
    }
    .scrollIndicators(.hidden).softEnds(14).padding(.horizontal, -14)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(t("people.face", ["name": person.name]))
  }

  private var blank: Bool { added.trimmingCharacters(in: .whitespaces).isEmpty }

  private func add() {
    if blank { return }
    attempt {
      try store.addPeople(namesIn(added), to: plan.trip)
      added = ""
      adding = true
    }
  }
  private func rename(_ person: Person) {
    attempt {
      try store.rename(person, to: name, in: plan.trip)
      withAnimation(motion) { opened = nil }
    }
  }
  private func remove(_ person: Person) {
    attempt {
      let undo = try store.remove(person.id, from: plan.trip)
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
    }
  }
  private func attempt(_ action: () throws -> Void) {
    do { try action() } catch { toasts.show(t("common.saveFailed")) }
  }
}
