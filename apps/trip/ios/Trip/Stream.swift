import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI
import TupaWorld

/// Which day is being read. The places of the cards change with every frame, so only what follows
/// from them is observed.
@MainActor @Observable final class Reading {
  private(set) var day: Day?
  /// How far down the plan is. It opens there again after another page.
  @ObservationIgnored var left: CGFloat = 0
  /// The days have reached the screen.
  private(set) var shown = false
  /// Finished days that someone opened again.
  var unfolded: Set<Day> = []
  /// A chosen day stays marked until the person scrolls.
  @ObservationIgnored var chosen: Day?
  @ObservationIgnored private var tops: [Day: CGFloat] = [:]
  @ObservationIgnored private var page: (days: [Day], height: CGFloat, rest: CGFloat)?

  func choose(_ day: Day) {
    (chosen, self.day) = (day, day)
    unfolded.insert(day)
  }
  func read(_ days: [Day], height: CGFloat, rest: CGFloat) {
    page = (days, height, rest)
    follow()
  }
  /// A card may tell its place after the page has told how far it scrolled, so both are read.
  fileprivate func place(_ day: Day, at top: CGFloat) {
    tops[day] = top
    follow()
  }
  private func follow() {
    guard let (days, height, rest) = page, let first = days.first.flatMap({ tops[$0] }) else { return }
    // Towards the end of the page the line moves down, so that the last days get their turn.
    let line = max(height * 0.36, height - 120 - max(0, rest))
    let at = chosen ?? days.last { (tops[$0] ?? .infinity) <= line }
    if at != day { day = at }
    let near = first < height - 130
    if near != shown { shown = near }
  }
}

/// Every day of the trip, one after another.
struct Stream: View {
  let plan: TripPlan
  let reading: Reading
  /// The days come in after the cards above them.
  let shown: Bool
  @Environment(Router.self) private var router

  var body: some View {
    if plan.days.isEmpty {
      EmptyNote(t("trip.undated"), detail: t("trip.undatedBody"), action: t("trip.setDates")) {
        router.form = .trip(plan)
      }
      .padding(.horizontal, 20).pageCard().revealed(shown, 3)
    } else {
      VStack(spacing: 16) {
        ForEach(Array(plan.days.enumerated()), id: \.element.id) { index, item in
          DayCard(plan: plan, item: item, reading: reading)
            .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: {
              reading.place(item.day, at: $0)
            }
            .id(item.day)
            .revealed(shown, min(6, index + 3))
        }
      }
    }
  }
}

private struct DayCard: View {
  let plan: TripPlan
  let item: TripPlan.Date
  let reading: Reading
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let day = item.day
    // During a trip, the days that are over fold up. They open with one tap.
    let over = if case .now = plan.phase { day < Date.now.day(in: plan.timeZone) } else { false }
    let open = !over || reading.unfolded.contains(day)
    WithWeather(trip: plan.trip, here: plan.whereabouts()) { weather in
      let forecast = weather?.days.first { $0.day == day }
      VStack(alignment: .leading, spacing: 16) {
        if over {
          Button {
            // Opening takes a little longer, because there is something to see.
            withAnimation(reduceMotion ? nil : .smooth(duration: open ? 0.36 : 0.58)) {
              if open { reading.unfolded.remove(day) } else { reading.unfolded.insert(day) }
            }
          } label: {
            HStack(spacing: 14) {
              head(forecast)
              TupaIconView(.down).frame(width: 20, height: 20)
                .rotationEffect(.degrees(open ? 0 : -90))
            }
          }
          .buttonStyle(RowButton())
          .accessibilityHint(t("trip.fold"))
        } else {
          HStack(spacing: 14) {
            head(forecast)
            if item.stops.isEmpty { add(short: forecast != nil) }
          }
        }
        if open {
          VStack(alignment: .leading, spacing: 16) { plans }
            .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))
        }
      }
      .padding(.vertical, 18).padding(.horizontal, 20)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(alignment: .top) {
        if let forecast { DaySky(forecast.condition, seed: day) }
      }
      // What folds away goes up behind the edge of the card.
      .clipShape(.rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
      .pageCard()
    }
    .accessibilityElement(children: .contain)
  }

  private func head(_ forecast: WorldWeather.Day?) -> some View {
    let day = item.day
    let start = plan.details.startDay
    let last = plan.details.endDay ?? start ?? ""
    let position = start.flatMap { day >= $0 && day <= last ? $0.days(until: day) + 1 : nil }
    return HStack(spacing: 14) {
      Text(String(Int(day.suffix(2)) ?? 0))
        .font(tupaFont(38, .bold, relativeTo: .largeTitle)).tracking(-1.2).monospacedDigit()
        .frame(minWidth: 44, alignment: .leading)
      VStack(alignment: .leading, spacing: 1) {
        Text(formats.relativeDay(day, in: plan.timeZone) ?? formats.weekdayLong(day))
          .font(tupaFont(18, .semibold))
        let place = position.map { t("trip.day", ["day": $0]) } ?? t("trip.outside")
        // Beside the weather and the plus there is not always room for the month.
        ViewThatFits(in: .horizontal) {
          Text(formats.month(day) + " · " + place)
          Text(place)
        }
        .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
      }
      .multilineTextAlignment(.leading)
      Spacer(minLength: 0)
      if let forecast {
        let (emoji, move) = skyOf(forecast.condition, daylight: true)
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          Living(emoji, move, size: 17)
          Degrees(forecast.high, size: 17)
          Text(degreesText(forecast.low, fahrenheit: preferences.usesFahrenheit))
            .font(tupaFont(14, relativeTo: .footnote))
            .foregroundStyle(.muted).monospacedDigit()
        }
        .fixedSize()
      }
    }
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }

  private func add(short: Bool) -> some View {
    Button { router.form = .stop(plan, day: item.day) } label: {
      HStack(spacing: 6) {
        TupaIconView(.plus).frame(width: 20, height: 20)
        if !short { Text(t("trip.addPlan")) }
      }
      .font(tupaFont(15, .semibold, relativeTo: .subheadline))
      .frame(minWidth: 44, minHeight: 44, alignment: .trailing).contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(t("trip.addPlan"))
  }

  @ViewBuilder private var plans: some View {
    if !item.stops.isEmpty {
      TimelineView(.everyMinute) { clock in
        DayTimeline(
          stops: item.stops, day: item.day, zone: plan.timeZone, now: clock.date,
          plan: plan
        ) { router.form = .view(plan, $0) }
      }
    }
    ForEach(plan.nights(on: item.day)) { stay in
      Button { router.form = .view(plan, stay) } label: {
        HStack(spacing: 14) {
          TupaIconView(.bed).frame(width: 22, height: 22).frame(width: StopMark.side)
          Text(t("trip.staying", ["title": stay.place ?? stay.title]))
            .multilineTextAlignment(.leading)
        }
        .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
        .frame(minHeight: 44)
      }
      .buttonStyle(RowButton())
      .padding(.bottom, -8)
    }
  }
}

/// A free hour takes up visible room, so the rhythm of a day can be read without reading the times.
/// A hairline runs from mark to mark.
private struct DayTimeline: View {
  let stops: [Stop]
  let day: Day
  let zone: TimeZone
  let now: Date
  let plan: TripPlan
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
        if previous != nil || nowBefore == index {
          gap(
            free, isNow: nowBefore == index,
            lined: !stop.isJourney && previous?.isJourney == false)
        }
        let over = isToday && (stop.end ?? stop.start) < now
        Group {
          if stop.isJourney {
            JourneyCard(stop: stop) { open(stop) }.modifier(StopActions(plan: plan, stop: stop))
          } else {
            let next = index + 1 < timed.count ? timed[index + 1] : nil
            StopRow(stop: stop, lined: next?.isJourney == false, plan: plan) { open(stop) }
          }
        }
        .opacity(over ? 0.82 : 1)
      }
      ForEach(stops.filter(\.anytime)) { stop in
        StopRow(stop: stop, lined: false, plan: plan) { open(stop) }.padding(.top, 14)
      }
    }
  }

  private func minutes(_ from: Date, _ to: Date) -> Int { Int(to.timeIntervalSince(from) / 60) }

  private func gap(_ free: Int, isNow: Bool, lined: Bool) -> some View {
    // The scale flattens out: a free afternoon should feel open without needing a long scroll.
    let room = (8 + 7 * log2(1 + Double(max(0, free)) / 30)).rounded()
    return HStack(spacing: 14) {
      ZStack {
        if lined { Rectangle().fill(.line).frame(width: 1).padding(.bottom, 4) }
        if isNow {
          // The present is a small light on the line.
          Circle().fill(.lit).frame(width: 8, height: 8)
            .background { Circle().fill(.lit.opacity(0.26)).padding(-4) }
        }
      }
      .frame(width: StopMark.side)
      if isNow {
        Text(formats.clock(now.clock(in: zone))).fontWeight(.semibold).monospacedDigit()
      } else if free >= 90 {
        Text(t("trip.gap", ["duration": formats.duration(minutes: free)])).foregroundStyle(.muted)
      }
    }
    .font(tupaFont(13, relativeTo: .caption))
    .frame(height: max(room, isNow ? 34 : free >= 90 ? 32 : 0))
  }
}

extension Stop {
  var isJourney: Bool { kind == .flight || kind == .train }
}

/// One plan. A tap opens it, and the button beside it leads there.
private struct StopRow: View {
  let stop: Stop
  /// Another plan follows on the same line.
  let lined: Bool
  let plan: TripPlan
  let open: () -> Void

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      Button(action: open) {
        HStack(alignment: .top, spacing: 14) {
          VStack(spacing: 6) {
            StopMark(stop: stop)
            if lined { Rectangle().fill(.line).frame(width: 1).frame(maxHeight: .infinity) }
          }
          VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 10) {
              Text(time).monospacedDigit()
              StatusMark(status: stop.details.status)
            }
            .font(tupaFont(13, .semibold, relativeTo: .caption)).foregroundStyle(.muted)
            Text(stop.title).font(tupaFont(17, .semibold))
            if let place = stop.place, place != stop.title {
              Text(place).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
            }
            if let notes = stop.notes {
              Text(notes).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
                .padding(.top, 4)
            }
          }
          .multilineTextAlignment(.leading)
          .padding(.bottom, 8)
        }
        .fixedSize(horizontal: false, vertical: true)
      }
      .buttonStyle(RowButton())
      if stop.place != nil || stop.details.latitude != nil {
        Button { openURL(MapLinks(stop, plan: plan).google) } label: {
          IconLabel(t("stop.directions", ["title": stop.title]), .directions, size: 22)
            .foregroundStyle(.muted).frame(width: 44, height: 44).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .padding(.top, 2).padding(.trailing, -10)
      }
    }
  }

  private var time: String {
    if stop.anytime { return t("trip.anytime") }
    let start = formats.clock(stop.start.clock(in: stop.timeZone))
    guard let end = stop.end, stop.endDay == stop.day else { return start }
    return start + " – " + formats.clock(end.clock(in: stop.endTimeZone))
  }
}

/// What a long press on a plan offers.
private struct StopActions: ViewModifier {
  let plan: TripPlan
  let stop: Stop
  @Environment(Router.self) private var router
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(\.colorScheme) private var scheme

  func body(content: Content) -> some View {
    content.contextMenu {
      Button { router.form = .stop(plan, day: stop.day, stop: stop) } label: {
        MenuLabel(t("common.edit"), .edit, scheme)
      }
      StopMoves(plan: plan, stop: stop) { $0.apply(to: stop, in: plan, store, toasts) }
    }
  }
}

/// Another day, no day at all, or away with it.
enum StopChange {
  case day(Day), idea, gone

  @MainActor func apply(
    to stop: Stop, in plan: TripPlan, _ store: RecordStore, _ toasts: Toasts
  ) {
    do {
      try withAnimation(.smooth(duration: 0.38)) {
        switch self {
        case .day(let day):
          let undo = try store.move(stop, to: day, in: plan.trip)
          toasts.show(
            t("stop.moved", ["day": formats.day(day)]), undoLabel: t("common.undo")) { try? undo() }
        case .idea:
          try store.saveStop(
            StopInput(title: stop.title, kind: stop.kind, place: stop.place, notes: stop.notes),
            in: plan.trip, stop: stop)
          toasts.show(t("stop.isIdea"))
        case .gone:
          let undo = try store.remove(stop.id, from: plan.trip)
          toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
        }
      }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}
struct StopMoves: View {
  let plan: TripPlan
  let stop: Stop
  let choose: (StopChange) -> Void
  @Environment(\.colorScheme) private var scheme
  var body: some View {
    if plan.days.count > 1 {
      Menu {
        ForEach(plan.days.filter { $0.day != stop.day }) { item in
          Button(formats.longDay(item.day)) { choose(.day(item.day)) }
        }
      } label: {
        MenuLabel(t("stop.move"), .calendar, scheme)
      }
    }
    Button { choose(.idea) } label: { MenuLabel(t("stop.toIdeas"), .idea, scheme) }
    Button(role: .destructive) { choose(.gone) } label: {
      MenuLabel(t("common.delete"), .trash, scheme)
    }
  }
}
/// Only what differs from a plain plan is worth a word.
struct StatusMark: View {
  let status: StopStatus?
  var body: some View {
    if let status, status != .planned {
      HStack(spacing: 3) {
        if status == .booked { TupaIconView(.check).frame(width: 14, height: 14) }
        Text(t("status.\(status.rawValue)"))
      }
      .accessibilityElement(children: .combine)
    }
  }
}

/// The days of the trip, floating over the timeline. The marker follows the scroll, and a day takes
/// the page there.
struct DayRail: View {
  let plan: TripPlan
  let day: Day?
  let choose: (Day) -> Void
  @Namespace private var space
  @Environment(\.standsOnPhoto) private var onPhoto
  @State private var width: CGFloat = 0

  var body: some View {
    let today = Date.now.day(in: plan.timeZone)
    ScrollViewReader { reader in
      ScrollView(.horizontal) {
        HStack(spacing: 0) {
          ForEach(plan.days) { item in
            let on = item.day == day
            Button { choose(item.day) } label: {
              VStack(spacing: 0) {
                Text(formats.weekday(item.day))
                  .font(tupaFont(12, relativeTo: .caption2)).foregroundStyle(on ? .onInk : .muted)
                Text(String(Int(item.day.suffix(2)) ?? 0))
                  .font(tupaFont(18, item.stops.isEmpty ? .medium : .bold)).monospacedDigit()
              }
              .foregroundStyle(on ? .onInk : .ink)
              .frame(minWidth: 44, minHeight: 50)
              .frame(maxWidth: .infinity)
              .overlay(alignment: .bottom) {
                if item.day == today {
                  Circle().fill(on ? .onInk : .ink).frame(width: 4, height: 4).padding(.bottom, 1)
                }
              }
              .background {
                if on { Capsule().fill(.ink).matchedGeometryEffect(id: "day", in: space) }
              }
              .contentShape(.capsule)
            }
            .buttonStyle(.plain)
            .id(item.day)
            .accessibilityLabel(formats.longDay(item.day))
            .accessibilityAddTraits(on ? .isSelected : [])
          }
        }
        .padding(5)
        .frame(minWidth: max(0, width))
        .animation(TupaTokens.Motion.morph, value: day)
      }
      .scrollIndicators(.hidden)
      .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
      .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
      .clipShape(.capsule)
      .glassEffect(onPhoto ? .overPhoto : .regular, in: .capsule)
      .onChange(of: day, initial: true) {
        withAnimation(TupaTokens.Motion.morph) { reader.scrollTo(day, anchor: .center) }
      }
    }
    .frame(height: 60)
    .dynamicTypeSize(...DynamicTypeSize.xLarge)
    .sensoryFeedback(.selection, trigger: day)
    .accessibilityElement(children: .contain).accessibilityLabel(t("trip.days"))
  }
}
