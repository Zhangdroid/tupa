import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaScenes
import TupaTokens
import TupaUI
import TupaWorld

/// Every trip as its photo. The one under way, or the nearest, is large and says what comes next.
struct HomeScreen: View {
  let trips: [Trip]
  /// Shared with the pages, so that a trip opens out of its card and goes back into it.
  let space: Namespace.ID
  @Environment(Router.self) private var router
  @Environment(Session.self) private var session
  @Environment(RecordStore.self) private var store
  @AppStorage("earlier.hidden") private var hidesEarlier = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var showsPast = false

  var body: some View {
    let past = trips.filter { $0.phase == .past }
    let ahead = trips.filter { $0.phase != .past }
    let offersEarlier = !hidesEarlier && session.earlier.speaks(in: store)
    GeometryReader { area in
      let picture = min(area.size.height * 0.46, 420)
      ZStack(alignment: .top) {
        ScrollView {
          VStack(alignment: .leading, spacing: 16) {
            Mast()
            EarlierCard()
            if trips.isEmpty && store.display.allowsEmpty {
              // The card already says what to do first, so the picture alone follows it.
              if !offersEarlier {
                // The words stand at the bottom, where the thumb is. The picture has the middle, with
                // the same room above and below it.
                GeometryReader { room in
                  // The arch stands a little above the middle of its place.
                  SceneSlot(.arch).offset(y: room.size.height * 0.138)
                }
                .frame(minHeight: 220, maxHeight: 420).frame(maxHeight: .infinity)
                .padding(.vertical, 28)
                empty
              } else {
                SceneSlot(.arch).frame(height: picture)
              }
            }
            if let first = ahead.first {
              Poster(
                trip: first, space: space,
                height: min(520, max(408, (area.size.height + 90) * 0.49)))
            }
            ForEach(ahead.dropFirst()) { Poster(trip: $0, space: space) }
            if !past.isEmpty, ahead.isEmpty {
              // With nothing ahead, the places that people have been are the page.
              empty
              heading(t("home.past")).padding(.top, 16)
              ForEach(past) { Poster(trip: $0, space: space) }
            } else if !past.isEmpty {
              finished(past, open: showsPast)
            }
            // It stands beside the plus, so it keeps clear of it.
            // The stack keeps the room also while there is nothing to say.
            VStack { SyncNote(t, empty: trips.isEmpty) }
              .padding(.trailing, 84).padding(.top, 12)
              .frame(minHeight: 64)
          }
          // Everything stands on the same two edges.
          .padding(.horizontal, 20)
          .padding(.top, 8).padding(.bottom, 12)
          .frame(minHeight: trips.isEmpty ? area.size.height : nil, alignment: .top)
          .animation(TupaTokens.Motion.morph, value: trips.count)
          .animation(TupaTokens.Motion.morph, value: offersEarlier)
        }
        .scrollIndicators(.hidden)
        .scrollBounceBehavior(.basedOnSize)
        .onScrollGeometryChange(for: CGFloat.self) {
          $0.contentOffset.y
        } action: {
          Tilt.shared.scroll($1 - $0)
        }
      }
    }
  }

  private func heading(_ text: String) -> some View {
    Text(text).font(tupaFont(20, .semibold, relativeTo: .title3))
      .accessibilityAddTraits(.isHeader)
  }

  private var empty: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(t("home.empty")).font(tupaFont(42, .bold, relativeTo: .largeTitle)).tracking(-0.8)
        .accessibilityAddTraits(.isHeader)
      Text(t("home.emptyBody")).foregroundStyle(.muted)
      Button(t("home.new")) { router.form = .trip(nil) }.buttonStyle(PrimaryButton())
        .padding(.top, 18)
    }
    .quietForScene()
  }

  /// Finished trips step back to one line each.
  private func finished(_ past: [Trip], open: Bool) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Button {
        withAnimation(reduceMotion ? nil : .smooth(duration: open ? 0.36 : 0.58)) {
          showsPast.toggle()
        }
      } label: {
        HStack(spacing: 10) {
          heading(t("home.past"))
          Spacer()
          Text(String(past.count)).foregroundStyle(.muted).monospacedDigit()
          TupaIconView(.down).frame(width: 20, height: 20)
            .rotationEffect(.degrees(open ? 180 : 0))
        }
        .frame(minHeight: 48)
      }
      .buttonStyle(RowButton())
      if open {
        VStack(spacing: 0) { ForEach(past) { PastRow(trip: $0, space: space) } }
          .transition(
            reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))
      }
    }
    .clipped()
    .padding(.top, 8)
  }
}

/// The icon and name of the app with the day, and the person. They name the page, so no title follows it.
private struct Mast: View {
  @Environment(Router.self) private var router
  @Environment(RecordStore.self) private var store

  var body: some View {
    HStack(spacing: 8) {
      TimelineView(.everyMinute) { clock in
        Brand("Trip", note: formats.longDay(clock.date.day(in: .current)))
      }
      Spacer()
      AssistantButton(t) { Task { await store.sync() } }
      AccountAvatarButton(t("settings.title")) { router.showsSettings = true }
    }
  }
}

/// Holding a card offers what else can be done with its trip.
private struct TripMenu: ViewModifier {
  let trip: Trip
  let radius: CGFloat
  @Environment(Router.self) private var router
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(\.colorScheme) private var scheme

  func body(content: Content) -> some View {
    content
      .contentShape(.contextMenuPreview, .rect(cornerRadius: radius, style: .continuous))
      .contextMenu {
        if !trip.readOnly, let plan = store.plan(trip.id) {
          Button {
            router.form = .trip(plan)
          } label: {
            MenuLabel(t("common.edit"), .edit, scheme)
          }
          if let copy = plan.copyLink {
            ShareLink(item: copy, subject: Text(trip.title)) {
              MenuLabel(t("copy.send"), .share, scheme)
            }
          }
          if trip.owner == nil {
            Button(role: .destructive) {
              remove(plan)
            } label: {
              MenuLabel(t("common.delete"), .trash, scheme)
            }
          }
        }
      }
  }
  private func remove(_ plan: TripPlan) {
    do {
      let undo = try store.removeTrip(plan)
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}

private struct PastRow: View {
  let trip: Trip
  let space: Namespace.ID
  @Environment(Router.self) private var router
  @Environment(PhotoHost.self) private var photos

  var body: some View {
    Button {
      router.enter(trip.id)
    } label: {
      HStack(spacing: 14) {
        Group {
          if let photo = trip.backdrop, photos.canShow(photo) {
            PhotoThumb(photo, side: 60)
          } else {
            SceneCover(trip.scene.rawValue, .wide).frame(width: 60, height: 60)
              .clipShape(.rect(cornerRadius: 18, style: .continuous))
          }
        }
        .matchedTransitionSource(id: trip.id, in: space) {
          $0.clipShape(.rect(cornerRadius: 18, style: .continuous))
        }
        VStack(alignment: .leading, spacing: 4) {
          Text(trip.title).font(tupaFont(17, .semibold))
          Text(formats.facts(trip).joined(separator: " · "))
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        .multilineTextAlignment(.leading)
        Spacer(minLength: 0)
        TupaIconView(.right).frame(width: 20, height: 20).foregroundStyle(.muted)
      }
      .padding(.vertical, 7)
    }
    .buttonStyle(RowButton())
    .modifier(TripMenu(trip: trip, radius: 18))
  }
}

/// Lines this close leave no room below the last one, and a “y” there would lose its tail.
private struct WholeLetters: TextRenderer {
  var displayPadding: EdgeInsets { EdgeInsets(top: 8, leading: 4, bottom: 16, trailing: 4) }
  func draw(layout: Text.Layout, in context: inout GraphicsContext) {
    for line in layout { context.draw(line) }
  }
}

private struct Poster: View {
  let trip: Trip
  let space: Namespace.ID
  /// Only the first poster has one.
  var height: CGFloat?
  @Environment(Router.self) private var router
  @Environment(RecordStore.self) private var store
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var textSize
  /// The scheme of the page. The card itself is dark in both.
  @Environment(\.colorScheme) private var scheme
  @State private var pressed = false

  var body: some View {
    let feature = height != nil
    let shape = RoundedRectangle(cornerRadius: TupaTokens.Radius.card, style: .continuous)
    AtLeast(height: height ?? 230) {
      VStack(alignment: .leading, spacing: 4) {
        HStack(alignment: .top) {
          chip
          Spacer(minLength: 10)
          if trip.people.count > 1 {
            Faces(trip.looks, label: t("trip.people", ["count": trip.people.count]))
          }
        }
        .fixedSize(horizontal: false, vertical: true)
        // A tap on the words is a tap on the card behind them.
        .allowsHitTesting(false)
        Spacer(minLength: 24)
        Group {
          Text(formats.caption(trip)).font(tupaFont(14, .semibold, relativeTo: .footnote))
          Text(trip.title)
            .font(tupaFont(feature ? 40 : 30, .bold, relativeTo: .largeTitle)).tracking(-0.8)
            .lineHeight(.multiple(factor: 1.05))
            .textRenderer(WholeLetters())
        }
        // They begin where the words of the label above and of the plan below begin.
        .padding(.horizontal, 14)
        .fixedSize(horizontal: false, vertical: true)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        if feature { next }
      }
      .padding(16)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .background {
      Button {
        router.enter(trip.id)
      } label: {
        PhotoPicture(trip.backdrop) { SceneCover(trip.scene.rawValue, feature ? .tall : .wide) }
          .overlay { shade }
          .contentShape(.rect)
      }
      .buttonStyle(Pressing(pressed: $pressed))
      .accessibilityLabel(
        [trip.title, formats.phase(trip.phase), formats.caption(trip)].joined(separator: ", "))
    }
    .foregroundStyle(.ink)
    .environment(\.colorScheme, .dark)
    .clipShape(shape)
    // A dark photo or drawing ends in the color of a dark page, so a thin line keeps its edge.
    .overlay {
      shape.strokeBorder(.white.opacity(scheme == .dark ? 0.15 : 0), lineWidth: 1)
        .allowsHitTesting(false)
    }
    .modifier(TripMenu(trip: trip, radius: TupaTokens.Radius.card))
    .matchedTransitionSource(id: trip.id, in: space) { $0.clipShape(shape) }
    .shadow(color: .shade.opacity(0.22), radius: 12, y: 8)
    .scaleEffect(pressed && !reduceMotion ? 0.985 : 1)
    .animation(TupaTokens.Motion.lift, value: pressed)
  }

  private var shade: some View {
    // Large words reach further up the photo, and the shade goes with them.
    let large = textSize >= .xxLarge
    return ZStack {
      LinearGradient(
        stops: [
          .init(color: .shade.opacity(0), location: large ? 0.1 : 0.32),
          .init(color: .shade.opacity(0.62), location: large ? 0.46 : 0.66),
          .init(color: .shade.opacity(0.76), location: 1),
        ], startPoint: .top, endPoint: .bottom)
      LinearGradient(
        stops: [
          .init(color: .shade.opacity(0.34), location: 0),
          .init(color: .shade.opacity(0), location: 0.32),
        ], startPoint: .top, endPoint: .bottom)
    }
  }

  /// How far along the trip is, and what the clock and the sky say there.
  private var chip: some View {
    // Where one line has no room for everything, the time there goes first: the page of the trip has it
    // too. Only large text takes a second line, so that the card never grows wider than the page.
    ViewThatFits(in: .horizontal) {
      Line(spacing: 10) {
        phase
        if height != nil {
          localTime
          weather
        }
      }
      Line(spacing: 10) {
        phase
        if height != nil { weather }
      }
      VStack(alignment: .leading, spacing: 0) {
        phase
        if height != nil {
          Line(spacing: 10) {
            localTime
            weather
          }
        }
      }
    }
    .font(tupaFont(14, relativeTo: .footnote))
    .padding(.horizontal, 14).padding(.vertical, 6).frame(minHeight: 34)
    .onGlass(.clear.tint(.shade.opacity(0.3)), in: .capsule)
  }
  private var phase: some View {
    Text(trip.phase == .upcoming(days: 0) ? t("common.today") : formats.phase(trip.phase))
      .fontWeight(.bold).lineLimit(1)
  }
  private var localTime: some View {
    TimelineView(.everyMinute) { clock in
      let elsewhere =
        trip.timeZone.secondsFromGMT(for: clock.date)
        != TimeZone.current.secondsFromGMT(for: clock.date)
      if elsewhere {
        Text(formats.clock(clock.date.clock(in: trip.timeZone))).monospacedDigit()
      }
    }
  }
  private var weather: some View {
    WithWeather(trip: trip) { weather in
      if let now = weather?.now {
        let (emoji, move) = skyOf(now.condition, daylight: now.daylight)
        HStack(spacing: 4) {
          Degrees(now.temperature, size: 14)
          Living(emoji, move, size: 14)
        }
      }
    }
  }

  /// What comes next answers most questions without opening the trip.
  @ViewBuilder private var next: some View {
    if let stop = store.plan(trip.id)?.next {
      HStack(spacing: 4) {
        Button {
          router.enter(trip.id, day: stop.day)
        } label: {
          HStack(spacing: 12) {
            TupaIconView(stop.kind.icon).frame(width: 26, height: 26)
            VStack(alignment: .leading, spacing: 0) {
              TimelineView(.everyMinute) { clock in
                let isOn = stop.start <= clock.date
                let state = t(isOn ? "trip.nowOn" : waits)
                // On a narrow screen the time would stand alone on a second line, so one of the two goes.
                ViewThatFits(in: .horizontal) {
                  small(state + " · " + when(stop))
                  small(isOn ? state : when(stop))
                }
              }
              Text(stop.title).font(tupaFont(16, .semibold, relativeTo: .callout))
                .multilineTextAlignment(.leading)
            }
            // Large words wrap and make the card taller instead of being cut off.
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            if !stop.hasPlace { TupaIconView(.right).frame(width: 20, height: 20) }
          }
          .padding(.vertical, 11).padding(.leading, 14)
        }
        .buttonStyle(RowButton())
        if stop.hasPlace { Directions(stop: stop, near: trip.destinations.first?.name) }
      }
      .padding(.trailing, 12)
      .onGlass(
        .clear.tint(.shade.opacity(0.3)), in: .rect(cornerRadius: 22, style: .continuous)
      )
      .padding(.top, 14)
    }
  }
  private func when(_ stop: Stop) -> String {
    let day = formats.relativeDay(stop.day, in: trip.timeZone) ?? formats.day(stop.day)
    return stop.anytime ? day : day + " " + formats.clock(stop.start.clock(in: stop.timeZone))
  }
  private var waits: String {
    if case .upcoming = trip.phase { "trip.firstPlan" } else { "trip.upNext" }
  }
  private func small(_ text: String) -> some View {
    Text(text).font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted).monospacedDigit()
      .multilineTextAlignment(.leading)
  }
}

/// A card of one height that longer words may make taller. Its content always fills it.
private struct AtLeast: Layout {
  let height: CGFloat
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let words = subviews.first?.sizeThatFits(.init(width: proposal.width, height: nil)) ?? .zero
    return CGSize(width: proposal.width ?? words.width, height: max(height, words.height))
  }
  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    subviews.first?.place(at: bounds.origin, proposal: .init(bounds.size))
  }
}

/// Tells the card around a button that it is pressed.
private struct Pressing: ButtonStyle {
  @Binding var pressed: Bool
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.onChange(of: configuration.isPressed) { pressed = configuration.isPressed }
  }
}

struct KindMark: View {
  let kind: StopKind
  var body: some View {
    TupaIconView(kind.icon)
      .frame(width: 24)
      .frame(width: 40, height: 40)
      .background(.ink.opacity(0.08), in: .circle)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(t("kind.\(kind.rawValue)"))
  }
}
