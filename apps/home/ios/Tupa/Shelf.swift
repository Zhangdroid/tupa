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
  /// The only one whose things are shown, chosen in the list of everyone.
  var only: Binding<Reader?> = .constant(nil)
  @Environment(Library.self) private var library
  @Environment(Uploads.self) private var uploads
  @Environment(\.words) private var words
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var listing: Listing?
  /// Every kind that was here since the page opened.
  @State private var windows: [Kind] = []
  @State private var chosen: String?
  /// How many kinds fit in one line besides everything.
  @State private var fits = KindRow.most
  @State private var who = Who.all
  @State private var search = ""
  @FocusState private var isSearching: Bool
  @State private var open: Item?
  /// What came with the last files. The list begins with the latest day of a thing, so a photo from
  /// last year would stand far below.
  @State private var arrived: [Item] = []
  /// The room that the list keeps. It follows a list that gets shorter with the same motion.
  @State private var room: CGFloat = 0

  private struct Ask: Hashable {
    let question: Question
    let version: Int
  }
  private struct Arrival: Hashable {
    let ids: [String]
    let version: Int
  }

  var body: some View {
    let found = kinds(in: inside?.contents ?? overview.zones.flatMap(\.types))
    let kinds = keep(windows, beside: found)
    let kind = kinds.first { $0.id == chosen }
    let meaning = meaning(
      of: search, kinds: found.map { ($0, words.kind($0)) }, locale: words.locale)
    let question = Question.list(
      of: overview, kind: kind, who: who, search: search, inside: inside, also: meaning?.also,
      reader: one)
    let isWhole = inside == nil && kind == nil && who == .all && one == nil && search.isEmpty
    let arrived = isWhole && !finds ? arrived : []
    let fresh = uploads.waiting == 0 && inside == nil ? uploads.fresh : []
    VStack(alignment: .leading, spacing: 18) {
      if !finds {
        let choices = choices(of: kinds, in: inside.map { [$0] } ?? overview.zones)
        KindWall(choices: choices, fits: fits, chosen: $chosen)
          .padding(.top, 20)
          .transition(.opacity)
        KindRow(choices: choices, chosen: $chosen, fits: $fits)
          .transition(.opacity)
      }
      tools
      if let meaning {
        Text(meaning.says.joined(separator: " · ")).foregroundStyle(.muted)
          .transition(.opacity)
      }
      if !search.isEmpty, let meant = listing?.meant {
        Text(t("home.meant", ["words": meant.typed, "meant": meant.found])).foregroundStyle(.muted)
          .transition(.opacity)
      }
      if !arrived.isEmpty {
        VStack(alignment: .leading, spacing: 5) {
          CardTitle(t("upload.fresh"))
          ItemList(items: arrived, overview: overview, open: $open)
        }
        .padding(.vertical, 8)
        .transition(.opacity)
      }
      list(
        photos: kinds.first { $0.id == "photos" }?.types, question: question,
        above: Set(arrived.map(\.id)))
    }
    .onChange(of: found, initial: true) { windows = kinds }
    .onChange(of: only.wrappedValue) { _, reader in
      guard let reader else { return }
      (who, chosen) = (reader.via == nil ? .apps : .people, nil)
    }
    .task(id: Ask(question: question, version: library.version)) {
      let listing = listing ?? Listing(library)
      self.listing = listing
      // Someone who types asks once, not for every letter.
      if listing.question != nil, !search.isEmpty { try? await Task.sleep(for: .milliseconds(250)) }
      if !Task.isCancelled { await listing.show(question) }
    }
    .task(id: Arrival(ids: fresh, version: library.version)) {
      // Without an answer, what stands there stays.
      guard let items = try? await library.arrived(fresh), !Task.isCancelled else { return }
      withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { self.arrived = items }
    }
    .sheet(item: $open) { item in
      DetailSheet(item: item) { path.append(.inside($0)) }
    }
  }

  /// What the chosen one can open now. Nothing once they lost it.
  private var one: Reach? {
    guard let reader = only.wrappedValue else { return nil }
    return reach(overview.zones, doors: overview.doors).first {
      $0.reader.id == reader.id && $0.reader.sort == reader.sort
    }
  }
  /// Nothing is ticked while the list belongs to one of them. Any choice takes its place.
  private var access: Binding<Who?> {
    Binding {
      one == nil ? who : nil
    } set: { next in
      guard let next else { return }
      (who, only.wrappedValue) = (next, nil)
    }
  }

  /// Everything, and then each kind. While someone asks who can open them, only those count.
  private func choices(of kinds: [Kind], in zones: [Inventory.Zone]) -> [KindChoice] {
    let one = one
    let open =
      who == .all
      ? nil
      : openKinds(
        who == .people ? one?.shared(among: zones) ?? zones : zones,
        doors: one?.doors ?? overview.doors, who: who)
    let total = zones.reduce(0) { $0 + $1.things }
    let all = KindChoice(
      id: "", icon: .arch, name: t("nav.all"), things: total, shown: open?.total ?? total)
    return [all]
      + kinds.map { kind in
        KindChoice(
          id: kind.id, icon: TupaIcon(rawValue: kind.icon) ?? .chip, name: words.kind(kind),
          things: kind.count, shown: open.map { $0.kinds[kind.id] ?? 0 } ?? kind.count)
      }
      // Nobody looks for what is not there. What ran out during this visit stays, so that nothing
      // moves when someone deletes the last one, and it is still in its place when they undo it.
      .filter { $0.shown > 0 || $0.id == chosen || (open == nil && $0.things == 0) }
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
        ChipMenu(
          t("nav.access"),
          chosen: one.map { words.reader($0.reader) }
            ?? (who == .all ? nil : t("nav.\(who.rawValue)"))
        ) {
          Picker(t("nav.access"), selection: access) {
            Text(t("nav.all")).tag(Who?.some(.all))
            Text(t("nav.people")).tag(Who?.some(.people))
            Text(t("nav.apps")).tag(Who?.some(.apps))
          }
        }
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

  /// `above` stands over the list already, so it is not in it a second time.
  @ViewBuilder private func list(photos: [String]?, question: Question, above: Set<String>)
    -> some View
  {
    if let listing, listing.failed {
      Failed { library.changed() }
    } else if let listing, let items = listing.items {
      let shown = items.filter { $0.id != inside?.header?.id && !above.contains($0.id) }
      // The old list stays until the new one is there, in the form that it had.
      let isWall =
        photos != nil && listing.question?.types == photos && shown.allSatisfy(\.isPhoto)
      VStack(spacing: 0) {
        // One form fades into the other in the same place, and rows that stay glide. Photos have no
        // room of their own above them, as the rows of the list do.
        ZStack(alignment: .top) {
          if shown.isEmpty, above.isEmpty {
            nothing.transition(.opacity)
          } else if isWall {
            PhotoWall(items: shown, overview: overview, open: $open)
              .padding(.top, 6).transition(.opacity)
          } else {
            ItemList(items: shown, overview: overview, inside: inside?.id, open: $open)
              .padding(.top, -3).transition(.opacity)
          }
        }
        if listing.hasMore {
          Color.clear.frame(height: 1).onScrollVisibilityChange { if $0 { more(listing) } }
        }
      }
      // A page that is scrolled down would jump if its end came up at once.
      .onGeometryChange(for: CGFloat.self) {
        $0.size.height
      } action: { height in
        // A lazy list guesses its height anew whenever its room changes. Following every guess upwards
        // never ends, and the app stands still.
        guard height < room || height > room * 1.05 else { return }
        withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { room = height }
      }
      .frame(minHeight: room, alignment: .top)
      .opacity(listing.question == question ? 1 : 0.5)
      .animation(
        reduceMotion ? .easeOut(duration: 0.2) : TupaTokens.Motion.morph, value: listing.question
      )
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

/// One kind of thing that the list can be narrowed to. Without an ID it is everything.
private struct KindChoice: Identifiable {
  let id: String
  let icon: TupaIcon
  let name: String
  let things: Int
  /// How many of them the chosen readers can open.
  let shown: Int
}

/// A chip that opens a list. It is dark and shows what was chosen, or else what it is about.
private struct ChipMenu<Items: View>: View {
  let title: String
  let chosen: String?
  let count: String?
  let items: Items

  init(
    _ title: String, chosen: String?, count: String? = nil, @ViewBuilder items: () -> Items
  ) {
    (self.title, self.chosen, self.count) = (title, chosen, count)
    self.items = items()
  }

  var body: some View {
    Menu {
      items
    } label: {
      HStack(spacing: 6) {
        ChipWords(name: chosen ?? title, count: chosen == nil ? nil : count)
        TupaIconView(.down).frame(width: 14, height: 14).opacity(0.72)
      }
      .chip(isOn: chosen != nil)
    }
    .menuOrder(.fixed)
    .fixedSize()
    .accessibilityLabel(title).accessibilityValue(chosen ?? "")
  }
}

private struct ChipWords: View {
  let name: String
  let count: String?
  var body: some View {
    HStack(spacing: 6) {
      Text(name).font(tupaFont(15, .semibold, relativeTo: .subheadline))
      if let count {
        Text(count).font(tupaFont(14, relativeTo: .footnote)).monospacedDigit().opacity(0.72)
      }
    }
    .lineLimit(1)
  }
}

extension View {
  fileprivate func chip(isOn: Bool) -> some View {
    fixedSize()
      .padding(.horizontal, 15)
      .frame(minHeight: TupaTokens.Size.control)
      .foregroundStyle(isOn ? .onInk : .ink)
      .background(isOn ? AnyShapeStyle(.ink) : AnyShapeStyle(.field), in: .capsule)
      .contentShape(.capsule)
      .animation(.easeOut(duration: 0.2), value: isOn)
      .dynamicTypeSize(...DynamicTypeSize.accessibility1)
  }
}

/// The first kinds as ordinary buttons in one line, as many as fit, and a list with the others.
private struct KindRow: View {
  /// More would be a wall of buttons, also on a wide screen.
  static let most = 5
  let choices: [KindChoice]
  @Binding var chosen: String?
  @Binding var fits: Int
  @Environment(\.words) private var words

  private var on: String { choices.contains { $0.id == chosen } ? chosen ?? "" : "" }

  var body: some View {
    ViewThatFits(in: .horizontal) {
      ForEach(Array((1...Self.most).reversed()), id: \.self) { room in
        row(room).onAppear { fits = room }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .sensoryFeedback(.selection, trigger: chosen)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(t("nav.kinds"))
  }

  private func row(_ room: Int) -> some View {
    let rest = choices.dropFirst(room + 1)
    let inRest = rest.first { $0.id == on }
    return HStack(spacing: 8) {
      ForEach(choices.prefix(room + 1)) { choice in chip(choice, isOn: choice.id == on) }
      if !rest.isEmpty {
        ChipMenu(
          t("nav.more"), chosen: inRest?.name, count: inRest.map { words.count($0.shown) }
        ) {
          RestPicker(choices: rest, chosen: $chosen)
        }
      }
    }
  }

  /// A second tap lets go of it.
  private func chip(_ choice: KindChoice, isOn: Bool) -> some View {
    Button {
      chosen = isOn || choice.id.isEmpty ? nil : choice.id
    } label: {
      ChipWords(name: choice.name, count: choice.id.isEmpty ? nil : words.count(choice.shown))
        .chip(isOn: isOn)
    }
    .buttonStyle(PressButton())
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(isOn ? .isSelected : [])
  }
}

/// The kinds that have no button of their own, each with its number.
private struct RestPicker: View {
  let choices: ArraySlice<KindChoice>
  @Binding var chosen: String?
  @Environment(\.words) private var words
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    Picker(t("nav.kinds"), selection: $chosen) {
      ForEach(choices) { choice in
        MenuLabel("\(choice.name)  \(words.count(choice.shown))", choice.icon, scheme)
          .tag(String?.some(choice.id))
      }
    }
  }
}

/// A picture of the row below it: one window for each button there, with the lamp on in the chosen
/// one, and a small light on its sill for each thing. It says nothing in words, because the row
/// does. It is a second way to choose.
private struct KindWall: View {
  let choices: [KindChoice]
  let fits: Int
  @Binding var chosen: String?

  /// The last one stands for the list: what was chosen there, or a parcel with all of it.
  private var windows: [KindChoice] {
    let rest = choices.dropFirst(fits + 1)
    guard let next = rest.first else { return choices }
    let last =
      rest.first { $0.id == chosen }
      ?? KindChoice(
        id: next.id, icon: .parcel, name: "", things: rest.reduce(0) { $0 + $1.things },
        shown: rest.reduce(0) { $0 + $1.shown })
    return choices.prefix(fits + 1) + [last]
  }

  var body: some View {
    let windows = windows
    let on = windows.contains { $0.id == chosen } ? chosen : ""
    Wall(
      lamps: windows.map { $0.id == on ? 1 : 0 }, things: windows.map(\.things),
      bright: windows.map { Double($0.shown) / Double(max(1, $0.things)) }
    ) {
      WindowRows(windows, most: windows.count) { window, tall in
        let picture = WallWindow(.scene(window.icon.rawValue), tall: tall)
        if choices.prefix(fits + 1).contains(where: { $0.id == window.id }) {
          Button {
            chosen = window.id == on || window.id.isEmpty ? nil : window.id
          } label: {
            picture
          }
          .buttonStyle(WindowButton())
        } else {
          Menu {
            RestPicker(choices: choices.dropFirst(fits + 1), chosen: $chosen)
          } label: {
            picture
          }
          .menuOrder(.fixed)
        }
      }
    }
    .frame(maxWidth: 600).frame(maxWidth: .infinity)
    // A band that ends just beyond the edges of the screen, so only its upper edge crumbles.
    .padding(.horizontal, -22)
    .animation(.easeOut(duration: 0.2), value: windows.map(\.shown))
    .accessibilityHidden(true)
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
        }
        .buttonStyle(RowButton())
        // A row glides in one piece, not its words each on their own.
        .geometryGroup()
      }
    }
  }

  private func row(_ item: Item) -> some View {
    HStack(alignment: .top, spacing: 14) {
      Thumb(item: item).frame(width: 52, height: 52)
      VStack(alignment: .leading, spacing: 4) {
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
              names.prefix(2).joined(separator: words.comma)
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
    if let days = words.days(of: record) { parts.append(days) }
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
