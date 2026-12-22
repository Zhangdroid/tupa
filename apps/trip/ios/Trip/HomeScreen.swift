import SwiftUI
import TripCore
import TupaRecords
import TupaScenes
import TupaTokens
import TupaUI

struct HomeScreen: View {
  let trips: [Trip]
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router

  private var index: Int { trips.firstIndex { $0.id == router.shown } ?? 0 }

  private var namingTrip: Bool {
    if case .trip(nil) = router.form { true } else { false }
  }

  var body: some View {
    GeometryReader { area in
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          SceneSlot(
            trips.isEmpty ? [.arch] : trips.map { SceneName($0.scene) },
            index: Binding(get: { index }, set: { router.shown = trips[$0].id })
          )
          .frame(height: min(area.size.height * 0.5, 440))
          VStack(alignment: .leading, spacing: 26) {
            if trips.isEmpty { empty } else { content(trips[index]) }
            SyncNote()
          }
          .padding(.horizontal, 24)
          .padding(.bottom, 24)
          .quietForScene()
          // Only the picture stays behind the small sheet of a new trip.
          .opacity(namingTrip ? 0 : 1)
          .animation(.easeOut(duration: 0.2), value: namingTrip)
        }
      }
      .scrollIndicators(.hidden)
      .scrollBounceBehavior(.basedOnSize)
    }
  }

  @ViewBuilder private var empty: some View {
    VStack(alignment: .leading, spacing: 8) {
      title(t("home.empty"))
      Text(t("home.emptyBody")).foregroundStyle(.muted)
    }
    Button(t("home.new")) { router.form = .trip(nil) }.buttonStyle(PrimaryButton())
  }

  private func title(_ text: String) -> some View {
    Text(text).font(tupaFont(42, .bold, relativeTo: .largeTitle)).tracking(-0.8)
      .lineHeight(.multiple(factor: 1.1))
      .multilineTextAlignment(.leading).accessibilityAddTraits(.isHeader)
  }

  @ViewBuilder private func content(_ trip: Trip) -> some View {
    VStack(alignment: .leading, spacing: 26) {
      Button {
        router.enter(trip.id)
      } label: {
        VStack(alignment: .leading, spacing: 8) {
          Text(formats.phase(trip.phase))
            .font(tupaFont(15, .semibold, relativeTo: .subheadline)).foregroundStyle(.muted)
          title(trip.title)
          Facts(trip: trip)
        }
      }
      .buttonStyle(RowButton())
      if case .now = trip.phase, let next = TripPlan(trip.id, in: store.records)?.next {
        NextStop(stop: next, trip: trip)
      }
    }
    .id(trip.id)
    .transition(.opacity)
    .animation(TupaTokens.Motion.morph, value: trip.id)
    if trips.count > 1 {
      VStack(spacing: 0) {
        ForEach(trips) { one in
          Button {
            router.enter(one.id)
          } label: {
            HStack {
              Text(one.title).font(tupaFont(18, .semibold))
                .foregroundStyle(one.id == trip.id ? .ink : .muted)
              Spacer()
              Text(formats.phase(one.phase))
                .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
            }
            .frame(minHeight: 52)
          }
          .buttonStyle(RowButton())
        }
      }
      .accessibilityElement(children: .contain)
      .accessibilityLabel(t("home.all"))
    }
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
        Text(stop.start.clock(in: stop.timeZone))
          .font(tupaFont(18, .semibold)).monospacedDigit()
      }
      .padding(.vertical, 16)
      .overlay(alignment: .top) { Rectangle().fill(.line).frame(height: 1) }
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
