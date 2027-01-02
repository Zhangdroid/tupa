import NoteCore
import SwiftUI
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaTime
import TupaTokens
import TupaUI

struct HomeScreen: View {
  @Environment(RecordStore.self) private var store
  @Environment(Shelf.self) private var shelf
  @State private var q = ""
  @FocusState private var isSearching: Bool

  var body: some View {
    let library = shelf.library
    GeometryReader { area in
      ScrollView {
        VStack(alignment: .leading, spacing: 26) {
          header
          if library.notes.isEmpty {
            if store.display.allowsEmpty { empty(picture: area.size.height * 0.4) }
          } else {
            wall
          }
          SyncNote(t, empty: library.notes.isEmpty)
        }
        .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 56)
        .frame(minHeight: area.size.height, alignment: .top)
      }
      .scrollIndicators(.hidden)
      .scrollBounceBehavior(.basedOnSize)
      .scrollDismissesKeyboard(.immediately)
    }
    .plusButton(t("nav.add"), isHidden: isSearching || (library.notes.isEmpty && store.display.allowsEmpty)) { shelf.write() }
  }

  private var header: some View {
    HStack {
      TimelineView(.everyMinute) { _ in Brand(t("home.title"), note: words.days.long(.today)) }
      Spacer()
      SettingsButton(t, more: { BringCard() })
    }
  }

  @ViewBuilder private var wall: some View {
    let library = shelf.library
    let near = nearTrip(library.notes, library.trips)
    let isNarrow = !q.allSatisfy(\.isWhitespace)
    SearchField(t("wall.search"), text: $q, isActive: $isSearching, clear: t("wall.clear"))
    // Whoever searches wants what is found, right below the field.
    if !isNarrow {
      StillOpen(near: near)
      if let near { NearCard(near: near) }
    }
    let groups = groups(isNarrow, near)
    ForEach(groups) { group in
      LazyVStack(alignment: .leading, spacing: 14) {
        if group.id != "first" {
          Text(group.id == "year" ? t("wall.group.year") : group.id)
            .font(tupaFont(20, .bold, relativeTo: .title3)).accessibilityAddTraits(.isHeader)
        }
        ForEach(group.notes) { Tile(note: $0, q: q) }
      }
    }
    if isNarrow, groups.isEmpty {
      EmptyNote(t("wall.nothing"), detail: t("wall.nothingBody"))
    }
  }
  private func groups(_ isNarrow: Bool, _ near: NearTrip?) -> [NoteGroup] {
    let library = shelf.library
    // Whoever looks for “trip” means every note with one in it.
    let some = findNotes(library.notes, q) { id in
      library.things[id].map { $0.title + " " + words.kind($0.kind) }
    }
    // What stands on the trip is not repeated below it.
    let above = Set(isNarrow ? [] : near.map(besideIt)?.map(\.id) ?? [])
    return groupNotes(some.filter { !above.contains($0.id) }, today: .today)
  }

  @ViewBuilder private func empty(picture: CGFloat) -> some View {
    SceneSlot(.arch).frame(minHeight: 130, maxHeight: picture).frame(maxHeight: .infinity)
    VStack(alignment: .leading, spacing: 12) {
      Text(t("home.empty")).font(tupaFont(34, .bold, relativeTo: .largeTitle)).tracking(-0.6)
        .fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
      Text(t("home.emptyBody")).foregroundStyle(.muted).fixedSize(horizontal: false, vertical: true)
      Button(t("nav.add")) { shelf.write() }.buttonStyle(PrimaryButton()).padding(.top, 14)
      BringButton().frame(maxWidth: .infinity)
    }
    .quietForScene()
  }
}

/// What is open in the others stands above the card, under their names.
@MainActor private func besideIt(_ near: NearTrip) -> [Note] {
  Array(near.notes.filter { $0.open == 0 }.prefix(3))
}

/// What is still open in the notes that matter now, under the name of each note, to be ticked off right here.
private struct StillOpen: View {
  let near: NearTrip?
  @Environment(Shelf.self) private var shelf
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  /// A line that was ticked here stays where it is for as long as the page is open.
  @State private var ticked: Set<String> = []
  /// A tick changes a note, which would bring it to the front under the finger.
  @State private var order: [String] = []
  @State private var isWhole = false

  private var current: [Note] {
    let ahead = Set(near?.notes.map(\.id) ?? [])
    let notes = currentNotes(shelf.library.notes, shelf.library.trips)
    // The trip that is near comes first.
    return notes.filter { ahead.contains($0.id) } + notes.filter { !ahead.contains($0.id) }
  }

  var body: some View {
    let place = Dictionary(uniqueKeysWithValues: order.enumerated().map { ($1, $0) })
    let current = current.enumerated().sorted {
      (place[$0.element.id] ?? .max, $0.offset) < (place[$1.element.id] ?? .max, $1.offset)
    }.map(\.element)
    let items = current.flatMap(\.items).filter { !$0.words.isEmpty }
    let open = items.count { !$0.done }
    let all = items.filter { !$0.done || ticked.contains($0.id) }
    let shown = isWhole ? all : Array(all.prefix(3))
    VStack(alignment: .leading, spacing: 14) {
      Sentence(
        open > 0
          ? t.pieces("home.open", ["count": open])
          : t.pieces("home.count", ["count": shelf.library.notes.count])
      ) { _ in EmptyView() }
      .font(tupaFont(29, relativeTo: .title)).tracking(-0.4).foregroundStyle(.muted)
      if !all.isEmpty {
        VStack(alignment: .leading, spacing: 6) {
          ForEach(current.filter { note in shown.contains { $0.note.id == note.id } }) { note in
            Button { shelf.show(note) } label: {
              Text(note.title).font(tupaFont(15, .semibold, relativeTo: .subheadline))
                .foregroundStyle(.muted).multilineTextAlignment(.leading).frame(minHeight: 36)
                .contentShape(.rect)
            }
            .buttonStyle(PressButton())
            ForEach(shown.filter { $0.note.id == note.id }) { row($0) }
          }
          if isWhole || all.count > shown.count {
            Button {
              withAnimation(reduceMotion ? nil : TupaTokens.Motion.morph) { isWhole.toggle() }
            } label: {
              HStack(spacing: 6) {
                Text(isWhole ? t("home.less") : t("home.more", ["count": all.count - shown.count]))
                  .fontWeight(.semibold)
                TupaIconView(.down).frame(width: 18, height: 18)
                  .rotationEffect(.degrees(isWhole ? 180 : 0))
              }
              .frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(PressButton())
          }
        }
      }
    }
    .onAppear { if order.isEmpty { order = self.current.map(\.id) } }
  }

  private func row(_ item: OpenItem) -> some View {
    Button { toggle(item) } label: {
      HStack(alignment: .center, spacing: 3) {
        TickBox(isDone: item.done).frame(width: 44, height: 44).padding(.leading, -10)
        Text(item.words).strikethrough(item.done, color: .muted)
          .foregroundStyle(item.done ? .muted : .ink)
          .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
        Spacer(minLength: 0)
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .ignore).accessibilityLabel(item.words)
    .accessibilityAddTraits(item.done ? [.isButton, .isSelected] : .isButton)
  }
  private func toggle(_ item: OpenItem) {
    UIImpactFeedbackGenerator(style: .light).impactOccurred()
    ticked.insert(item.id)
    var draft = item.note.draft
    draft.content = tick(draft.content, item.index, !item.done)
    shelf.attempt {
      try shelf.store.saveNote(item.note.id, draft)
      shelf.keep(item.note.id, draft)
    }
  }
}

/// The box of the paper, for a list. The line around it takes the finger.
private struct TickBox: UIViewRepresentable {
  let isDone: Bool
  func makeUIView(context: Context) -> Tick {
    let tick = Tick()
    (tick.isUserInteractionEnabled, tick.isAccessibilityElement) = (false, false)
    return tick
  }
  func updateUIView(_ tick: Tick, context: Context) { tick.show(isDone, "") }
}

/// The trip that is near is its photo, and the notes about it lie on it.
private struct NearCard: View {
  let near: NearTrip
  @Environment(Shelf.self) private var shelf
  var body: some View {
    let trip = near.trip
    let ref = Ref(type: tripType, zoneId: trip.zoneId, id: trip.id)
    VStack(alignment: .leading, spacing: 0) {
      Spacer(minLength: 84)
      Button { shelf.go(to: ref) } label: {
        VStack(alignment: .leading, spacing: 2) {
          Text(
            [words.phase(trip), words.range(trip.from, trip.to)].compactMap(\.self)
              .joined(separator: " · ")
          )
          .font(tupaFont(14, .semibold, relativeTo: .footnote))
          Text(trip.title).font(tupaFont(26, .bold, relativeTo: .title)).tracking(-0.5)
            .multilineTextAlignment(.leading)
        }
        .padding(.horizontal, 24).padding(.top, 48).padding(.bottom, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
          LinearGradient(
            colors: [.shade.opacity(0), .shade.opacity(0.62)], startPoint: .top, endPoint: .bottom)
        }
        .contentShape(.rect)
      }
      .buttonStyle(PressButton()).disabled(!shelf.canOpen(ref))
      VStack(spacing: 0) {
        ForEach(besideIt(near)) { note in
          Button { shelf.show(note) } label: {
            HStack(spacing: 12) {
              TupaIconView(.notebook).frame(width: 20, height: 20)
              Text(note.title).fontWeight(.semibold).multilineTextAlignment(.leading)
              Spacer(minLength: 0)
              TupaIconView(.right).frame(width: 18, height: 18)
            }
            .padding(.horizontal, 12).padding(.vertical, 8).frame(minHeight: 48)
            .contentShape(.rect)
          }
          .buttonStyle(PressButton())
        }
      }
      .padding(.horizontal, 12).padding(.bottom, 12)
      .background(Color.shade.opacity(0.62))
    }
    .foregroundStyle(Color.onPhoto)
    .environment(\.colorScheme, .dark)
    .background { TripPicture(trip: trip) }
    .clipShape(.rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
    .shadow(color: .shade.opacity(0.16), radius: 14, y: 8)
  }
}
