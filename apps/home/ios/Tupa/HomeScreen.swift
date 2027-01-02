import HomeCore
import SwiftUI
import TupaAccount
import TupaAppUI
import TupaMessages
import TupaScenes
import TupaTokens
import TupaUI

struct HomeScreen: View {
  @Binding var path: [Place]
  @Environment(Library.self) private var library
  @Environment(Uploads.self) private var uploads
  @Environment(\.words) private var words
  @State private var adds = false
  @State private var preparing = false
  @State private var showsReaders = false
  /// The only one whose things are listed.
  @State private var only: Reader?

  @State private var finds = false
  /// A touch on the picture of the empty page shows the next one.
  @State private var scene = 0

  private var isEmpty: Bool { library.overview?.things == 0 }

  var body: some View {
    ShelfPage(finds: finds) { height in
      VStack(alignment: .leading, spacing: 24) {
        if !finds {
          VStack(spacing: 0) {
            header
            ServerNotice()
            UploadCard(preparing: preparing) { path.append(.bin) }
          }
          .transition(.opacity)
        }
        if let overview = library.overview {
          if overview.things == 0 {
            // Someone who has just chosen photos sees them arrive, and no offer to add some.
            if uploads.waiting == 0, !preparing { empty(picture: height * 0.4) }
          } else {
            Shelf(overview: overview, path: $path, finds: $finds, only: $only)
          }
        } else if library.failed {
          Failed { await library.load() }
        } else {
          LoadingNote(t("sync.loading"))
        }
      }
      .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 44)
      // Only the empty page fills the window. A list that is offered a height squeezes its texts.
      .frame(minHeight: isEmpty ? height : nil, alignment: .top)
    }
    .plusButton(t("nav.add"), isHidden: finds) { adds = true }
    .modifier(Adding(isOpen: $adds, preparing: $preparing))
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 16) {
        Brand()
        Spacer(minLength: 0)
        SettingsButton(t, house: AnyView(AccountSettings()), onSaved: library.changed)
      }
      .padding(.bottom, 14)
      // It is large already. Any larger, and its longest word would break.
      Headline(t("home.headline"), size: 38)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
      if let overview = library.overview, overview.things > 0 {
        let sentence = Sentence(summary(overview), leading: 0) { _ in EmptyView() }
          .font(tupaFont(18, relativeTo: .title3)).foregroundStyle(.muted)
        Group {
          if openThings(overview.zones, doors: overview.doors).count > 0 {
            // The names lead to all of them, because "4 more" alone makes people ask who they are.
            Button {
              showsReaders = true
            } label: {
              sentence.frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(.plain).accessibilityHint(t("who.title"))
          } else {
            sentence
            // Someone was invited, but nobody can open anything yet.
            if !reach(overview.zones, doors: overview.doors).isEmpty {
              Button {
                showsReaders = true
              } label: {
                Text(t("who.title")).underline().frame(minHeight: 44).contentShape(.rect)
              }
              .buttonStyle(.plain)
            }
          }
        }
        .sheet(isPresented: $showsReaders) {
          ReadersSheet {
            showsReaders = false
            path.append(.inside($0))
          } onReader: {
            showsReaders = false
            only = $0
          }
        }
      }
      // The card of the uploads says it already.
      if library.overview != nil && (uploads.waiting == 0 || uploads.stopped != .offline) {
        SyncNote(t, onSynced: library.changed)
      }
      ProblemsLine()
    }
  }

  /// How much there is, and who else can open it.
  private func summary(_ overview: Overview) -> [Messages.Piece] {
    let things = overview.things
    // Without files there is no size worth a word.
    let total =
      overview.bytes > 0
      ? t.pieces("home.total", ["count": things, "size": words.bytes(overview.bytes)])
      : t.pieces("home.totalOnly", ["count": things])
    let gap = Messages.Piece.text(words.gap)
    let (count, readers) = openThings(overview.zones, doors: overview.doors)
    guard count > 0 else { return total + [gap] + t.pieces("home.onlyYou", ["count": things]) }
    // A name stays on one line, unless it is as long as a line.
    let names = words.readers(readers).map { name in
      name.count > 20 ? name : name.replacing(" ", with: "\u{a0}")
    }
    let who =
      names.count > 2
      ? t("home.more", ["first": names[0], "count": names.count - 1])
        // A number stays with what it counts.
        .replacing(#/(\d) /#) { $0.1 + "\u{a0}" } : words.list(names)
    let opens = t.pieces(
      count < things ? "home.openTo" : "home.openToAll", ["names": who, "count": words.count(count)])
    return total + [gap]
      + words.apart(opens).map { $0 == .tag("b", who) ? .tag("go", who) : $0 }
  }

  @ViewBuilder private func empty(picture: CGFloat) -> some View {
    SceneSlot(SceneName.allCases, index: $scene, turnsOnTap: true)
      .sensoryFeedback(.selection, trigger: scene)
      .frame(minHeight: 140, maxHeight: picture).frame(maxHeight: .infinity)
    VStack(alignment: .leading, spacing: 12) {
      Text(t("home.empty")).font(tupaFont(28, .bold, relativeTo: .title)).tracking(-0.4)
        .accessibilityAddTraits(.isHeader)
      Text(t("home.emptyBody")).foregroundStyle(.muted)
        .fixedSize(horizontal: false, vertical: true)
      Button(t("nav.add")) { adds = true }.buttonStyle(PrimaryButton()).padding(.top, 14)
      Button(t("nav.bin")) { path.append(.bin) }
        .buttonStyle(QuietButton())
        .frame(maxWidth: .infinity)
    }
    .quietForScene()
  }
}

/// The first read did not work, and nothing is left from an earlier visit.
struct Failed: View {
  let retry: @MainActor () async -> Void
  var body: some View {
    LoadFailure(
      t("home.failed"), detail: t("home.failedBody"), action: t("home.retry"),
      loading: t("sync.loading"), retry: retry)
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
