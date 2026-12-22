import HomeCore
import SwiftUI
import TupaAppUI
import TupaMessages
import TupaTokens
import TupaUI

struct HomeScreen: View {
  @Binding var path: [Place]
  @Environment(Library.self) private var library
  @Environment(Uploads.self) private var uploads
  @Environment(\.words) private var words
  @Environment(\.colorScheme) private var scheme
  @State private var adding = Adding.Source?.none
  @State private var preparing = false

  @FocusState private var isSearching: Bool

  private var isEmpty: Bool { library.overview?.things == 0 }

  var body: some View {
    ShelfPage(isSearching: $isSearching) { height in
      VStack(alignment: .leading, spacing: 24) {
        VStack(spacing: 0) {
          header
          UploadCard(preparing: preparing)
        }
        if let overview = library.overview {
          if overview.things == 0 {
            // Someone who has just chosen photos sees them arrive, and no offer to add some.
            if uploads.waiting == 0, !preparing { empty(picture: height * 0.4) }
          } else {
            Shelf(overview: overview, path: $path, isSearching: $isSearching, height: height)
          }
        } else if library.failed {
          Failed { library.changed() }
        }
      }
      .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 44)
      // Only the empty page fills the window. A list that is offered a height squeezes its texts.
      .frame(minHeight: isEmpty ? height : nil, alignment: .top)
    }
    .plusMenu(t("nav.add"), isHidden: isSearching) {
      Button {
        adding = .photos
      } label: {
        MenuLabel(t("nav.photos"), .photo, scheme)
      }
      Button {
        adding = .files
      } label: {
        MenuLabel(t("nav.files"), .receipt, scheme)
      }
    }
    .modifier(Adding(source: $adding, preparing: $preparing))
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .top, spacing: 16) {
        // It is large already. Any larger, and its longest word would break.
        Headline(t("home.headline"), size: 38)
          .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        Spacer(minLength: 0)
        SettingsButton(t)
      }
      if let overview = library.overview, overview.things > 0 {
        Sentence(summary(overview)) { _ in EmptyView() }
          .font(tupaFont(18, relativeTo: .title3)).foregroundStyle(.muted)
      }
      // The card of the uploads says it already.
      if uploads.waiting == 0 || uploads.stopped != .offline { SyncNote(t) }
    }
  }

  /// How much there is, and who else can open it.
  private func summary(_ overview: Overview) -> [Messages.Piece] {
    let total = t.pieces(
      "home.total", ["count": overview.things, "size": words.bytes(overview.bytes)])
    let gap = Messages.Piece.text(words.gap)
    let (count, readers) = openThings(overview.zones, doors: overview.doors)
    guard count > 0 else { return total + [gap] + t.pieces("home.onlyYou") }
    // A name stays on one line, unless it is as long as a line.
    let names = readers.map(words.reader).map { name in
      name.count > 20 ? name : name.replacing(" ", with: "\u{a0}")
    }.reduce(into: [String]()) { names, name in
      if !names.contains(name) { names.append(name) }
    }
    let who =
      names.count > 2
      ? t("home.more", ["first": names[0], "count": names.count - 1]) : words.list(names)
    return total + [gap] + t.pieces("home.openTo", ["names": who, "count": count])
  }

  @ViewBuilder private func empty(picture: CGFloat) -> some View {
    SceneSlot(.arch).frame(minHeight: 140, maxHeight: picture).frame(maxHeight: .infinity)
    VStack(alignment: .leading, spacing: 12) {
      Text(t("home.empty")).font(tupaFont(28, .bold, relativeTo: .title)).tracking(-0.4)
        .accessibilityAddTraits(.isHeader)
      Text(t("home.emptyBody")).foregroundStyle(.muted)
      Button(t("nav.photos")) { adding = .photos }.buttonStyle(PrimaryButton()).padding(.top, 14)
      HStack(spacing: 28) {
        Button(t("nav.files")) { adding = .files }
        Button(t("nav.bin")) { path.append(.bin) }
      }
      .buttonStyle(QuietButton())
      .frame(maxWidth: .infinity)
    }
    .quietForScene()
  }
}

/// The first read did not work, and nothing is left from an earlier visit.
struct Failed: View {
  let retry: () -> Void
  var body: some View {
    EmptyNote(
      t("home.failed"), detail: t("home.failedBody"), action: t("home.retry"), perform: retry)
  }
}

/// Everything inside one trip.
struct InsideScreen: View {
  let zoneID: String
  @Binding var path: [Place]
  @Environment(Library.self) private var library
  @Environment(\.words) private var words
  @FocusState private var isSearching: Bool

  var body: some View {
    ShelfPage(isSearching: $isSearching) { height in
      VStack(alignment: .leading, spacing: 24) {
        if let overview = library.overview,
          let zone = overview.zones.first(where: { $0.id == zoneID })
        {
          Headline(zone.header.map(words.title) ?? zone.name, size: 34)
          Shelf(
            overview: overview, inside: zone, path: $path, isSearching: $isSearching, height: height
          )
        }
      }
      .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 40)
    }
  }
}

/// A page that scrolls and has a `Shelf`. While someone searches, the field moves to the top, so
/// that what is found is seen above the keyboard.
private struct ShelfPage<Content: View>: View {
  let isSearching: FocusState<Bool>.Binding
  @ViewBuilder let content: (_ height: CGFloat) -> Content
  /// Without the keyboard, which would take its part away.
  @State private var height: CGFloat = 0
  @Environment(Library.self) private var library
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    GeometryReader { area in
      ScrollViewReader { reader in
        ScrollView { content(height) }
          .scrollIndicators(.hidden)
          .onChange(of: area.size.height, initial: true) {
            if !isSearching.wrappedValue || height == 0 { height = area.size.height }
          }
          .scrollDismissesKeyboard(.immediately)
          .refreshable { await library.load() }
          .scrollEdgeEffectStyle(.soft, for: .top)
          .task(id: isSearching.wrappedValue) {
            // The list has to grow first, or there is no room to scroll.
            guard isSearching.wrappedValue, (try? await Task.sleep(for: .milliseconds(60))) != nil
            else { return }
            withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) {
              reader.scrollTo(Shelf.search, anchor: .top)
            }
          }
      }
    }
  }
}
