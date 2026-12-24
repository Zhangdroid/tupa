import Foundation
import HomeCore
import SwiftUI
import TupaAppUI
import TupaTokens
import TupaUI

/// Everyone besides the owner who can open something, and how much. It ends in the settings, or
/// under one thing.
struct ReadersSheet: View {
  @Environment(Library.self) private var library
  @Environment(Toasts.self) private var toasts
  @Environment(\.words) private var words
  @State private var ending: Reader?

  /// The words of the sentence above, without its full stop.
  private func things(_ count: Int) -> String {
    t("home.totalOnly", ["count": count]).trimmingCharacters(in: [".", "。"])
  }

  /// How much it is, and for a person the names of what they share.
  private func detail(_ one: Reach) -> String {
    let count = one.reader.isWaiting ? t("who.waiting") : things(one.count)
    let places = one.places.map { $0.header.map(words.title) ?? $0.name }
    return places.isEmpty ? count : count + "\n" + words.list(places)
  }

  /// An app, an assistant or a token loses all that it can open.
  private func end(_ one: Reach) {
    ending = one.reader
    Task {
      do {
        for id in one.ids {
          var reader = one.reader
          reader.id = id
          try await library.server.end(reader, zone: "")
        }
        toasts.show(t("who.ended", ["name": words.reader(one.reader)]))
      } catch { toasts.show(t("who.failed")) }
      await library.load()
      ending = nil
      library.changed()
    }
  }

  var body: some View {
    let all = library.overview.map { reach($0.zones, doors: $0.doors) } ?? []
    ScrollView {
      VStack(alignment: .leading, spacing: 12) {
        ForEach(all) { one in
          SettingRow(
            Text(words.reader(one.reader)),
            detail: Text(detail(one)), icon: one.reader.icon, hasLongAction: !one.ids.isEmpty
          ) {
            if !one.ids.isEmpty {
              HoldButton(t("who.hold"), small: true) { end(one) }
                .disabled(ending != nil).opacity(ending == one.reader ? 0.4 : 1)
                .accessibilityLabel("\(t("who.hold")): \(words.reader(one.reader))")
            }
          }
        }
      }
      .card()
      .padding(.horizontal, 14).padding(.top, 12).padding(.bottom, TupaTokens.Space.lg)
    }
    .scrolls(below: SheetTitle(t("who.title"), close: t("common.close")))
    // The one of the page lies behind this sheet.
    .overlay(alignment: .bottom) { ToastView().padding(.bottom, 16) }
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .glassSheet()
  }
}
