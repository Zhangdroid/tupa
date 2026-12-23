import HomeCore
import SwiftUI
import TupaRecords
import TupaTokens
import TupaUI

/// The kinds of things, what narrows them, and the list.
struct Shelf: View {
  let overview: Overview
  var inside: Inventory.Zone?
  @Binding var path: [Place]
  /// While someone searches, the page holds the field and what it finds, and nothing else.
  @Binding var finds: Bool
  @Environment(Library.self) private var library
  @Environment(\.words) private var words
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var listing: Listing?
  @State private var chosen: String?
  @State private var who = Who.all
  @State private var search = ""
  @FocusState private var isSearching: Bool
  @State private var open: Item?

  private struct Ask: Hashable {
    let question: Question
    let version: Int
  }

  var body: some View {
    let kinds = kinds(in: inside?.contents ?? overview.zones.flatMap(\.types))
    let kind = kinds.first { $0.id == chosen }
    let question = Question.list(of: overview, kind: kind, who: who, search: search, inside: inside)
    VStack(alignment: .leading, spacing: 18) {
      if !finds { KindRow(kinds: kinds, total: total, chosen: $chosen).transition(.opacity) }
      tools
      // Photos have no room of their own above them, as the rows of the list do.
      list(isWall: kind?.id == "photos", question: question)
        .padding(.top, kind?.id == "photos" ? 6 : -3)
    }
    .task(id: Ask(question: question, version: library.version)) {
      let listing = listing ?? Listing(library)
      self.listing = listing
      // Someone who types asks once, not for every letter.
      if listing.question != nil, !search.isEmpty { try? await Task.sleep(for: .milliseconds(250)) }
      if !Task.isCancelled { await listing.show(question) }
    }
    .sheet(item: $open) { item in
      DetailSheet(item: item) { path.append(.inside($0)) }
    }
  }

  /// Who can open it, and the way to find it. The search takes the whole line while it is in use.
  private var tools: some View {
    HStack(spacing: 8) {
      if finds {
        SearchField(t("nav.search"), text: $search, isActive: $isSearching)
          .onAppear { isSearching = true }
          .transition(.opacity)
        round("common.close", .close, isFilled: true) {
          (search, isSearching) = ("", false)
          find(false)
        }
      } else {
        HStack(spacing: 8) {
          choice(.people, "nav.people")
          choice(.apps, "nav.apps")
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(t("who.title"))
        .transition(.opacity)
        Spacer(minLength: 0)
        // Not as heavy as the choices. The last icon ends where the words of the page end.
        HStack(spacing: 0) {
          round("nav.search", .search) { find(true) }
          if inside == nil { round("nav.bin", .trash) { path.append(.bin) } }
        }
        .padding(.trailing, -17)
      }
    }
    .sensoryFeedback(.selection, trigger: who)
    .onChange(of: isSearching) { _, isOn in
      if !isOn, search.isEmpty { find(false) }
    }
  }
  private func find(_ isOn: Bool) {
    withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { finds = isOn }
  }

  private func round(
    _ name: String, _ icon: TupaIcon, isFilled: Bool = false, action: @escaping () -> Void
  ) -> some View {
    Button(action: action) { IconLabel(t(name), icon, size: 24) }
      .buttonStyle(RoundButton(isFilled: isFilled))
  }

  /// A second tap lets go of it, as with the kinds.
  private func choice(_ value: Who, _ name: String) -> some View {
    let on = who == value
    return Button {
      who = on ? .all : value
    } label: {
      Text(t(name)).font(tupaFont(15, .semibold, relativeTo: .subheadline))
        .lineLimit(1).minimumScaleFactor(0.7)
        .padding(.horizontal, 16)
        .frame(minHeight: TupaTokens.Size.control)
        .foregroundStyle(on ? .onInk : .ink)
        .background(on ? AnyShapeStyle(.ink) : AnyShapeStyle(.field), in: .capsule)
        .animation(.easeOut(duration: 0.2), value: on)
    }
    .buttonStyle(PressButton())
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    .accessibilityAddTraits(on ? .isSelected : [])
  }

  private var total: Int {
    inside.map { $0.contents.reduce(0) { $0 + $1.count } } ?? overview.things
  }

  @ViewBuilder private func list(isWall: Bool, question: Question) -> some View {
    if let listing, listing.failed {
      Failed { library.changed() }
    } else if let listing, let items = listing.items {
      let shown = items.filter { $0.id != inside?.header?.id }
      // The old list stays until the new one is there, and is never drawn as the other sort.
      let isWall = isWall && shown.allSatisfy(\.isPhoto)
      Group {
        if shown.isEmpty {
          nothing
        } else if isWall {
          PhotoWall(items: shown, overview: overview, open: $open)
        } else {
          ItemList(items: shown, overview: overview, inside: inside?.id, open: $open)
        }
        if listing.hasMore {
          Color.clear.frame(height: 1).onScrollVisibilityChange { if $0 { more(listing) } }
        }
      }
      .opacity(listing.question == question ? 1 : 0.5)
      .animation(.easeOut(duration: 0.2), value: listing.question == question)
    }
  }
  private func more(_ listing: Listing) { Task { await listing.more() } }

  @ViewBuilder private var nothing: some View {
    if !search.isEmpty {
      EmptyNote(t("home.notFound"), detail: t("home.notFoundBody"))
    } else if who == .people {
      EmptyNote(t("home.nobody"), detail: t("home.nobodyBody"))
    } else if who == .apps {
      EmptyNote(t("home.noApps"), detail: t("home.noAppsBody"))
    } else {
      EmptyNote(t("home.empty"))
    }
  }
}

/// One opening in the wall for each kind. The light is on in the chosen one.
private struct KindRow: View {
  let kinds: [Kind]
  let total: Int
  @Binding var chosen: String?
  @Environment(\.words) private var words

  var body: some View {
    ScrollViewReader { reader in
      ScrollView(.horizontal) {
        // So wide that the next one looks out from behind the edge of a phone.
        HStack(alignment: .top, spacing: 8) {
          button(nil, .arch, t("nav.all"), total)
          ForEach(kinds) { kind in
            button(kind.id, TupaIcon(rawValue: kind.icon) ?? .chip, words.kind(kind), kind.count)
          }
        }
      }
      .scrollIndicators(.hidden)
      .contentMargins(.horizontal, 7, for: .scrollContent)
      .softEnds()
      .onChange(of: chosen) { withAnimation { reader.scrollTo(chosen ?? "") } }
    }
    .padding(.horizontal, -20)
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    .sensoryFeedback(.selection, trigger: chosen)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(t("nav.kinds"))
  }

  private func button(_ id: String?, _ icon: TupaIcon, _ name: String, _ count: Int) -> some View {
    let on = id == nil ? !kinds.contains { $0.id == chosen } : id == chosen
    return Button {
      chosen = on ? nil : id
    } label: {
      VStack(spacing: 8) {
        Niche(icon, lit: on)
        VStack(spacing: 1) {
          Text(name).font(tupaFont(15, on ? .bold : .medium, relativeTo: .subheadline))
            .foregroundStyle(on ? .ink : .muted)
          Text(words.count(count)).font(tupaFont(13, relativeTo: .footnote))
            .foregroundStyle(.muted).monospacedDigit()
        }
        .lineLimit(1)
      }
      .frame(minWidth: 80)
      .contentShape(.rect)
    }
    .buttonStyle(PressButton())
    .id(id ?? "")
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(on ? .isSelected : [])
  }
}

struct ItemList: View {
  let items: [Item]
  let overview: Overview
  var inside: String?
  @Binding var open: Item?
  @Environment(\.words) private var words

  var body: some View {
    LazyVStack(spacing: 4) {
      ForEach(items) { item in
        Button {
          open = item
        } label: {
          row(item)
        }.buttonStyle(RowButton())
      }
    }
  }

  private func row(_ item: Item) -> some View {
    HStack(alignment: .top, spacing: 14) {
      Thumb(item: item).frame(width: 52, height: 52)
      VStack(alignment: .leading, spacing: 2) {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
          Text(words.title(item.record)).font(tupaFont(17, .semibold))
            .frame(maxWidth: .infinity, alignment: .leading)
          Text(words.day(item)).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
            .monospacedDigit().fixedSize()
        }
        let about = about(item)
        if !about.isEmpty {
          Text(about).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        let readers = item.record.deleted ? [] : overview.readers(of: item.record)
        let names = readers.map(words.reader).reduce(into: [String]()) { names, name in
          if !names.contains(name) { names.append(name) }
        }
        if let first = readers.first {
          HStack(spacing: 5) {
            TupaIconView(first.icon, lit: true).frame(width: 16, height: 16)
            Text(
              names.prefix(2).joined(separator: ", ")
                + (names.count > 2 ? " +\(names.count - 2)" : ""))
          }
          .font(tupaFont(14, .medium, relativeTo: .footnote))
        }
      }
      .multilineTextAlignment(.leading)
      .frame(maxWidth: .infinity, minHeight: 52, alignment: .topLeading)
    }
    .padding(.vertical, 9)
  }

  private func about(_ item: Item) -> String {
    let (record, zone) = (item.record, overview.zone(of: item.record))
    let type = words.typeName(record.type)
    var parts: [String] = []
    if type != words.title(record) { parts.append(type) }
    if let zone, zone.header?.id == record.id {
      let count = zone.contents.reduce(0) { $0 + $1.count }
      if count > 0 { parts.append(t("item.entries", ["count": count])) }
    } else if let zone, !zone.personal, zone.id != inside, !record.deleted {
      parts.append(zone.header.map(words.title) ?? zone.name)
    }
    if let bytes = item.bytes { parts.append(words.bytes(bytes)) }
    return parts.joined(separator: " · ")
  }
}

/// Photos are recognized by sight, so they stand side by side.
private struct PhotoWall: View {
  let items: [Item]
  let overview: Overview
  @Binding var open: Item?
  @Environment(\.words) private var words

  var body: some View {
    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 14) {
      ForEach(items) { item in
        Button {
          open = item
        } label: {
          VStack(alignment: .leading, spacing: 5) {
            Thumb(item: item, radius: 18).aspectRatio(1, contentMode: .fit)
            HStack(spacing: 4) {
              Text(words.day(item)).lineLimit(1).minimumScaleFactor(0.8)
              if let first = overview.readers(of: item.record).first {
                TupaIconView(first.icon, lit: true).frame(width: 14, height: 14)
              }
            }
            .font(tupaFont(13, relativeTo: .footnote)).foregroundStyle(.muted)
            .padding(.leading, 4)
          }
        }
        .buttonStyle(PressButton())
        .accessibilityLabel("\(words.title(item.record)), \(words.day(item))")
      }
    }
  }
}

/// An icon that stands beside a field or a choice.
struct RoundButton: ButtonStyle {
  let isFilled: Bool
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .frame(width: TupaTokens.Size.control, height: TupaTokens.Size.control)
      .background(isFilled ? AnyShapeStyle(.field) : AnyShapeStyle(.clear), in: .circle)
      .contentShape(.rect)
      .opacity(configuration.isPressed ? 0.5 : 1)
  }
}
