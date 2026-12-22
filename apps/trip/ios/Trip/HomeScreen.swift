import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaScenes
import TupaTokens
import TupaUI

struct HomeScreen: View {
  let trips: [Trip]
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(PhotoHost.self) private var photos
  @State private var showsPast = false

  private var index: Int { trips.firstIndex { $0.id == router.shown } ?? 0 }
  private var trip: Trip? { trips.isEmpty ? nil : trips[index] }

  private var namingTrip: Bool {
    if case .trip(nil) = router.form { true } else { false }
  }

  var body: some View {
    let onPhoto = photos.canShow(trip?.photo)
    GeometryReader { area in
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          if onPhoto {
            Color.clear.frame(height: area.size.height * 0.4)
          } else {
            SceneSlot(
              trips.isEmpty ? [.arch] : trips.map { SceneName($0.scene) },
              index: Binding(get: { index }, set: { router.shown = trips[$0].id })
            )
            .frame(height: min(area.size.height * 0.46, 420))
          }
          VStack(alignment: .leading, spacing: 26) {
            if let trip { content(trip, onPhoto: onPhoto) } else { empty }
          }
          .padding(.horizontal, onPhoto ? 16 : 24)
          .padding(.bottom, 24)
          .quietForScene()
          // Only the picture stays behind the small sheet of a new trip.
          .opacity(namingTrip ? 0 : 1)
          .animation(.easeOut(duration: 0.2), value: namingTrip)
        }
        .contentShape(.rect)
      }
      .scrollIndicators(.hidden)
      .scrollBounceBehavior(.basedOnSize)
      .onScrollGeometryChange(for: CGFloat.self) { $0.contentOffset.y } action: {
        Sway.shared.scroll($1 - $0)
      }
      .simultaneousGesture(swipe, isEnabled: onPhoto)
    }
    .photoPage(trip?.photo)
  }

  /// Sideways over a photo goes to the neighbour. The grain picture has its own gesture.
  private var swipe: some Gesture {
    DragGesture(minimumDistance: 24).onEnded { value in
      let move = value.translation
      guard abs(move.width) > 50, abs(move.width) > 1.5 * abs(move.height) else { return }
      let next = index + (move.width < 0 ? 1 : -1)
      if trips.indices.contains(next) { router.shown = trips[next].id }
    }
  }

  @ViewBuilder private var empty: some View {
    VStack(alignment: .leading, spacing: 8) {
      title(t("home.empty"))
      Text(t("home.emptyBody")).foregroundStyle(.muted)
    }
    Button(t("home.new")) { router.form = .trip(nil) }.buttonStyle(PrimaryButton())
    SyncNote()
  }

  private func title(_ text: String) -> some View {
    Text(text).font(tupaFont(42, .bold, relativeTo: .largeTitle)).tracking(-0.8)
      .lineHeight(.multiple(factor: 1.1))
      .multilineTextAlignment(.leading).accessibilityAddTraits(.isHeader)
  }

  @ViewBuilder private func content(_ trip: Trip, onPhoto: Bool) -> some View {
    let plan = TripPlan(trip.id, in: store.records)
    VStack(alignment: .leading, spacing: 10) {
      Button { router.enter(trip.id) } label: { title(trip.title) }.buttonStyle(RowButton())
      if let plan { Greeting(plan: plan, lines: 2) }
      if onPhoto, let photo = trip.photo { PhotoCredit(photo, t).padding(.top, 4) }
    }
    .padding(.horizontal, onPhoto ? 8 : 0)
    .onPhoto(onPhoto)
    .id(trip.id)
    .transition(.opacity)
    .animation(TupaTokens.Motion.morph, value: trip.id)
    VStack(alignment: .leading, spacing: 8) {
      if case .now = trip.phase, let next = plan?.next { NextStop(stop: next, trip: trip) }
      let past = trips.filter { $0.phase == .past }
      let ahead = trips.filter { $0.phase != .past }
      VStack(spacing: 0) {
        ForEach(ahead.isEmpty ? past : ahead) { row($0, current: trip) }
        if !ahead.isEmpty, !past.isEmpty {
          Button { showsPast.toggle() } label: {
            HStack {
              Text(t("home.past")).font(tupaFont(15, .semibold, relativeTo: .subheadline))
              Spacer()
              TupaIconView(.down).frame(width: 22).rotationEffect(.degrees(showsPast ? 180 : 0))
            }
            .foregroundStyle(.muted).frame(minHeight: 48)
          }
          .buttonStyle(RowButton())
          if showsPast { ForEach(past) { row($0, current: trip) } }
        }
      }
      .accessibilityElement(children: .contain)
      .accessibilityLabel(t("home.all"))
      SyncNote()
    }
    .photoCard(onPhoto)
    .animation(TupaTokens.Motion.morph, value: showsPast)
  }

  private func row(_ one: Trip, current: Trip) -> some View {
    Button {
      router.enter(one.id)
    } label: {
      HStack(spacing: 14) {
        if let photo = one.photo {
          PhotoThumb(photo, side: 46)
        } else {
          TupaIconView(.suitcase).frame(width: 24).frame(width: 46, height: 46)
            .background(.field, in: .rect(cornerRadius: 13, style: .continuous))
        }
        VStack(alignment: .leading, spacing: 1) {
          Text(one.title).font(tupaFont(17, one.id == current.id ? .bold : .semibold)).lineLimit(1)
          Text(formats.facts(one).joined(separator: "   "))
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted).lineLimit(1)
        }
        Spacer(minLength: 0)
        Text(formats.phase(one.phase))
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
      }
      .frame(minHeight: 62)
    }
    .buttonStyle(RowButton())
  }
}

/// During a trip, what comes next answers most questions without opening it.
private struct NextStop: View {
  let stop: Stop
  let trip: Trip
  @Environment(Router.self) private var router

  var body: some View {
    Button {
      router.enter(trip.id, day: stop.day)
    } label: {
      HStack(spacing: 14) {
        KindMark(kind: stop.kind)
        VStack(alignment: .leading, spacing: 1) {
          let day = formats.relativeDay(stop.day, in: trip.timeZone) ?? formats.day(stop.day)
          TimelineView(.everyMinute) { clock in
            Text(stop.start <= clock.date ? t("home.now") : t("home.next") + " · " + day)
              .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
          Text(stop.title).font(tupaFont(17, .semibold)).lineLimit(2)
          if let place = stop.place {
            Text(place).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
        }
        Spacer(minLength: 0)
        Text(formats.clock(stop.start.clock(in: stop.timeZone)))
          .font(tupaFont(18, .semibold)).monospacedDigit()
      }
      .padding(.bottom, 14)
      .overlay(alignment: .bottom) { Rectangle().fill(.line).frame(height: 1) }
    }
    .buttonStyle(RowButton())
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
