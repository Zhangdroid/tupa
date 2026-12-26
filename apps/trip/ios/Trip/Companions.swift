import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

extension Trip {
  /// How the list shows someone.
  func look(_ person: Person) -> PersonLook {
    PersonLook(name: person.name, emoji: person.face ?? person.emoji, assetId: person.assetId, zone: zoneId)
  }
  var looks: [PersonLook] { people.map(look) }
}

extension AccountStore {
  /// What a trip should know about the person who uses the app. Nil in the examples.
  var own: OwnLook? {
    look(preferences).flatMap(own)
  }
  func own(_ look: AccountLook) -> OwnLook? {
    guard let user else { return nil }
    return OwnLook(
      member: user.id, name: user.name, face: look.face, photo: look.photo, id: look.id,
      isChosen: look.isChosen)
  }
}

struct InviteSheet: View {
  let trip: Trip
  @Environment(AccountStore.self) private var account
  @Environment(RecordStore.self) private var store

  var body: some View {
    InvitationSheet(t, zone: trip.zoneId, record: trip.id, app: "trip", label: trip.title) {
      // "Me" would be someone else for everyone who joins.
      guard let me = trip.me, me.member == nil, let own = account.own else { return }
      try store.claim(me, as: own, naming: true, in: trip)
    } more: {
      copy
    }
  }

  /// For someone who wants the plan and not the company.
  @ViewBuilder private var copy: some View {
    let link = store.plan(trip.id)?.copyLink
    VStack(alignment: .leading, spacing: 8) {
      Text(t("copy.title")).font(tupaFont(18, .semibold)).accessibilityAddTraits(.isHeader)
      Text(t(link == nil ? "copy.large" : "copy.body")).foregroundStyle(.muted)
      if let link {
        ShareLink(item: link, subject: Text(trip.title)) { Text(t("copy.send")) }
          .buttonStyle(QuietButton()).padding(.top, 6)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// Someone who has just joined says which of the people they are, so that plans and debts are theirs.
/// One tap answers it.
struct WhoSheet: View {
  let trip: Trip
  @Environment(AccountStore.self) private var account
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    GlassSheet(t("who.title"), close: t("common.close")) {
      ScrollView {
        VStack(alignment: .leading, spacing: 18) {
          Text(t("who.body", ["title": trip.title])).foregroundStyle(.muted)
          VStack(spacing: 10) {
            ForEach(Array(trip.people.enumerated()), id: \.element.id) { index, person in
              if person.member == nil {
                choice(person.name) {
                  be(person)
                } face: {
                  Face(trip.look(person), index: index, side: 46)
                }
              }
            }
            choice(account.user?.name ?? "", detail: t("who.new")) {
              be(nil)
            } face: {
              AccountAvatar(size: 46)
            }
          }
        }
        .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 24)
      }
      .scrollBounceBehavior(.basedOnSize)
    }
    .presentationDetents([.medium, .large])
  }

  private func choice(
    _ name: String, detail: String? = nil, action: @escaping () -> Void,
    @ViewBuilder face: () -> some View
  ) -> some View {
    Button(action: action) {
      HStack(spacing: 14) {
        face()
        VStack(alignment: .leading, spacing: 4) {
          Text(name).font(tupaFont(17, .semibold))
          if let detail {
            Text(detail).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
        }
        .multilineTextAlignment(.leading)
        Spacer(minLength: 0)
        TupaIconView(.right).frame(width: 18, height: 18).foregroundStyle(.muted)
      }
      .padding(.horizontal, 14).frame(minHeight: 70)
      .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
      .contentShape(.rect)
    }
    .buttonStyle(PressButton())
  }

  private func be(_ person: Person?) {
    guard let own = account.own else { return }
    do {
      try store.claim(person, as: own, in: trip)
      dismiss()
      toasts.show(t("who.welcome", ["name": person?.name ?? own.name]))
    } catch {
      toasts.show(t("who.failed"))
    }
  }
}
