import HomeCore
import SwiftUI
import TupaAppUI
import TupaTokens
import TupaUI

/// What was deleted, until it is brought back or erased.
struct BinScreen: View {
  @State private var listing: Listing?
  @State private var open: Item?
  @State private var busy = false
  @Environment(Library.self) private var library
  @Environment(Toasts.self) private var toasts

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        Headline(t("nav.bin"), size: 34)
        if let listing, listing.failed {
          Failed { await listing.show(.bin) }
        } else if let items = listing?.items, let overview = library.overview {
          if items.isEmpty {
            EmptyNote(t("bin.empty"), detail: t("bin.emptyBody"))
          } else {
            Text(t("bin.body")).foregroundStyle(.muted)
            HoldButton(t("bin.holdAll"), small: true, action: empty).disabled(busy)
              .opacity(busy ? 0.4 : 1)
            ItemList(items: items, overview: overview, open: $open)
            if let listing, listing.hasMore {
              Color.clear.frame(height: 1).onScrollVisibilityChange { isHere in
                if isHere { Task { await listing.more() } }
              }
            }
          }
        } else {
          LoadingNote(t("sync.loading"))
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 40)
    }
    .scrollIndicators(.hidden)
    .task(id: library.version) {
      let listing = listing ?? Listing(library)
      self.listing = listing
      await listing.show(.bin)
    }
    .sheet(item: $open) { DetailSheet(item: $0) }
  }

  private func empty() {
    busy = true
    Task {
      do {
        try await library.server.emptyBin()
        toasts.show(t("bin.erased"))
      } catch { toasts.show(t("bin.notErased")) }
      busy = false
      library.changed()
    }
  }
}
