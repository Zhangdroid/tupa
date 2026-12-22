import SwiftUI
import TripCore
import TupaScenes
import TupaTokens
import TupaUI

struct TripScreen: View {
  let plan: TripPlan
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var scrolled = false

  var body: some View {
    GeometryReader { area in
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          SceneSlot(SceneName(plan.scene)).frame(height: min(area.size.height * 0.32, 280))
          VStack(alignment: .leading, spacing: 24) {
            VStack(alignment: .leading, spacing: 6) {
              Text(formats.phase(plan.phase))
                .font(tupaFont(15, .semibold, relativeTo: .subheadline)).foregroundStyle(.muted)
              Text(plan.title).font(tupaFont(34, .bold, relativeTo: .largeTitle)).tracking(-0.6)
                .accessibilityAddTraits(.isHeader)
              Facts(trip: plan.trip)
            }
            Group {
              switch router.tripPage {
              case .plan: PlanView(plan: plan)
              case .ideas: IdeasView(plan: plan)
              case .money: MoneyView(plan: plan)
              case .list: ListView(plan: plan)
              }
            }
            .transition(.page(.beside, reduceMotion: reduceMotion))
          }
          .padding(.horizontal, 24)
          .padding(.bottom, 24)
          .quietForScene()
          .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: router.tripPage)
        }
      }
      .scrollIndicators(.hidden)
      .scrollDismissesKeyboard(.interactively)
      .onScrollGeometryChange(for: Bool.self) {
        $0.contentOffset.y + $0.contentInsets.top > min(area.size.height * 0.32, 280) - 40
      } action: { _, now in scrolled = now }
    }
    // Text that reaches the buttons fades out below them.
    .overlay(alignment: .top) {
      VStack(spacing: 0) {
        Color.clear.frame(height: 48).background(.page, ignoresSafeAreaEdges: .top)
        LinearGradient(
          colors: [.page, .page.opacity(0)], startPoint: .top, endPoint: .bottom
        )
        .frame(height: 32)
      }
      .opacity(scrolled ? 1 : 0)
      .animation(.easeOut(duration: 0.2), value: scrolled)
      .allowsHitTesting(false)
    }
    .overlay(alignment: .top) {
      HStack {
        Button { router.open = nil } label: { IconLabel.back(t("trip.back")) }
          .buttonBorderShape(.circle)
        Spacer()
        Button(t("common.edit")) { router.form = .trip(plan) }
          .font(tupaFont(16, .semibold, relativeTo: .callout)).buttonBorderShape(.capsule)
      }
      .buttonStyle(.glass)
      .controlSize(.large)
      .padding(.horizontal, 16)
    }
    .overlay(alignment: .leading) { BackSwipe { router.open = nil } }
  }
}

/// The edge swipe that people expect on a screen they opened.
private struct BackSwipe: View {
  let back: () -> Void
  var body: some View {
    Color.clear.frame(width: 18).frame(maxHeight: .infinity).contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 10).onEnded { value in
          if value.predictedEndTranslation.width > 120 { back() }
        }
      )
      .accessibilityHidden(true)
  }
}

private struct PlanView: View {
  let plan: TripPlan
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    if let day = plan.days.first(where: { $0.day == router.day })?.day ?? plan.openingDay() {
      VStack(alignment: .leading, spacing: 24) {
        if plan.days.count > 1 {
          DayStrip(plan: plan, day: day) { router.day = $0 }
        }
        content(day).id(day).transition(.page(.beside, reduceMotion: reduceMotion))
      }
      .animation(TupaTokens.Motion.morph, value: day)
    } else {
      EmptyNote(
        t("trip.undated"), detail: t("trip.undatedBody"), action: t("trip.setDates")
      ) { router.form = .trip(plan) }
    }
  }

  @ViewBuilder private func content(_ day: Day) -> some View {
    let stops = plan.days.first { $0.day == day }?.stops ?? []
    VStack(alignment: .leading, spacing: 18) {
      VStack(alignment: .leading, spacing: 2) {
        Text(formats.longDay(day)).font(tupaFont(20, .semibold, relativeTo: .title3))
          .accessibilityAddTraits(.isHeader)
        ForEach([caption(day)] + stays(day), id: \.self) { line in
          Text(line).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
        }
      }
      if stops.isEmpty {
        EmptyNote(
          t("trip.emptyDay"), detail: t("trip.emptyDayBody"),
          action: plan.ideas.isEmpty ? nil : t("trip.ideas")
        ) { router.tripPage = .ideas }
      } else {
        TimelineView(.everyMinute) { clock in
          DayTimeline(stops: stops, day: day, zone: plan.timeZone, now: clock.date) {
            router.form = .stop(plan, day: day, stop: $0)
          }
        }
      }
    }
  }

  private func caption(_ day: Day) -> String {
    let start = plan.details.startDay
    let last = plan.details.endDay ?? start
    guard let start, let last, day >= start, day <= last else { return t("trip.outside") }
    return t("trip.day", ["day": start.days(until: day) + 1])
  }
  private func stays(_ day: Day) -> [String] {
    plan.days.flatMap(\.stops)
      .filter { $0.kind == .stay && $0.day < day && ($0.endDay ?? "") >= day }
      .map {
        t($0.endDay == day ? "trip.leaving" : "trip.staying", ["title": $0.place ?? $0.title])
      }
  }
}

/// Every day of the trip in one row. It scrolls sideways when the trip is long.
private struct DayStrip: View {
  let plan: TripPlan
  let day: Day
  let choose: (Day) -> Void
  @Namespace private var space

  var body: some View {
    let today = Date.now.day(in: plan.timeZone)
    ScrollViewReader { reader in
      ScrollView(.horizontal) {
        HStack(spacing: 0) {
          ForEach(plan.days) { item in
            let on = item.day == day
            Button {
              choose(item.day)
            } label: {
              VStack(spacing: 1) {
                Text(formats.weekday(item.day))
                  .font(tupaFont(13, .medium, relativeTo: .caption)).foregroundStyle(.muted)
                Text(String(Int(item.day.suffix(2)) ?? 0))
                  .font(tupaFont(20, .bold, relativeTo: .title3)).monospacedDigit()
                Circle().fill(.ink).frame(width: 4, height: 4).opacity(item.day == today ? 1 : 0)
              }
              .frame(minWidth: 44, minHeight: 62)
              .frame(maxWidth: .infinity)
              .background {
                if on {
                  Capsule().fill(.ink.opacity(0.1)).matchedGeometryEffect(id: "day", in: space)
                }
              }
              .contentShape(.capsule)
            }
            .buttonStyle(.plain)
            .id(item.day)
            .accessibilityLabel(formats.longDay(item.day))
            .accessibilityAddTraits(on ? .isSelected : [])
          }
        }
        .padding(6)
        .containerRelativeFrame(.horizontal) { width, _ in
          max(width, CGFloat(plan.days.count) * 46 + 12)
        }
      }
      .scrollIndicators(.hidden)
      .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
      .clipShape(.capsule)
      .glassEffect(.regular, in: .capsule)
      .onChange(of: day, initial: true) {
        withAnimation(TupaTokens.Motion.morph) { reader.scrollTo(day, anchor: .center) }
      }
    }
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    .sensoryFeedback(.selection, trigger: day)
  }
}

/// A free hour takes up visible room, so the rhythm of a day can be read without reading the times.
private struct DayTimeline: View {
  let stops: [Stop]
  let day: Day
  let zone: TimeZone
  let now: Date
  let open: (Stop) -> Void

  var body: some View {
    let isToday = now.day(in: zone) == day
    let timed = stops.filter { !$0.anytime }
    // The current time is drawn above the first plan that has not begun.
    let nowBefore = isToday ? timed.firstIndex { $0.start > now } : nil
    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(timed.enumerated()), id: \.element.id) { index, stop in
        let previous = index > 0 ? timed[index - 1] : nil
        let free = previous.map { minutes($0.end ?? $0.start, stop.start) } ?? 0
        if previous != nil || nowBefore == index { gap(free, isNow: nowBefore == index) }
        row(stop).opacity(isToday && (stop.end ?? stop.start) < now ? 0.82 : 1)
      }
      ForEach(stops.filter(\.anytime)) { stop in
        row(stop).padding(.top, 18)
      }
    }
  }

  private func minutes(_ from: Date, _ to: Date) -> Int {
    Int(to.timeIntervalSince(from) / 60)
  }

  private func gap(_ free: Int, isNow: Bool) -> some View {
    // The scale flattens out: a free afternoon should feel open without needing a long scroll.
    let height = 10 + 11 * log2(1 + Double(max(0, free)) / 15)
    return HStack(spacing: 12) {
      if isNow {
        Text(now.clock(in: zone)).font(tupaFont(14, .bold, relativeTo: .footnote)).monospacedDigit()
          .frame(width: 54, alignment: .leading)
        Rectangle().fill(.ink).frame(height: 2)
      } else {
        Rectangle().fill(.line).frame(width: 1.5).padding(.leading, 85)
        if free >= 90 {
          Text(t("trip.gap", ["duration": formats.duration(minutes: free)]))
            .font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted).padding(.leading, 20)
        }
      }
    }
    .frame(height: height + (isNow ? 14 : 0))
  }

  private func row(_ stop: Stop) -> some View {
    Button {
      open(stop)
    } label: {
      HStack(alignment: .top, spacing: 12) {
        Text(stop.anytime ? t("trip.anytime") : stop.start.clock(in: stop.timeZone))
          .font(tupaFont(stop.anytime ? 14 : 17, .semibold)).monospacedDigit()
          .foregroundStyle(stop.anytime ? .muted : .ink)
          .lineLimit(1).minimumScaleFactor(0.7)
          .frame(width: 54, height: 40, alignment: .leading)
        KindMark(kind: stop.kind)
        VStack(alignment: .leading, spacing: 2) {
          Text(stop.title).font(tupaFont(17, .semibold))
          let detail = [stop.place, until(stop)].compactMap(\.self).joined(separator: "   ")
          if !detail.isEmpty {
            Text(detail).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
          if let notes = stop.notes {
            Text(notes).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
              .lineLimit(3)
          }
        }
        .multilineTextAlignment(.leading)
        .padding(.top, 8)
      }
    }
    .buttonStyle(RowButton())
  }

  private func until(_ stop: Stop) -> String? {
    guard let end = stop.end else { return nil }
    return t(
      stop.endDay == stop.day ? "trip.until" : "trip.nextDay",
      ["time": end.clock(in: stop.endTimeZone)])
  }
}

private struct IdeasView: View {
  let plan: TripPlan
  @Environment(Router.self) private var router

  var body: some View {
    if plan.ideas.isEmpty {
      EmptyNote(t("ideas.empty"), detail: t("ideas.emptyBody"), action: t("ideas.add")) {
        router.form = .stop(plan)
      }
    } else {
      VStack(spacing: 0) {
        ForEach(plan.ideas) { idea in
          HStack(spacing: 12) {
            Button {
              router.form = .stop(plan, idea: idea)
            } label: {
              HStack(spacing: 14) {
                KindMark(kind: idea.kind)
                VStack(alignment: .leading, spacing: 2) {
                  Text(idea.name).font(tupaFont(17, .semibold))
                  if let notes = idea.notes {
                    Text(notes).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
                      .lineLimit(2)
                  }
                }
                .multilineTextAlignment(.leading)
              }
            }
            .buttonStyle(RowButton())
            if !plan.days.isEmpty {
              Button {
                router.form = .stop(plan, day: router.day ?? plan.openingDay(), idea: idea)
              } label: {
                IconLabel(t("ideas.schedule"), .calendar, size: 24)
                  .frame(width: 44, height: 44, alignment: .trailing).contentShape(.rect)
              }
            }
          }
          .padding(.vertical, 12)
          .overlay(alignment: .bottom) { Rectangle().fill(.line).frame(height: 1) }
        }
      }
    }
  }
}
