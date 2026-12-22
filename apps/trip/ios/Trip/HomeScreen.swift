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
  @Environment(Router.self) private var router
  @Environment(Session.self) private var session
  @Environment(RecordStore.self) private var store
  @AppStorage("earlier.hidden") private var hidesEarlier = false
  @State private var showsPast = false

  private var namingTrip: Bool {
    if case .trip(nil) = router.form { true } else { false }
  }

  var body: some View {
    let past = trips.filter { $0.phase == .past }
    let ahead = trips.filter { $0.phase != .past }
    let offersEarlier = !hidesEarlier && session.earlier.speaks(in: store)
    GeometryReader { area in
      let picture = min(area.size.height * 0.46, 420)
      ZStack(alignment: .top) {
        // The picture behind the small sheet of a new trip changes with what is typed.
        if namingTrip || trips.isEmpty && router.open == nil && !offersEarlier {
          SceneSlot(.arch).frame(height: picture).padding(.top, 64)
        }
        ScrollView {
          VStack(alignment: .leading, spacing: 16) {
            mast
            EarlierCard()
            if trips.isEmpty {
              // The card already says what to do first, so the picture alone follows it.
              if !offersEarlier {
                empty.padding(.top, picture)
              } else if !namingTrip, router.open == nil {
                SceneSlot(.arch).frame(height: picture)
              }
            }
            if let first = ahead.first {
              Poster(trip: first, height: min(600, max(420, area.size.height - 190)))
            }
            if ahead.count > 1 {
              heading(t("home.upcoming")).padding(.top, 16)
              ForEach(ahead.dropFirst()) { Poster(trip: $0) }
            }
            if !past.isEmpty { finished(past, open: showsPast || ahead.isEmpty) }
            SyncNote()
            let photos = trips.compactMap(\.photo)
            if !photos.isEmpty { PhotoCredits(photos, t).padding(.horizontal, 6) }
          }
          .padding(.horizontal, 16)
          .padding(.top, 8).padding(.bottom, 88)
          .animation(TupaTokens.Motion.morph, value: showsPast)
          .animation(TupaTokens.Motion.morph, value: trips.count)
          .animation(TupaTokens.Motion.morph, value: offersEarlier)
        }
        .scrollIndicators(.hidden)
        .scrollBounceBehavior(.basedOnSize)
        .onScrollGeometryChange(for: CGFloat.self) { $0.contentOffset.y } action: {
          Sway.shared.scroll($1 - $0)
        }
        // Only the picture stays behind the sheet.
        .opacity(namingTrip ? 0 : 1)
        .animation(.easeOut(duration: 0.2), value: namingTrip)
      }
    }
  }

  private var mast: some View {
    HStack(alignment: .top) {
      VStack(alignment: .leading, spacing: 0) {
        TimelineView(.everyMinute) { clock in
          Text(formats.longDay(clock.date.day(in: .current)))
            .font(tupaFont(15, .semibold, relativeTo: .subheadline)).foregroundStyle(.muted)
        }
        Text(t("home.title")).font(tupaFont(38, .bold, relativeTo: .largeTitle)).tracking(-0.8)
          .accessibilityAddTraits(.isHeader)
      }
      Spacer()
      AccountAvatarButton(t("settings.title")) { router.showsSettings = true }
    }
    .padding(.horizontal, 6)
  }

  private func heading(_ text: String) -> some View {
    Text(text).font(tupaFont(20, .semibold, relativeTo: .title3))
      .accessibilityAddTraits(.isHeader).padding(.horizontal, 6)
  }

  private var empty: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(t("home.empty")).font(tupaFont(42, .bold, relativeTo: .largeTitle)).tracking(-0.8)
        .accessibilityAddTraits(.isHeader)
      Text(t("home.emptyBody")).foregroundStyle(.muted)
      Button(t("home.new")) { router.form = .trip(nil) }.buttonStyle(PrimaryButton())
        .padding(.top, 18)
    }
    .padding(.horizontal, 6)
    .quietForScene()
  }

  /// Finished trips step back to one line each.
  private func finished(_ past: [Trip], open: Bool) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Button { showsPast.toggle() } label: {
        HStack {
          heading(t("home.past"))
          Spacer()
          TupaIconView(.down).frame(width: 20, height: 20)
            .rotationEffect(.degrees(open ? 180 : 0)).padding(.trailing, 6)
        }
        .frame(minHeight: 48)
      }
      .buttonStyle(RowButton())
      if open { ForEach(past) { PastRow(trip: $0) } }
    }
    .padding(.top, 8)
  }
}

/// Remembers where a card is without drawing anything again.
@MainActor private final class Spot { var frame = CGRect.zero }

private struct PastRow: View {
  let trip: Trip
  @Environment(Router.self) private var router
  @Environment(PhotoHost.self) private var photos
  @State private var spot = Spot()

  var body: some View {
    Button {
      photos.grow(trip.photo, from: spot.frame, radius: 18)
      router.enter(trip.id)
    } label: {
      HStack(spacing: 14) {
        Group {
          if let photo = trip.photo, photos.canShow(photo) {
            PhotoThumb(photo, side: 60)
          } else {
            SceneCover(trip.scene.rawValue, .wide).frame(width: 60, height: 60)
              .clipShape(.rect(cornerRadius: 18, style: .continuous))
          }
        }
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { spot.frame = $0 }
        VStack(alignment: .leading, spacing: 1) {
          Text(trip.title).font(tupaFont(17, .semibold))
          Text(formats.facts(trip).joined(separator: "   "))
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        .multilineTextAlignment(.leading)
        Spacer(minLength: 0)
        TupaIconView(.right).frame(width: 20, height: 20).foregroundStyle(.muted)
      }
      .padding(.vertical, 7).padding(.horizontal, 6)
    }
    .buttonStyle(RowButton())
  }
}

private struct Poster: View {
  let trip: Trip
  /// Only the first poster has one.
  var height: CGFloat?
  @Environment(Router.self) private var router
  @Environment(PhotoHost.self) private var photos
  @Environment(RecordStore.self) private var store
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var spot = Spot()
  @State private var pressed = false

  var body: some View {
    let feature = height != nil
    let shape = RoundedRectangle(cornerRadius: TupaTokens.Radius.card, style: .continuous)
    ZStack {
      Button { open() } label: {
        PhotoPicture(trip.photo) { SceneCover(trip.scene.rawValue, feature ? .tall : .wide) }
          .overlay { shade }
          .contentShape(.rect)
      }
      .buttonStyle(Pressing(pressed: $pressed))
      .accessibilityLabel(
        [trip.title, formats.phase(trip.phase), formats.caption(trip)].joined(separator: ", "))
      VStack(alignment: .leading, spacing: 2) {
        HStack(alignment: .top) {
          chip
          Spacer(minLength: 10)
          if trip.people.count > 1 {
            Faces(trip.people.map(\.name), label: t("trip.people", ["count": trip.people.count]))
          }
        }
        Spacer(minLength: 24)
        Group {
          Text(formats.caption(trip)).font(tupaFont(14, .semibold, relativeTo: .footnote))
          Text(trip.title)
            .font(tupaFont(feature ? 40 : 30, .bold, relativeTo: .largeTitle)).tracking(-0.8)
            .lineHeight(.multiple(factor: 1.05))
        }
        .padding(.horizontal, 6)
        .accessibilityHidden(true)
        if feature { next }
      }
      .padding(16)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
    .frame(minHeight: height ?? 230)
    .foregroundStyle(.ink)
    .environment(\.colorScheme, .dark)
    .clipShape(shape)
    .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { spot.frame = $0 }
    .shadow(color: .shade.opacity(0.22), radius: 12, y: 8)
    .scaleEffect(pressed && !reduceMotion ? 0.985 : 1)
    .animation(TupaTokens.Motion.lift, value: pressed)
  }

  private func open(day: Day? = nil) {
    photos.grow(trip.photo, from: spot.frame, radius: TupaTokens.Radius.card)
    router.enter(trip.id, day: day)
  }

  private var shade: some View {
    ZStack {
      LinearGradient(
        stops: [
          .init(color: .shade.opacity(0), location: 0.32),
          .init(color: .shade.opacity(0.62), location: 0.66),
          .init(color: .shade.opacity(0.86), location: 1),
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
    HStack(spacing: 10) {
      Text(trip.phase == .upcoming(days: 0) ? t("common.today") : formats.phase(trip.phase))
        .fontWeight(.bold)
      if height != nil {
        TimelineView(.everyMinute) { clock in
          let elsewhere =
            trip.timeZone.secondsFromGMT(for: clock.date)
            != TimeZone.current.secondsFromGMT(for: clock.date)
          if elsewhere {
            Text(formats.clock(clock.date.clock(in: trip.timeZone))).monospacedDigit()
          }
        }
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
    }
    .font(tupaFont(14, relativeTo: .footnote))
    .padding(.horizontal, 14).frame(minHeight: 34)
    .background(.shade.opacity(0.5), in: .capsule)
  }

  /// What comes next answers most questions without opening the trip.
  @ViewBuilder private var next: some View {
    if let stop = TripPlan(trip.id, in: store.records)?.next {
      Button { open(day: stop.day) } label: {
        HStack(spacing: 12) {
          TupaIconView(stop.kind.icon).frame(width: 26, height: 26).padding(.leading, 2)
          VStack(alignment: .leading, spacing: 0) {
            TimelineView(.everyMinute) { clock in
              small(t(stop.start <= clock.date ? "trip.nowOn" : waits))
            }
            Text(stop.title).font(tupaFont(16, .semibold, relativeTo: .callout))
              .multilineTextAlignment(.leading)
          }
          Spacer(minLength: 0)
          VStack(alignment: .trailing, spacing: 0) {
            small(formats.relativeDay(stop.day, in: trip.timeZone) ?? formats.day(stop.day))
            Text(formats.clock(stop.start.clock(in: stop.timeZone)))
              .font(tupaFont(16, .semibold, relativeTo: .callout)).monospacedDigit()
          }
          .fixedSize()
          TupaIconView(.right).frame(width: 20, height: 20)
        }
        .padding(.vertical, 11).padding(.horizontal, 12)
        .background(.shade.opacity(0.46), in: .rect(cornerRadius: 22, style: .continuous))
      }
      .buttonStyle(RowButton())
      .padding(.top, 14)
    }
  }
  private var waits: String {
    if case .upcoming = trip.phase { "trip.firstPlan" } else { "trip.upNext" }
  }
  private func small(_ text: String) -> some View {
    Text(text).font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted)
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
