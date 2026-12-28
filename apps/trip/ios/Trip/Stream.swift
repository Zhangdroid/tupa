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
  @ObservationIgnored private var page: (days: [Day], opening: Day?, height: CGFloat, rest: CGFloat)?

  /// The days that are over share one line until someone opens it.
  private(set) var behind = false
  /// Days on their way out still move, but no longer count.
  @ObservationIgnored private var folded: Set<Day> = []

  func choose(_ day: Day) {
    (chosen, self.day) = (day, day)
    folded = []
    unfolded.insert(day)
  }
  fileprivate func unfold() { (behind, folded) = (true, []) }
  fileprivate func fold(_ over: [Day]) {
    (behind, folded) = (false, Set(over))
    unfolded.subtract(over)
    for day in over { tops[day] = nil }
    follow()
  }
  /// `opening` is today during the trip.
  func read(_ days: [Day], opening: Day?, height: CGFloat, rest: CGFloat) {
    page = (days, opening, height, rest)
    follow()
  }
  /// A card may tell its place after the page has told how far it scrolled, so both are read.
  fileprivate func place(_ day: Day, at top: CGFloat) {
    guard !folded.contains(day) else { return }
    tops[day] = top
    follow()
  }
  fileprivate func forget(_ day: Day) {
    tops[day] = nil
    follow()
  }
  private func follow() {
    // Folded days have no place.
    guard let (days, opening, height, rest) = page, let first = days.lazy.compactMap({ self.tops[$0] }).first
    else { return }
    // Towards the end of the page the line moves down, so that the last days get their turn.
    let line = max(height * 0.36, height - 120 - max(0, rest))
    let near = first < height - 130
    // Nobody reads a finished day that shows only its line. Until another reaches the line, it is today.
    let isFolded = { (day: Day) in
      !self.behind && !self.unfolded.contains(day) && day < (opening ?? day)
    }
    let at =
      chosen ?? days.last { (tops[$0] ?? .infinity) <= line && !isFolded($0) }
      ?? (near ? opening : nil)
    if at != day { day = at }
    if near != shown { shown = near }
  }
}

/// Every day of the trip, one after another.
struct Stream: View {
  let plan: TripPlan
  let reading: Reading
  /// The days come in after the cards above them.
  let shown: Bool
  /// During the trip it stands below today.
  var map: TripMap?
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    if plan.days.isEmpty {
      EmptyNote(
        t(plan.readOnly ? "trip.noDates" : "trip.undated"),
        detail: plan.readOnly ? nil : t("trip.undatedBody"),
        action: plan.readOnly ? nil : t("trip.setDates")
      ) {
        router.form = .trip(plan)
      }
      .padding(.horizontal, 20).pageCard().revealed(shown, 3)
    } else {
      let over = self.over
      // More than one finished day would push today far down.
      let folds = over.count > 1
      let open = !folds || reading.behind || over.contains { reading.unfolded.contains($0) }
      let days = open ? plan.days : plan.days.filter { !over.contains($0.day) }
      VStack(spacing: 16) {
        if folds { behind(over, open: open).revealed(shown, 3) }
        ForEach(Array(days.enumerated()), id: \.element.id) { index, item in
          DayCard(plan: plan, item: item, reading: reading)
            .onGeometryChange(for: CGFloat.self) {
              $0.frame(in: .global).minY
            } action: {
              reading.place(item.day, at: $0)
            }
            .onDisappear { reading.forget(item.day) }
            .id(item.day)
            .revealed(shown, min(6, index + 3))
            // Less than the gap above, so no day crosses the bar that they fold into.
            .transition(
              reduceMotion
                ? .opacity
                : .asymmetric(
                  insertion: .opacity.combined(with: .offset(y: -14)),
                  // Gone before the days below come up through them.
                  removal: .opacity.animation(.easeOut(duration: 0.13))))
          if let map, item.day == Date.now.day(in: plan.timeZone) { map.revealed(shown, 4) }
        }
      }
    }
  }

  private var over: [Day] {
    guard case .now = plan.phase else { return [] }
    let today = Date.now.day(in: plan.timeZone)
    return plan.days.map(\.day).filter { $0 < today }
  }

  private func behind(_ over: [Day], open: Bool) -> some View {
    Button {
      withAnimation(reduceMotion ? nil : .smooth(duration: open ? 0.36 : 0.58)) {
        if open { reading.fold(over) } else { reading.unfold() }
      }
    } label: {
      HStack {
        Text(t("trip.behind", ["count": over.count])).font(tupaFont(18, .semibold))
        Spacer()
        TupaIconView(.down).frame(width: 20, height: 20).rotationEffect(.degrees(open ? 180 : 0))
      }
      .padding(.horizontal, 20).frame(minHeight: 60)
    }
    .buttonStyle(RowButton()).pageCard()
  }
}

private struct DayCard: View {
  let plan: TripPlan
  let item: TripPlan.Date
  let reading: Reading
  @Environment(Router.self) private var router
  private let board = Board()
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let day = item.day
    // During a trip, the days that are over fold up. They open with one tap.
    let over = if case .now = plan.phase { day < Date.now.day(in: plan.timeZone) } else { false }
    let open = !over || reading.unfolded.contains(day)
    WithDayWeather(plan: plan, day: day) { weather in
      VStack(alignment: .leading, spacing: 0) {
        if over {
          Button {
            // Opening takes a little longer, because there is something to see.
            withAnimation(reduceMotion ? nil : .smooth(duration: open ? 0.36 : 0.58)) {
              if open { reading.unfolded.remove(day) } else { reading.unfolded.insert(day) }
            }
          } label: {
            HStack(spacing: 14) {
              head(weather)
              TupaIconView(.down).frame(width: 20, height: 20)
                .rotationEffect(.degrees(open ? 0 : -90))
            }
          }
          .buttonStyle(RowButton())
          .accessibilityHint(t("trip.fold"))
        } else {
          head(weather)
        }
        // The edge of the opening moves over the plans. They never cross the name of the day.
        VStack(alignment: .leading, spacing: 0) {
          if open, holds {
            VStack(alignment: .leading, spacing: 8) { plans }.padding(.vertical, 16)
              .transition(.opacity)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20).clipped().padding(.horizontal, -20)
        // The last line of a day may reach below its own frame.
        .padding(.bottom, open && holds ? -16 : 0)
      }
      .padding(.vertical, 18).padding(.horizontal, 20)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(alignment: .top) {
        if let weather { DaySky(weather.condition, seed: day) }
      }
      // What folds away goes up behind the edge of the card.
      .clipShape(.rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
      .pageCard()
    }
    .accessibilityElement(children: .contain)
  }

  private func head(_ weather: WorldWeatherDays.Day?) -> some View {
    let day = item.day
    let start = plan.details.startDay
    let last = plan.details.endDay ?? start ?? ""
    let position = start.flatMap { day >= $0 && day <= last ? $0.days(until: day) + 1 : nil }
    let names = HStack(spacing: 14) {
      Text(String(Int(day.suffix(2)) ?? 0))
        .font(tupaFont(38, .bold, relativeTo: .largeTitle)).tracking(-1.2).monospacedDigit()
        .frame(minWidth: 44, alignment: .leading)
      VStack(alignment: .leading, spacing: 1) {
        Text(formats.relativeDay(day, in: plan.timeZone) ?? formats.weekdayLong(day))
          .font(tupaFont(18, .semibold))
        // A trip without dates has no inside either.
        let outside = start == nil ? nil : t("trip.outside")
        let count = position.map { t("trip.day", ["day": $0]) } ?? outside
        let cities = plan.cities(on: day).map(\.name).joined(separator: formats.comma)
        let place = [count, cities.isEmpty ? nil : cities].compactMap(\.self)
        // The month is news only on the first day of the trip and where another one begins.
        let named = day == plan.days.first?.day || day.hasSuffix("-01") || place.isEmpty
        ViewThatFits(in: .horizontal) {
          if named { Text(([formats.month(day)] + place).joined(separator: " · ")) }
          if !place.isEmpty { Text(place.joined(separator: " · ")) }
        }
        .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        // It has a shorter form, so only the name of the day decides what fits.
        .frame(minWidth: 0, idealWidth: 0, maxWidth: .infinity, alignment: .leading)
      }
      .multilineTextAlignment(.leading)
    }
    // Large words would break beside the weather, so it goes below them.
    return ViewThatFits(in: .horizontal) {
      HStack(spacing: 14) {
        names
        if let weather { forecast(weather) }
      }
      VStack(alignment: .leading, spacing: 4) {
        names
        if let weather { forecast(weather) }
      }
    }
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }

  private func forecast(_ weather: WorldWeatherDays.Day) -> some View {
    let (emoji, move) = skyOf(weather.condition, daylight: true)
    return VStack(alignment: .trailing, spacing: 1) {
      HStack(alignment: .firstTextBaseline, spacing: 6) {
        Living(emoji, move, size: 17)
        Degrees(weather.high, size: 17)
        Text(degreesText(weather.low, fahrenheit: preferences.usesFahrenheit))
          .font(tupaFont(14, relativeTo: .footnote))
          .foregroundStyle(.muted).monospacedDigit()
      }
      // What the time of the year brings is no forecast, so it says so.
      if weather.kind == .usual {
        Text(t("trip.usual")).font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted)
      }
    }
    .fixedSize()
  }

  /// A day that is over takes no more plans.
  private var adds: Bool {
    if case .past = plan.phase { return false }
    return !plan.readOnly && item.day >= Date.now.day(in: plan.timeZone)
  }
  /// There is something below the name of the day.
  private var holds: Bool { !item.stops.isEmpty || adds || !plan.nights(on: item.day).isEmpty }

  /// A line under the day that stands in the columns of its plans.
  private func line(_ icon: TupaIcon, _ words: String, _ action: @escaping () -> Void) -> some View
  {
    Button(action: action) {
      HStack(spacing: Board.gap) {
        if let time = board.time { Color.clear.frame(width: time, height: 1) }
        TupaIconView(icon).frame(width: 22, height: 22).frame(width: Board.mark)
        Text(words).multilineTextAlignment(.leading)
      }
      .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
      .frame(minHeight: 44)
    }
    .buttonStyle(RowButton())
    .padding(.bottom, -8)
  }

  @ViewBuilder private var plans: some View {
    let today = Date.now.day(in: plan.timeZone)
    if item.stops.isEmpty, adds {
      line(.plus, t("trip.addPlan")) { router.form = .stop(plan, day: item.day) }
    }
    if !item.stops.isEmpty {
      TimelineView(.everyMinute) { clock in
        DayTimeline(
          stops: item.stops, day: item.day, zone: plan.timeZone, now: clock.date,
          plan: plan, adds: adds
        ) { router.form = .view(plan, $0) }
      }
    }
    ForEach(plan.nights(on: item.day)) { stay in
      line(.bed, t(item.day == today ? "trip.staying" : "trip.stayingOn", ["title": stay.title])) {
        router.form = .view(plan, stay)
      }
    }
  }
}

/// The columns of a day: times in one, the marks on a line, and the names. It reads like the board
/// of a station.
private struct Board: DynamicProperty {
  static let mark: CGFloat = 40
  static let gap: CGFloat = 10
  @Environment(\.dynamicTypeSize) private var typeSize
  // Out of 100, because a scaled 1 is rounded to whole pixels and stays 1.
  @ScaledMetric(relativeTo: .callout) private var scale: CGFloat = 100

  /// Room for 13:00, or for 10:00 PM on one line. The words of other languages, such as p. m., are
  /// longer. With large text the time stands above the name instead, and there is no such column.
  var time: CGFloat? {
    let (before, _, after) = formats.clockParts("22:00")
    guard let half = before ?? after else { return typeSize.isAccessibilitySize ? nil : 50 }
    return typeSize >= .xxLarge ? nil : (half == "PM" ? 72 : 78) * max(scale / 100, 1)
  }
}

/// Lines stand at one distance, like on a board. Only free time and the present take more room. The
/// line is full where the day has passed.
private struct DayTimeline: View {
  let stops: [Stop]
  let day: Day
  let zone: TimeZone
  let now: Date
  let plan: TripPlan
  /// Free time is offered for something new.
  let adds: Bool
  let open: (Stop) -> Void
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var unfolded = false
  private let board = Board()

  var body: some View {
    let isToday = now.day(in: zone) == day
    let timed = stops.filter { !$0.anytime }
    // The current time is drawn above the first plan that has not begun. A plan that is on shows it.
    let isOn = timed.contains { $0.start <= now && ($0.end ?? $0.start) > now }
    let nowBefore = isToday && !isOn ? timed.firstIndex { $0.start > now } : nil
    // What is on now, or comes next today, gets the room of a card.
    let focus = isToday ? timed.first { ($0.end ?? $0.start) > now }?.id : nil
    // What today has behind it folds up, so that the next plan is in sight. One line is no burden.
    let isOver = { (stop: Stop) in isToday && (stop.end ?? stop.start) < now }
    let begun = timed.firstIndex { !isOver($0) } ?? timed.count
    let done = begun > 1 ? begun : 0
    let first = unfolded ? 0 : done
    let between = pauses(timed)
    VStack(alignment: .leading, spacing: 0) {
      if done > 0 { behind(done) }
      ForEach(Array(timed.enumerated()).dropFirst(first), id: \.element.id) { index, stop in
        let previous = index > 0 ? timed[index - 1] : nil
        let begun = isToday && stop.start <= now
        let over = isOver(stop)
        if previous != nil || nowBefore == index {
          gap(
            between[index], isNow: nowBefore == index, begun: begun,
            lined: index > first && !stop.isJourney && previous?.isJourney == false)
        }
        Group {
          if stop.isJourney {
            JourneyCard(stop: stop, now: now, focus: stop.id == focus) { open(stop) }
              .modifier(StopActions(plan: plan, stop: stop))
          } else if stop.id == focus {
            FocusCard(stop: stop, now: now, plan: plan) { open(stop) }
          } else {
            let next = index + 1 < timed.count ? timed[index + 1] : nil
            StopRow(stop: stop, lined: next?.isJourney == false, over: over, plan: plan) {
              open(stop)
            }
          }
        }
        .opacity(over ? 0.82 : 1)
        .id(stop.id)
      }
      // The evening of the day someone goes home is not offered.
      if adds, day != plan.details.endDay,
        let evening = freeEvening(timed, day: day, in: zone, now: now)
      {
        HStack(spacing: Board.gap) {
          if let time = board.time { Color.clear.frame(width: time, height: 1) }
          Color.clear.frame(width: Board.mark, height: 1)
          fill(t("trip.evening"), label: t("trip.fillEvening"), at: evening)
        }
        .font(tupaFont(14, relativeTo: .footnote))
      }
      ForEach(stops.filter(\.anytime)) { stop in
        StopRow(stop: stop, lined: false, over: false, plan: plan) { open(stop) }
          .padding(.top, 10)
          .id(stop.id)
      }
    }
  }

  private func behind(_ count: Int) -> some View {
    Button {
      withAnimation(reduceMotion ? nil : .smooth(duration: 0.36)) { unfolded.toggle() }
    } label: {
      HStack(spacing: Board.gap) {
        if let time = board.time { Color.clear.frame(width: time, height: 1) }
        TupaIconView(.check).frame(width: 22, height: 22).frame(width: Board.mark)
        Text(t("trip.done", ["count": count]))
        Spacer(minLength: 0)
        TupaIconView(.down).frame(width: 20, height: 20)
          .rotationEffect(.degrees(unfolded ? 180 : 0))
      }
      .font(tupaFont(15, .semibold, relativeTo: .subheadline)).foregroundStyle(.muted)
      .frame(minHeight: 44)
    }
    .buttonStyle(RowButton())
    .accessibilityHint(t("trip.fold"))
  }

  /// Free time that takes a plan.
  private func fill(_ words: String, label: String, at time: String) -> some View {
    Button {
      router.form = .stop(plan, day: day, time: time)
    } label: {
      HStack(spacing: 6) {
        Text(words)
        TupaIconView(.plus).frame(width: 15, height: 15)
      }
      .foregroundStyle(.muted).frame(minHeight: 44).contentShape(.rect)
    }
    .buttonStyle(PressButton())
    .accessibilityLabel(label)
  }

  private func gap(
    _ pause: Pause?, isNow: Bool, begun: Bool, lined: Bool
  ) -> some View {
    let free = pause?.free ?? 0
    // Free time that has passed is of no use to anyone.
    let offers = free >= 90 && !begun && !isNow && adds
    return HStack(spacing: Board.gap) {
      if let time = board.time { Color.clear.frame(width: time, height: 1) }
      ZStack {
        if lined {
          // Its square ends meet the line of the plan above.
          Rectangle().fill(begun ? AnyShapeStyle(.ink.opacity(0.62)) : AnyShapeStyle(.line))
            .frame(width: 2).padding(.bottom, 3)
        }
        if isNow { NowLight() }
      }
      .frame(width: Board.mark)
      if isNow {
        Text(formats.clock(now.clock(in: zone))).fontWeight(.semibold).monospacedDigit()
      } else if let clash = pause?.clash, !begun {
        Text(t("trip.overlap", ["title": clash.title]))
          .fontWeight(.semibold).foregroundStyle(.ink).padding(.vertical, 6)
      } else if offers, let pause {
        let length = formats.duration(minutes: free)
        fill(
          t("trip.gap", ["duration": length]), label: t("trip.fillGap", ["duration": length]),
          at: pause.from.clock(in: zone))
      }
    }
    .font(tupaFont(14, relativeTo: .footnote))
    .frame(minHeight: isNow || offers ? 44 : 14)
    .fixedSize(horizontal: false, vertical: true)
  }
}

/// The present is a small light.
private struct NowLight: View {
  var body: some View {
    Circle().fill(.lit).frame(width: 8, height: 8)
      .background { Circle().fill(.lit.opacity(0.26)).padding(-4) }
      .accessibilityHidden(true)
  }
}

extension Stop {
  var isJourney: Bool { kind == .flight || kind == .train }
}

/// One plan in one line. What else there is to know is one tap away.
private struct StopRow: View {
  let stop: Stop
  /// Another plan follows on the same line.
  let lined: Bool
  /// It has passed, so the name is enough.
  let over: Bool
  let plan: TripPlan
  let open: () -> Void
  private let board = Board()

  var body: some View {
    let column = board.time
    Button(action: open) {
      HStack(alignment: .top, spacing: Board.gap) {
        if let column { time.padding(.top, 8).frame(width: column, alignment: .leading) }
        VStack(spacing: 3) {
          StopMark(stop: stop, side: Board.mark)
          if lined {
            Rectangle().fill(over ? AnyShapeStyle(.ink.opacity(0.62)) : AnyShapeStyle(.line))
              .frame(width: 2).frame(maxHeight: .infinity)
          }
        }
        VStack(alignment: .leading, spacing: 1) {
          if column == nil { time }
          Text(stop.title).font(tupaFont(17, .semibold))
          if !over { about }
        }
        .multilineTextAlignment(.leading)
        .padding(.top, 8).padding(.bottom, 9)
      }
      .fixedSize(horizontal: false, vertical: true)
    }
    .buttonStyle(RowButton())
    .modifier(StopActions(plan: plan, stop: stop))
  }

  /// The half of the day is small print on the same line: 6:30 PM.
  @ViewBuilder private var time: some View {
    if stop.anytime {
      Text(t("trip.anytime")).font(tupaFont(12, .semibold, relativeTo: .caption2))
        .foregroundStyle(.muted).lineLimit(2).minimumScaleFactor(0.8).padding(.top, 3)
    } else {
      let (before, clock, after) = formats.clockParts(stop.start.clock(in: stop.timeZone))
      HStack(alignment: .firstTextBaseline, spacing: 3) {
        if let before { half(before) }
        Text(clock).font(tupaFont(16, .bold, relativeTo: .callout)).monospacedDigit()
          .tracking(-0.3)
        if let after { half(after) }
      }
      .fixedSize()
      .accessibilityElement(children: .combine)
    }
  }
  private func half(_ words: String) -> some View {
    Text(words).font(tupaFont(11, .semibold, relativeTo: .callout)).foregroundStyle(.muted)
  }

  @ViewBuilder private var about: some View {
    let minutes = stop.end.map { Int($0.timeIntervalSince(stop.start) / 60) } ?? 0
    let facts = [
      stop.place == stop.title ? nil : stop.place,
      minutes > 0 && stop.knowsLength && !stop.anytime && stop.endDay == stop.day
        ? formats.duration(minutes: minutes) : nil,
      plan.papers(of: stop.id).isEmpty ? nil : t("paper.title"),
    ].compactMap(\.self)
    let status = stop.details.status.flatMap { $0 == .planned ? nil : $0 }
    if !facts.isEmpty || status != nil {
      // A long place sends the rest to the next line.
      ViewThatFits(in: .horizontal) {
        HStack(spacing: 12) { words(facts, status) }
        VStack(alignment: .leading, spacing: 1) { words(facts, status) }
      }
      .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
    }
  }
  @ViewBuilder private func words(_ facts: [String], _ status: StopStatus?) -> some View {
    ForEach(facts, id: \.self) { Text($0) }
    if let status { StatusMark(status: status).fontWeight(.semibold) }
  }
}

/// Whether a plan is on or comes next, and for how long.
struct FocusLine: View {
  let stop: Stop
  let now: Date
  var body: some View {
    let on = stop.start <= now
    let until = on ? stop.end ?? stop.start : stop.start
    let minutes = Int((until.timeIntervalSince(now) / 60).rounded(.up))
    HStack(spacing: 10) {
      NowLight().padding(.leading, 4)
      Text(t(on ? "trip.nowOn" : "trip.upNext"))
      Spacer()
      Text(
        t(
          on ? "trip.timeLeft" : "trip.startsIn",
          ["duration": formats.duration(minutes: minutes)])
      )
      .monospacedDigit().contentTransition(.numericText())
    }
    .font(tupaFont(14, .semibold, relativeTo: .footnote))
  }
}

/// The plan that matters now, the one thing in the day with its light on: how long it still lasts or
/// takes to begin, and the way there.
private struct FocusCard: View {
  let stop: Stop
  let now: Date
  let plan: TripPlan
  let open: () -> Void
  @Environment(\.destinations) private var destinations
  @Environment(Session.self) private var session
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var photo: WorldLandmark.Photo?
  @State private var filled = false

  var body: some View {
    let on = stop.start <= now
    let end = stop.end ?? stop.start
    VStack(alignment: .leading, spacing: 14) {
      Button(action: open) {
        VStack(alignment: .leading, spacing: 4) {
          if let photo {
            WebPicture(photo.url).frame(height: 140).frame(maxWidth: .infinity).background(.field)
              .clipShape(.rect(cornerRadius: 14, style: .continuous)).padding(.bottom, 10)
              .transition(.opacity)
          }
          FocusLine(stop: stop, now: now)
          Text(stop.title).font(tupaFont(23, .bold, relativeTo: .title2)).tracking(-0.3)
          Text(facts).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
          if let notes = stop.notes {
            Text(notes).font(tupaFont(15, relativeTo: .subheadline)).padding(.top, 4)
          }
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      .buttonStyle(RowButton())
      .modifier(StopActions(plan: plan, stop: stop))
      if on {
        let part = now.timeIntervalSince(stop.start) / max(1, end.timeIntervalSince(stop.start))
        Capsule().fill(.line).frame(height: 4)
          .overlay {
            Capsule().fill(.lit)
              .scaleEffect(x: filled || reduceMotion ? min(1, part) : 0, anchor: .leading)
          }
          .clipShape(.capsule)
          .animation(reduceMotion ? nil : .smooth(duration: 0.9), value: part)
          .onAppear { withAnimation(.smooth(duration: 0.9).delay(0.35)) { filled = true } }
          .accessibilityHidden(true)
      }
      if stop.hasPlace {
        OnFoot(plan: plan, stop: stop, isThere: on) {
          Directions(stop: stop, near: plan.destinations.first?.name, wide: true)
        }
      }
      ticket
    }
    .padding(16)
    .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
    .padding(.horizontal, -8).padding(.vertical, 6)
    .animation(.easeOut(duration: 0.4), value: photo)
    .task(id: stop.title) { photo = await session.sight(of: stop, near: destinations)?.photo }
  }

  @ViewBuilder private var ticket: some View {
    let papers = plan.papers(of: stop.id)
    let label = HStack(spacing: 8) {
      TupaIconView(.ticket).frame(width: 21, height: 21)
      Text(t("paper.show")).font(tupaFont(15, .semibold, relativeTo: .subheadline))
    }
    .padding(.horizontal, 6).frame(minHeight: 32)
    if papers.count == 1, let paper = papers.first {
      OpenPaper(paper: paper, zone: plan.zoneId) { label }
        .glassCapsule()
    } else if !papers.isEmpty {
      // Several are listed with the plan.
      Button(action: open) { label }.glassCapsule()
    }
  }

  private var facts: String {
    let start = formats.clock(stop.start.clock(in: stop.timeZone))
    let end = stop.endDay == stop.day ? stop.end?.clock(in: stop.endTimeZone) : nil
    return [
      [start, end.map(formats.clock)].compactMap(\.self).joined(separator: " – "),
      stop.place == stop.title ? nil : stop.place,
    ].compactMap(\.self).joined(separator: "   ")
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
      if !plan.readOnly {
        Button {
          router.form = .stop(plan, day: stop.day, stop: stop)
        } label: {
          MenuLabel(t("common.edit"), .edit, scheme)
        }
        StopMoves(plan: plan, stop: stop) { $0.apply(to: stop, in: plan, store, toasts) }
      }
    }
  }
}

/// Another day, no day at all, or away with it.
enum StopChange {
  case day(Day)
  case idea, gone

  @MainActor func apply(
    to stop: Stop, in plan: TripPlan, _ store: RecordStore, _ toasts: Toasts
  ) {
    do {
      try withAnimation(.smooth(duration: 0.38)) {
        switch self {
        case .day(let day):
          let undo = try store.move(stop, to: day, in: plan.trip)
          // A stay keeps its nights, so its last day moves too.
          let nights = stop.endDay.map { stop.day.days(until: $0) } ?? 0
          let until = nights > 0 ? day.adding(nights) : nil
          let named = until.map { formats.range(day, $0) } ?? formats.day(day)
          let (first, last) = (plan.trip.details.startDay, plan.trip.details.endDay)
          let isOutside = first.map { day < $0 || until ?? day > last ?? $0 } ?? false
          let moved = t("stop.moved", ["day": named])
          toasts.show(
            isOutside ? "\(moved)\u{a0}· \(t("trip.outside"))" : moved, undoLabel: t("common.undo")
          ) { try? undo() }
        case .idea:
          let undo = try store.shelve(
            stop,
            as: StopInput(title: stop.title, kind: stop.kind, place: stop.place, notes: stop.notes),
            in: plan.trip)
          toasts.show(t("stop.isIdea"), undoLabel: t("common.undo")) { try? undo() }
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
          let count = item.stops.count
          Button {
            choose(.day(item.day))
          } label: {
            Text(formats.longDay(item.day))
            // A menu shows it smaller, under the day.
            Text(t(count == 0 ? "ideas.openDay" : "ideas.others", ["count": count]))
          }
        }
      } label: {
        MenuLabel(t("stop.move"), .calendar, scheme)
      }
    }
    Button {
      choose(.idea)
    } label: {
      MenuLabel(t("stop.toIdeas"), .idea, scheme)
    }
    Button(role: .destructive) {
      choose(.gone)
    } label: {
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
  @Environment(\.standsOnPhoto) private var onPhoto
  @State private var width: CGFloat = 0
  @State private var row: CGFloat = 0

  var body: some View {
    let count = CGFloat(max(1, plan.days.count))
    let index = CGFloat(plan.days.firstIndex { $0.day == day } ?? 0)
    ScrollViewReader { reader in
      ScrollView(.horizontal) {
        cells(lit: false)
          .onGeometryChange(for: CGFloat.self) {
            $0.size.width
          } action: {
            row = $0
          }
          .overlay {
            // The light has its own dark letters. While it moves, every number stays readable.
            ZStack {
              Rectangle().fill(.ink)
              cells(lit: true)
            }
            .mask(alignment: .leading) {
              Capsule().frame(width: row / count).offset(x: row / count * index)
                .opacity(day == nil ? 0 : 1)
            }
            .allowsHitTesting(false).accessibilityHidden(true)
          }
          .padding(5)
          .frame(minWidth: max(0, width))
          .animation(TupaTokens.Motion.morph, value: day)
      }
      .scrollIndicators(.hidden)
      .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
      .softEnds(16)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
      .clipShape(.capsule)
      // More shade than on other glass: whole cards with words pass under it.
      .onGlass(
        onPhoto ? .regular.tint(.shade.opacity(0.5)) : .regular, in: .capsule
      )
      .onChange(of: day, initial: true) {
        withAnimation(TupaTokens.Motion.morph) { reader.scrollTo(day, anchor: .center) }
      }
    }
    .frame(height: 60)
    .dynamicTypeSize(...DynamicTypeSize.xLarge)
    .sensoryFeedback(.selection, trigger: day)
    .accessibilityElement(children: .contain).accessibilityLabel(t("trip.days"))
  }

  private func cells(lit: Bool) -> some View {
    let today = Date.now.day(in: plan.timeZone)
    return HStack(spacing: 0) {
      ForEach(plan.days) { item in
        Button {
          choose(item.day)
        } label: {
          VStack(spacing: 0) {
            Text(formats.weekday(item.day))
              .font(tupaFont(12, relativeTo: .caption2)).foregroundStyle(lit ? .onInk : .muted)
            Text(String(Int(item.day.suffix(2)) ?? 0))
              .font(tupaFont(18, item.stops.isEmpty ? .medium : .bold)).monospacedDigit()
          }
          .foregroundStyle(lit ? .onInk : .ink)
          .frame(minWidth: 41, maxWidth: .infinity, minHeight: 50)
          .overlay(alignment: .bottom) {
            if item.day == today {
              Circle().fill(lit ? .onInk : .ink).frame(width: 4, height: 4).padding(.bottom, 1)
            }
          }
          .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .id(item.day)
        .accessibilityLabel(formats.longDay(item.day))
        .accessibilityAddTraits(item.day == day ? .isSelected : [])
      }
    }
  }
}
