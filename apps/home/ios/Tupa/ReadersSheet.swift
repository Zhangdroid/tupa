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
  @Environment(\.words) private var words

  /// The words of the sentence above, without its full stop.
  private func things(_ count: Int) -> String {
    t("home.totalOnly", ["count": count]).trimmingCharacters(in: [".", "。"])
  }

  var body: some View {
    let all = library.overview.map { reach($0.zones, doors: $0.doors) } ?? []
    ScrollView {
      VStack(alignment: .leading, spacing: 12) {
        ForEach(all) { one in
          SettingRow(
            Text(words.reader(one.reader)),
            detail: Text(one.reader.isWaiting ? t("who.waiting") : things(one.count)),
            icon: one.reader.icon)
        }
      }
      .card()
      .padding(.horizontal, 14).padding(.top, 12).padding(.bottom, TupaTokens.Space.lg)
    }
    .scrolls(below: SheetTitle(t("who.title"), close: t("common.close")))
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .glassSheet()
  }
}
