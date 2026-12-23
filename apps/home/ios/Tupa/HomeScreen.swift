import HomeCore
import SwiftUI
import TupaAccount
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

  @State private var finds = false

  private var isEmpty: Bool { library.overview?.things == 0 }

  var body: some View {
    ShelfPage(finds: finds) { height in
      VStack(alignment: .leading, spacing: 24) {
        if !finds {
          VStack(spacing: 0) {
            header
            ServerNotice()
            UploadCard(preparing: preparing)
          }
          .transition(.opacity)
        }
        if let overview = library.overview {
          if overview.things == 0 {
            // Someone who has just chosen photos sees them arrive, and no offer to add some.
            if uploads.waiting == 0, !preparing { empty(picture: height * 0.4) }
          } else {
            Shelf(overview: overview, path: $path, finds: $finds)
          }
        } else if library.failed {
          Failed { library.changed() }
        }
      }
      .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 44)
      // Only the empty page fills the window. A list that is offered a height squeezes its texts.
      .frame(minHeight: isEmpty ? height : nil, alignment: .top)
    }
    .plusMenu(t("nav.add"), isHidden: finds) {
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
      HStack(spacing: 16) {
        Brand()
        Spacer(minLength: 0)
        SettingsButton(t, house: AnyView(HouseWall()))
      }
      .padding(.bottom, 14)
      // It is large already. Any larger, and its longest word would break.
      Headline(t("home.headline"), size: 38)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
      if let overview = library.overview, overview.things > 0 {
        Sentence(summary(overview), leading: 0) { _ in EmptyView() }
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
      ? t("home.more", ["first": names[0], "count": names.count - 1])
        // A number stays with what it counts.
        .replacing(#/(\d) /#) { $0.1 + "\u{a0}" } : words.list(names)
    let opens = t.pieces("home.openTo", ["names": who, "count": count])
    return total + [gap] + words.apart(opens)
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
  @State private var finds = false

  var body: some View {
    ShelfPage(finds: finds) { _ in
      VStack(alignment: .leading, spacing: 24) {
        if let overview = library.overview,
          let zone = overview.zones.first(where: { $0.id == zoneID })
        {
          if !finds {
            Headline(zone.header.map(words.title) ?? zone.name, size: 34).transition(.opacity)
          }
          Shelf(overview: overview, inside: zone, path: $path, finds: $finds)
        }
      }
      .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 40)
    }
  }
}

/// A page that scrolls and has a `Shelf`. A search begins and ends at its top.
private struct ShelfPage<Content: View>: View {
  let finds: Bool
  @ViewBuilder let content: (_ height: CGFloat) -> Content
  /// Without the keyboard, which would take its part away.
  @State private var height: CGFloat = 0
  @State private var position = ScrollPosition()
  @Environment(Library.self) private var library

  var body: some View {
    GeometryReader { area in
      ScrollView { content(height) }
        .scrollPosition($position)
        .scrollIndicators(.hidden)
        .onChange(of: area.size.height, initial: true) {
          if !finds || height == 0 { height = area.size.height }
        }
        .scrollDismissesKeyboard(.immediately)
        .refreshable { await library.load() }
        .scrollEdgeEffectStyle(.soft, for: .top)
        .onChange(of: finds) { position.scrollTo(edge: .top) }
    }
  }
}
