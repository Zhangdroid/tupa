import HomeCore
import SwiftUI
import TupaAccount
import TupaAppUI
import TupaTokens
import TupaUI

/// The profile card owns the avatar and editing. The rows below open each settings section.
struct AccountSettings: View {
  private enum Destination: String, Identifiable {
    case devices, assistants, server, people
    var id: String { rawValue }
  }
  @Environment(AccountStore.self) private var account
  @Environment(Library.self) private var library
  @Environment(ServerWatch.self) private var watch
  @Environment(\.words) private var words
  @State private var open: Destination?
  @State private var devices: [AccountDevice] = []
  @State private var people: [ServerPerson]?
  /// Which answers have come, or will not come because the server is away.
  @State private var asked: Set<Destination> = []

  private var isAdmin: Bool { account.user?.admin == true }
  private var destinations: [Destination] {
    isAdmin ? [.devices, .assistants, .server, .people] : [.devices, .assistants]
  }

  var body: some View {
    let assistants = library.overview?.assistants ?? []
    VStack(spacing: 14) {
      AccountSection()
      VStack(alignment: .leading, spacing: 4) {
        ForEach(destinations) { destination in
          Button {
            open = destination
          } label: {
            SettingRow(
              Text(t("house.\(destination.rawValue)")), detail: detail(destination, assistants).map { Text($0) },
              icon: icon(destination)
            ) {
              TupaIconView(.right).frame(width: 20, height: 20).foregroundStyle(.muted)
            }
            // As far apart as the rows of `Fold` further down.
            .padding(.vertical, 6)
          }
          .buttonStyle(RowButton())
        }
      }
      .card()
      .accessibilityElement(children: .contain)
      .accessibilityLabel(t("house.title"))
    }
    .task {
      if let all = try? await account.devices() { devices = all }
      asked.insert(.devices)
    }
    .task {
      if isAdmin { people = try? await account.people() }
      asked.insert(.people)
    }
    .task { if isAdmin { await watch.look() } }
    .sheet(item: $open) { destination in
      switch destination {
      case .devices: list(destination) { DevicesList($devices) }
      case .people: list(destination) { PeopleList($people) }
      case .assistants: AssistantsSheet()
      case .server: ServerSheet()
      }
    }
  }

  private func list(_ destination: Destination, @ViewBuilder content: () -> some View) -> some View {
    ScrollView {
      content().card()
        .padding(.horizontal, 14).padding(.top, 12).padding(.bottom, TupaTokens.Space.lg)
        .frame(maxWidth: 640).frame(maxWidth: .infinity)
    }
    .scrolls(below: SheetTitle(t("house.\(destination.rawValue)"), close: t("common.close")))
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .glassSheet()
  }

  private func icon(_ destination: Destination) -> TupaIcon {
    switch destination {
    case .people: .person
    case .devices: .phone
    case .assistants: .assistant
    case .server: .server
    }
  }

  /// A space keeps the line until it is known. Without an answer there is no line, only the name.
  private func detail(_ destination: Destination, _ assistants: [Assistant]) -> String? {
    let unknown = asked.contains(destination) ? nil : " "
    switch destination {
    case .devices:
      return devices.isEmpty ? unknown : t("house.signedIn", ["count": devices.count])
    case .assistants:
      if library.overview == nil { return " " }
      return assistants.isEmpty
        ? t("house.none")
        : assistants.count == 1 ? assistants[0].name : words.count(assistants.count)
    case .server:
      guard let status = watch.status else { return watch.isAway ? t("house.away") : " " }
      return status.problems.isEmpty
        ? t("house.left", ["room": words.bytes(status.room)]) : t("house.problem")
    case .people:
      guard let people else { return unknown }
      return people.count > 1 ? words.count(people.count - 1) : t("house.onlyYou")
    }
  }
}

/// Above everything, and only while something needs the one who runs the server.
struct ServerNotice: View {
  @Environment(ServerWatch.self) private var watch
  @State private var isOpen = false

  var body: some View {
    let problem = watch.status?.problems.first
    ZStack {
      if let problem {
        Button {
          isOpen = true
        } label: {
          SettingRow(Text(t("server.issues.\(problem.rawValue).title")), icon: .server) {
            TupaIconView(.right).frame(width: 20, height: 20).foregroundStyle(.muted)
          }
          .card(padding: 14)
        }
        .buttonStyle(CardButton())
        .padding(.top, 18)
        .transition(.opacity)
      }
    }
    .animation(TupaTokens.Motion.morph, value: problem)
    .sheet(isPresented: $isOpen) { ServerSheet() }
  }
}
