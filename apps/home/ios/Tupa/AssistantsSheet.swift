import HomeCore
import SwiftUI
import TupaAccount
import TupaAppUI
import TupaTokens
import TupaUI

/// Here an assistant is one that was let in, not the one that TupaAppUI brings along.
typealias Assistant = HomeCore.Assistant

/// What ChatGPT, Claude and the like can open, as windows with the lamp on, how to end it, and how to
/// let another one in.
struct AssistantsSheet: View {
  @Environment(AccountStore.self) private var account
  @Environment(Library.self) private var library
  @Environment(\.words) private var words
  @State private var chosen: String?
  /// Nothing until the server has said it.
  @State private var canConnect: Bool?
  @State private var ending = false
  /// The assistant whose steps are shown.
  @State private var guide = "chatgpt"
  @State private var problem: String?

  private struct Window: Identifiable {
    let id: String
    let icon: TupaIcon
    let name: String
    let place: Assistant.Place
  }
  private let windows: [Window] =
    [Window(id: "trips", icon: .suitcase, name: t("kind.trips"), place: .trips)]
    + Topic.allCases.map { topic in
      Window(
        id: topic.rawValue, icon: topic.icon, name: t("topics.\(topic.rawValue).title"),
        place: .topic(topic))
    }

  var body: some View {
    let all = library.overview?.assistants ?? []
    let one = all.first { $0.id == chosen } ?? all.first
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        VStack(alignment: .leading, spacing: 10) {
          if library.overview == nil {
            Text(t(library.failed ? "connect.failed" : " ")).foregroundStyle(.muted)
          } else {
            Headline(
              one.map { t("connect.sees", ["name": $0.name]) } ?? t("connect.nobody"), size: 34
            )
            .contentTransition(.opacity)
            Text(one.map(about) ?? t("connect.hint")).foregroundStyle(.muted)
              .contentTransition(.opacity)
          }
          if all.count > 1 { names(all, one) }
        }
        .padding(.horizontal, 12)
        wall(one).padding(.top, 40).padding(.bottom, 22)
        if let one { end(one).padding(.bottom, 14) }
        if canConnect == true { connect(isFirst: all.isEmpty) }
      }
      .padding(.horizontal, 14).padding(.top, 8).padding(.bottom, TupaTokens.Space.lg)
      .frame(maxWidth: 640).frame(maxWidth: .infinity)
    }
    .scrolls(below: SheetTitle(t("house.assistants"), close: t("common.close")))
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .glassSheet()
    .animation(TupaTokens.Motion.morph, value: one)
    .animation(TupaTokens.Motion.morph, value: canConnect)
    .animation(TupaTokens.Motion.morph, value: problem)
    .task { canConnect = await account.takesAssistants() }
    // Someone may come back from the browser, where they have just let one in.
    .task { await library.load() }
  }

  /// Where the answers go, and until when.
  private func about(_ one: Assistant) -> String {
    [one.host, one.until.map { t("who.until", ["day": words.date($0)]) }]
      .compactMap(\.self).joined(separator: " · ")
  }

  private func names(_ all: [Assistant], _ one: Assistant?) -> some View {
    ScrollView(.horizontal) {
      HStack(spacing: 8) {
        ForEach(all) { item in
          let on = item.id == one?.id
          Button {
            (chosen, problem) = (item.id, nil)
          } label: {
            Text(item.name).font(tupaFont(15, .semibold, relativeTo: .subheadline)).lineLimit(1)
              .padding(.horizontal, 16).frame(minHeight: TupaTokens.Size.touch)
              .foregroundStyle(on ? .onInk : .ink)
              .background(on ? AnyShapeStyle(.ink) : AnyShapeStyle(.field), in: .capsule)
          }
          .buttonStyle(PressButton())
          .accessibilityAddTraits(on ? .isSelected : [])
        }
      }
    }
    .scrollIndicators(.hidden)
    .contentMargins(.horizontal, 26, for: .scrollContent).padding(.horizontal, -26)
    .sensoryFeedback(.selection, trigger: chosen)
    .accessibilityLabel(t("connect.which"))
    .padding(.top, 4)
  }

  private func wall(_ one: Assistant?) -> some View {
    let lamps = windows.map { one?.can[$0.place] == nil ? 0.0 : 1.0 }
    return Wall(
      lamps: lamps, things: windows.map { library.overview?.count($0.place) ?? 0 }, bright: lamps
    ) {
      WindowRows(windows) { window, tall in
        let can = one?.can[window.place]
        WallWindow(
          window.icon, window.name,
          detail: can.map { t($0 == .edit ? "connect.modes.write" : "connect.modes.read") } ?? "–",
          tall: tall
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(window.name)
        .accessibilityValue(
          t("connect.modes." + (can == nil ? "none" : can == .edit ? "write" : "read")))
      }
    }
    // A band that ends just beyond the edges of the sheet, so only its upper edge crumbles.
    .padding(.horizontal, -16)
  }

  @ViewBuilder private func end(_ one: Assistant) -> some View {
    HoldButton(t("who.hold")) {
      (ending, problem) = (true, nil)
      Task {
        do {
          try await library.server.end(one.reader, zone: "")
          await library.load()
          library.changed()
        } catch { problem = t("who.failed") }
        ending = false
      }
    }
    .disabled(ending).opacity(ending ? 0.4 : 1)
    .accessibilityLabel("\(t("who.hold")): \(one.name)")
    if let problem {
      Text(problem).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.danger)
        .padding(.horizontal, 12).padding(.top, 8).transition(.opacity)
    }
  }

  private func connect(isFirst: Bool) -> some View {
    let address = (account.server?.origin ?? "") + "/mcp"
    return VStack(alignment: .leading, spacing: 14) {
      CardTitle(t(isFirst ? "connect.title" : "connect.another"))
      Text(address).font(tupaFont(17, .semibold)).textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 18).padding(.vertical, 16)
        .background(.field, in: .rect(cornerRadius: TupaTokens.Radius.field, style: .continuous))
        .accessibilityLabel("\(t("connect.address")): \(address)")
      CopyButton(text: address).buttonStyle(PrimaryButton())
      Segments(
        t("connect.which"), selection: $guide,
        items: [("chatgpt", "ChatGPT"), ("claude", "Claude")])
      VStack(alignment: .leading, spacing: 8) {
        ForEach(Array([guide, "paste", "choose"].enumerated()), id: \.offset) { at, step in
          HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(verbatim: "\(at + 1).").fontWeight(.bold).foregroundStyle(.ink).monospacedDigit()
            Text(t("connect.guide.\(step)"))
          }
          .accessibilityElement(children: .combine)
        }
        Text(t("connect.guide.ask")).padding(.top, 4)
      }
      .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      Text(t("connect.end")).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
    }
    .card()
    .transition(.opacity)
  }
}

extension Topic {
  /// The same as on the page where someone lets an assistant in.
  fileprivate var icon: TupaIcon {
    switch self {
    case .plans: .calendar
    case .tasks: .check
    case .notes: .notebook
    case .people: .person
    case .media: .photo
    case .messages: .letter
    case .fitness: .kettlebell
    }
  }
}
