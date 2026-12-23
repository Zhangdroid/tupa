import HomeCore
import SwiftUI
import TupaAccount
import TupaAppUI
import TupaTokens
import TupaUI

/// The top of the settings: the person at their window, and who or what else can come in. The wall
/// shows how each of them stands, and below it the same stand as ordinary rows. Both open the same.
struct HouseWall: View {
  private enum Window: String, Identifiable {
    case person, devices, assistants, server, people
    var id: String { rawValue }
  }
  @Environment(AccountStore.self) private var account
  @Environment(Preferences.self) private var preferences: Preferences?
  @Environment(Library.self) private var library
  @Environment(ServerWatch.self) private var watch
  @Environment(\.words) private var words
  @State private var open: Window?
  @State private var devices: [AccountDevice] = []
  @State private var people: [ServerPerson]?

  private var isAdmin: Bool { account.user?.admin == true }
  private var windows: [Window] {
    isAdmin ? [.devices, .assistants, .server, .people] : [.devices, .assistants]
  }

  var body: some View {
    let assistants = library.overview?.assistants ?? []
    VStack(spacing: 14) {
      wall(assistants)
      AccountSection()
      VStack(alignment: .leading, spacing: 4) {
        ForEach(windows) { window in
          Button {
            open = window
          } label: {
            SettingRow(
              Text(t("house.\(window.rawValue)")), detail: Text(detail(window, assistants)),
              icon: icon(window)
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
    .task { if let all = try? await account.devices() { devices = all } }
    .task { if isAdmin { people = try? await account.people() } }
    .task { if isAdmin { await watch.look() } }
    .sheet(item: $open) { window in
      switch window {
      case .person: PersonSheet()
      case .devices: list(window) { DevicesList($devices) }
      case .people: list(window) { PeopleList($people) }
      case .assistants: AssistantsSheet()
      case .server: ServerSheet()
      }
    }
  }

  private func wall(_ assistants: [Assistant]) -> some View {
    Wall(
      lamps: [1] + windows.map { _ in 0 },
      things: [0] + windows.map { things($0, assistants.count) }
    ) {
      HStack(alignment: .top, spacing: 2) {
        button(.person) {
          WallWindow(
            account.figure(preferences), account.user?.name ?? "",
            detail: account.user?.email ?? "", tall: nil)
        }
        let columns = isAdmin ? 2 : 1
        VStack(spacing: 6) {
          ForEach(Array(stride(from: 0, to: windows.count, by: columns)), id: \.self) { row in
            HStack(alignment: .top, spacing: 2) {
              ForEach(windows[row..<row + columns]) { window in
                button(window) {
                  WallWindow(
                    icon(window), t("house.\(window.rawValue)"),
                    detail: detail(window, assistants))
                }
              }
            }
          }
        }
      }
      // The person's window is as tall as the two rows beside it.
      .fixedSize(horizontal: false, vertical: true)
      .padding(.top, 18).padding(.horizontal, 18)
      .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }
    // A band that ends just beyond the edges of the sheet, so only its upper edge crumbles.
    .padding(.horizontal, -16)
    .padding(.top, 26).padding(.bottom, 6)
    .accessibilityHidden(true)
  }

  private func button(_ window: Window, @ViewBuilder label: () -> some View) -> some View {
    Button {
      open = window
    } label: {
      label()
    }
    .buttonStyle(WindowButton())
  }

  private func list(_ window: Window, @ViewBuilder content: () -> some View) -> some View {
    ScrollView {
      content().card()
        .padding(.horizontal, 14).padding(.top, 12).padding(.bottom, TupaTokens.Space.lg)
        .frame(maxWidth: 640).frame(maxWidth: .infinity)
    }
    .scrolls(below: SheetTitle(t("house.\(window.rawValue)"), close: t("common.close")))
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .glassSheet()
  }

  private func icon(_ window: Window) -> TupaIcon {
    switch window {
    case .person, .people: .person
    case .devices: .phone
    case .assistants: .assistant
    case .server: .server
    }
  }

  private func things(_ window: Window, _ assistants: Int) -> Int {
    switch window {
    case .person: 0
    case .devices: devices.count
    case .assistants: assistants
    // What it has besides its own disk, such as weather.
    case .server: watch.status?.services.count(where: \.on) ?? 0
    case .people: max(0, (people?.count ?? 0) - 1)
    }
  }

  /// A space keeps the line until it is known.
  private func detail(_ window: Window, _ assistants: [Assistant]) -> String {
    switch window {
    case .person: return ""
    case .devices:
      return devices.isEmpty ? " " : t("house.signedIn", ["count": devices.count])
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
      guard let people else { return " " }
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
