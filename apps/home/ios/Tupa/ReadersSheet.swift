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
  /// What someone shares, opened from their line.
  @State private var open: Item?
  /// Leads into a trip, by the ID of its zone.
  let onInside: (String) -> Void
  /// Lists only what this one can open.
  let onReader: (Reader) -> Void

  /// The words of the sentence above, without its full stop.
  private func things(_ count: Int) -> String {
    t("home.totalOnly", ["count": count]).trimmingCharacters(in: [".", "。"])
  }

  /// How many things that is, which leads to exactly those.
  @ViewBuilder private func things(of one: Reach) -> some View {
    if !one.reader.isWaiting {
      Button {
        onReader(one.reader)
      } label: {
        Text(things(one.count)).underline()
          .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
          .frame(minHeight: 44).contentShape(.rect)
      }
      .buttonStyle(.plain).padding(.leading, 44).disabled(one.count == 0)
      .accessibilityLabel("\(words.reader(one.reader)): \(things(one.count))")
    }
  }

  /// What a person or a link shares. Each leads to the thing itself, where it can end.
  private func places(_ zones: [Inventory.Zone]) -> some View {
    ForEach(zones, id: \.id) { zone in
      if let item = zone.item {
        Button {
          open = item
        } label: {
          Text(words.title(item.record)).underline().multilineTextAlignment(.leading)
            .font(tupaFont(15, .semibold, relativeTo: .subheadline))
            .frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(.plain).padding(.leading, 44)
      }
    }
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
            detail: one.reader.isWaiting ? Text(t("who.waiting")) : nil,
            icon: one.reader.icon, hasLongAction: !one.ids.isEmpty
          ) {
            if !one.ids.isEmpty {
              HoldButton(t("who.hold"), small: true) { end(one) }
                .disabled(ending != nil).opacity(ending == one.reader ? 0.4 : 1)
                .accessibilityLabel("\(t("who.hold")): \(words.reader(one.reader))")
            }
          }
          things(of: one)
          places(one.places)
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
    .sheet(item: $open) { item in DetailSheet(item: item, onInside: onInside) }
  }
}
