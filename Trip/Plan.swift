import SwiftUI
import UIKit

struct PlanView: View {
  @Binding var trip: Trip
  @Binding var profile: Profile
  @StateObject private var weather = TripWeatherModel()
  @ViewState private var capture = false
  @ViewState private var selectedStop: Stop?
  @ViewState private var showingPeople = false
  @ViewState private var panel: PlanPanel?
  @ViewState private var scroll: CGFloat = 0
  @ViewState private var editing = false
  @ViewState private var fullMap = false
  @ViewState private var details: Stop?
  @Environment(\.tripNow) private var now
  @Environment(\.scenePhase) private var scenePhase
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.calendar) private var environmentCalendar

  private var calendar: Calendar { trip.calendar }
  private var stops: [Stop] { trip.items.sorted { $0.date < $1.date } }
  private var dates: [Date] {
    var set = Set(stops.map { calendar.startOfDay(for: $0.date) })
    let first = calendar.startOfDay(for: trip.start)
    let last = calendar.startOfDay(for: trip.end)
    if let count = calendar.dateComponents([.day], from: first, to: last).day,
      (0..<120).contains(count)
    {
      for offset in 0...count {
        if let date = calendar.date(byAdding: .day, value: offset, to: first) { set.insert(date) }
      }
    }
    return set.sorted()
  }
  private var phase: TripPhase {
    let today = calendar.startOfDay(for: now)
    if trip.end < today { return .after }
    if trip.isActive(now) { return .during }
    return .before
  }

  @ViewState private var entered = false
  @ViewState private var elapsed = 0.0
  @ViewState private var fullGreeting = false
  @ViewState private var dayToAdd: Date?
  @ViewState private var cards = false
  @Environment(\.dismiss) private var dismiss

  private func panelView(_ panel: PlanPanel) -> some View {
    Group {
      switch panel {
      case .ideas: IdeasView(trip: $trip)
      case .money: MoneyView(trip: $trip, profile: profile)
      }
    }
    .environment(\.colorScheme, .dark)
    .transition(
      reduceMotion
        ? .opacity
        : .asymmetric(
          insertion: .opacity.combined(with: .offset(y: 14)).animation(
            .smooth(duration: 0.46).delay(0.15)),
          removal: .opacity.combined(with: .offset(y: 10)).animation(.easeInOut(duration: 0.25))))
  }

  private var content: some View {
    ZStack {
      CoverView(trip: trip, scroll: scroll).ignoresSafeArea()
        .scaleEffect(reduceMotion ? 1 : 1 + min(0.08, abs(scroll) / 3500), anchor: .top)
        .offset(y: reduceMotion ? 0 : -min(28, max(0, scroll) * 0.04))
      LinearGradient(
        stops: [
          .init(color: .black.opacity(0.46), location: 0),
          .init(color: .black.opacity(0.12), location: 0.29),
          .init(color: .black.opacity(0.58), location: 0.53),
          .init(color: .black.opacity(0.35), location: 1),
        ], startPoint: .top,
        endPoint: .bottom
      ).ignoresSafeArea()
      itinerary
        .offset(y: panel == nil || reduceMotion ? 0 : -9)
        .opacity(panel == nil ? 1 : 0)
        .allowsHitTesting(panel == nil).accessibilityHidden(panel != nil)
        .animation(
          reduceMotion
            ? .linear(duration: 0.15)
            : (panel == nil ? .smooth(duration: 0.42).delay(0.14) : .easeInOut(duration: 0.26)),
          value: panel)
      if let panel { panelView(panel).zIndex(1) }
    }
    .overlay(alignment: .topLeading) {
      GeometryReader { proxy in
        movingTitle(proxy.frame(in: .global), max(190, proxy.size.height * 0.45))
      }.allowsHitTesting(false)
    }
    .animation(.easeInOut(duration: reduceMotion ? 0.15 : 0.32), value: panel)
    .toolbar(.hidden, for: .navigationBar)
    .safeAreaBar(edge: .top, spacing: 0) {
      HStack(spacing: 14) {
        Button {
          if panel != nil { panel = nil } else { dismiss() }
        } label: {
          Image(systemName: "chevron.backward").font(.title3.weight(.semibold))
            .frame(width: 30, height: 30)
        }.buttonStyle(.glass).buttonBorderShape(.circle)
          .accessibilityLabel(panel == nil ? "Back" : "Back to plan")
        Spacer(minLength: 0)
        Button {
          editing = true
        } label: {
          ActionLine("edit", 22).frame(width: 30, height: 30)
        }.buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel("Edit trip")
        Button {
          showingPeople = true
        } label: {
          if trip.travelers.isEmpty {
            Image(systemName: "person.2").frame(width: 44, height: 44).glassEffect(in: .circle)
          } else {
            TravelerStack(people: trip.travelers, toolbar: true)
          }
        }.buttonStyle(.plain).accessibilityLabel("People").accessibilityValue(
          "\(trip.travelers.count) travelers")
      }
      .foregroundStyle(.white).environment(\.colorScheme, .dark)
      .padding(.horizontal, 16).frame(height: 56)
    }
    .sheet(isPresented: $editing) {
      NavigationStack {
        TripEditor(
          trips: Binding(get: { [trip] }, set: { if let first = $0.first { trip = first } }),
          profile: profile, existing: trip)
      }.sheetStyle()
    }
    .sheet(item: $details) { stop in
      StopDetails(trip: $trip, profile: $profile, stop: stop).environment(
        \.timeZone, calendar.timeZone
      ).sheetStyle()
    }
    .fullScreenCover(isPresented: $fullMap) {
      NavigationStack {
        TripMap(stops: placed, expanded: true, profile: $profile).navigationTitle(trip.routeName)
          .navigationBarTitleDisplayMode(.inline)
          .toolbar { Button("Done") { fullMap = false } }
      }
    }
    .task(
      id: "\(trip.latitude ?? 0)/\(trip.longitude ?? 0)/\(trip.timeZone)/\(scenePhase == .active)"
    ) {
      if scenePhase == .active { await weather.load(for: trip) }
    }
  }

  @MainActor private func loadRates() async {
    for request in trip.requests(profile) where trip.rates?[request.id] == nil {
      guard !Task.isCancelled else { return }
      if let quote = await request.fetch(), !Task.isCancelled {
        var cache = trip.rates ?? [:]
        if cache[request.id] == nil {
          cache[request.id] = quote
          trip.rates = cache
        }
      }
    }
  }

  var body: some View {
    content.task(id: trip.requests(profile)) { await loadRates() }
      .task(id: stops.map { $0.id.uuidString + $0.location } + [trip.city]) {
        for stop in stops where stop.latitude == nil && stop.hasPlace {
          guard !Task.isCancelled else { return }
          if let point = await StopLookup.coordinate(for: stop, in: trip), !Task.isCancelled,
            let idx = trip.items.firstIndex(where: {
              $0.id == stop.id && $0.location == stop.location
            })
          {
            trip.items[idx].latitude = point.latitude
            trip.items[idx].longitude = point.longitude
          }
        }
      }
      .task {
        #if DEBUG
          let launch = UserDefaults.standard
          if launch.string(forKey: "TupaPanel") == "ideas" { panel = .ideas }
          if launch.string(forKey: "TupaPanel") == "money" { panel = .money }
          if launch.string(forKey: "TupaDetails") == "flight" {
            details = stops.first { $0.isTravel }
          }
        #endif
        guard !entered else { return }

        // This is a device preference shared by all trips. The scenario clock
        // and the destination time zone must not change when the intro repeats.
        let defaults = UserDefaults.standard
        let key = "trip.lastFullGreeting"
        let last = defaults.object(forKey: key) as? Date
        let today = Date()
        fullGreeting =
          !reduceMotion
          && GreetingSchedule.shouldPlay(last: last, now: today, calendar: .autoupdatingCurrent)
        if fullGreeting { defaults.set(today, forKey: key) }
        withAnimation(reduceMotion ? nil : .smooth(duration: 0.36)) { entered = true }
        guard fullGreeting else {
          // Show the greeting once, complete: wait briefly for the weather so the text
          // does not appear and then change in front of the person.
          for _ in 0..<8 where weather.current == nil {
            try? await Task.sleep(for: .milliseconds(90))
          }
          withAnimation(reduceMotion ? nil : .smooth(duration: 0.5)) { cards = true }
          return
        }
        do {
          try await Task.sleep(for: .milliseconds(440))
          let duration = Double(briefingLines.count - 1) * 0.58 + 0.50
          withAnimation(.linear(duration: duration)) { elapsed = duration }
          try await Task.sleep(for: .seconds(duration))
          withAnimation(.smooth(duration: 0.45)) { cards = true }
        } catch {
          cards = true
          elapsed = 4
        }
      }
      .sheet(
        isPresented: $capture,
        onDismiss: {
          selectedStop = nil
          dayToAdd = nil
        }
      ) {
        CaptureView(trip: $trip, initial: selectedStop, asIdea: panel == .ideas, day: dayToAdd)
          .environment(\.timeZone, calendar.timeZone)
          .presentationDetents([.fraction(0.68), .large]).sheetStyle().preferredColorScheme(.dark)
      }
      .sheet(isPresented: $showingPeople) { PeopleView(trip: $trip).sheetStyle() }
      .overlay(alignment: .bottomTrailing) {
        if panel != .money {
          FloatingAddButton(label: panel == .ideas ? "Add an idea" : "Add to this trip") {
            capture = true
          }
          .environment(\.colorScheme, .dark)
          .reveal(cards, 2, reduceMotion)
          .transition(.opacity)
        }
      }.animation(.easeInOut(duration: 0.24), value: panel)
  }

  private var placed: [Stop] { trip.mappedStops }
  private func forecast(_ day: Date) -> TripForecastDay? {
    if day < calendar.startOfDay(for: now) { return nil }
    let key = day.formatted(
      Date.ISO8601FormatStyle(timeZone: calendar.timeZone).year().month().day())
    return weather.days.first { $0.date == key }
  }
  private var itinerary: some View {
    GeometryReader { geo in
      let baseline = max(190, geo.size.height * 0.45)
      ScrollViewReader { reader in
        ScrollView {
          VStack(alignment: .leading, spacing: 16) {
            greetingBlock
              // As the page scrolls, the greeting lags behind and fades so the cards slide over it.
              .offset(y: max(0, scroll) * 0.5)
              .opacity(1 - min(1, max(0, scroll) / 220))
              .scaleEffect(1 - min(1, max(0, scroll) / 220) * 0.04, anchor: .top)
              .environment(
                \.openURL,
                OpenURLAction { url in
                  if url.scheme == "tupa-day", let day = trip.next(at: now)?.date {
                    show(day, reader)
                    return .handled
                  }
                  return .systemAction
                }
              )
              .padding(.horizontal, 16).padding(.top, baseline)
            if trip.undated == true {
              Button("Set trip dates", systemImage: "calendar") { editing = true }.buttonStyle(
                .glass)
            } else {
              PhaseSummary(
                trip: $trip, profile: $profile, now: now, onSelect: { details = $0 },
                onDay: {
                  dayToAdd = $0
                  capture = true
                }, onMoney: { panel = .money }, onAdd: { capture = true }
              )
              .reveal(cards, 0, reduceMotion)
            }
            if !placed.isEmpty {
              TripMap(stops: placed, expanded: false, profile: $profile)
                .frame(height: max(1, geo.size.width - 32) * 0.59)
                .overlay {
                  // Leave the attribution control accessible in the bottom-right corner.
                  Button {
                    fullMap = true
                  } label: {
                    Color.clear.contentShape(Rectangle())
                      .overlay(alignment: .topTrailing) {
                        Image(systemName: "arrow.up.left.and.arrow.down.right").font(
                          .system(size: 13, weight: .semibold)
                        )
                        .frame(width: 32, height: 32).glassEffect(.regular, in: .circle).padding(13)
                      }
                  }.buttonStyle(.plain).accessibilityLabel("Open trip map")
                    .padding(.bottom, 48)
                }
                .clipShape(.rect(cornerRadius: 28)).reveal(cards, 1, reduceMotion)
            }
            if trip.undated != true {
              ForEach(Array(dates.enumerated()), id: \.element) { i, day in
                DaySection(
                  trip: $trip, profile: $profile, day: day, index: i, forecast: forecast(day),
                  onSelect: { details = $0 },
                  onAdd: {
                    dayToAdd = day
                    capture = true
                  }
                )
                .id(day).reveal(cards, min(4, i + 2), reduceMotion)
              }
            }
            TripLinks(
              trip: trip, profile: profile, onIdeas: { panel = .ideas }, onMoney: { panel = .money }
            ).reveal(
              cards, 4, reduceMotion)
            credits.reveal(cards, 4, reduceMotion)
          }.padding(.horizontal, 16).padding(.bottom, 20).frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        // Blur the cards under the top bar so they never collide with the trip title.
        .scrollEdgeEffectStyle(.soft, for: .top)
        #if DEBUG
          .task {
            let day = UserDefaults.standard.integer(forKey: "TupaDay")
            guard day > 0, dates.indices.contains(day - 1) else { return }
            try? await Task.sleep(for: .seconds(1.5))
            cards = true
            reader.scrollTo(dates[day - 1], anchor: .top)
          }
        #endif
        .onScrollGeometryChange(for: CGFloat.self) {
          $0.contentOffset.y + $0.contentInsets.top
        } action: { _, y in
          scroll = y
        }
        .onScrollPhaseChange { _, phase in
          if phase == .interacting && !cards {
            elapsed = 4
            cards = true
          }
        }

      }
    }.environment(\.timeZone, calendar.timeZone)
  }

  private var credits: some View {
    let showWeather =
      weather.attribution != nil
      && ((weather.current != nil && phase != .after)
        || dates.contains(where: { forecast($0) != nil }))
    return VStack(spacing: 0) {
      if showWeather, let url = weather.attribution {
        Link(destination: url) {
          HStack(spacing: 4) {
            Text(" Weather").font(.system(size: 11, weight: .medium))
            Text("Data sources")
            Image(systemName: "arrow.up.right").font(.system(size: 8))
          }.padding(.bottom, 4).frame(minHeight: 44, alignment: .bottom).contentShape(Rectangle())
        }.accessibilityLabel("Apple Weather data sources")
      }
      if let credit = trip.unsplash {
        HStack(alignment: .firstTextBaseline, spacing: 3) {
          Text("Photo by")
          Link(destination: credit.profile) {
            Text(credit.author).padding(.top, 4).frame(minHeight: 44, alignment: .top).contentShape(
              Rectangle())
          }
          Text("on")
          Link(destination: credit.page) {
            Text("Unsplash").padding(.top, 4).frame(minHeight: 44, alignment: .top).contentShape(
              Rectangle())
          }
        }
      }
    }.font(.custom("Tupa-Text", size: 11)).multilineTextAlignment(.center)
      .foregroundStyle(.white.opacity(0.59)).tint(.white.opacity(0.67))
      .padding(.horizontal, 64).frame(maxWidth: .infinity, minHeight: 82, alignment: .bottom)
  }

  private func show(_ date: Date, _ reader: ScrollViewProxy) {
    withAnimation(reduceMotion ? nil : .smooth) {
      reader.scrollTo(calendar.startOfDay(for: date), anchor: .top)
    }
  }

  private func movingTitle(_ frame: CGRect, _ baseline: CGFloat) -> some View {
    let width = frame.width
    let room = max(1, width - 64)
    let size = TripTitle.pointSize(trip.title, width: room)
    let t: CGFloat = panel == nil ? min(1, max(0, scroll / 72)) : 1
    let lift: CGFloat = entered || reduceMotion ? 1 : 0
    let stack = CGFloat(max(0, min(2, trip.travelers.count - 1))) * 22
    let targetY: CGFloat = -28
    // Reserve the two 44pt controls and the actual overlapping avatar stack.
    let available = max(44, width - 16 - (44 + stack) - 14 - 44 - 12 - 72)
    let font = UIFont(name: "Tupa-Display", size: 21) ?? UIFont.boldSystemFont(ofSize: 21)
    let titleWidth = (trip.title as NSString).size(withAttributes: [.font: font]).width
    let compact = max(18, min(21, 21 * available / max(1, titleWidth))) / size
    let scale = (1 - lift) + lift * ((22 / size) * (1 - t) + compact * t)
    let startY = (baseline - 60) * (1 - lift) + lift * (22 - min(0, scroll))
    let progress = t * lift
    return VStack(alignment: .leading, spacing: 4) {
      Text(trip.dateLine).textCase(.uppercase).tracking(1).font(.custom("Tupa-Strong", size: 11))
        .lineLimit(1).opacity(1 - t).offset(y: -74 * progress)
      Text(trip.title).font(.custom("Tupa-Display", size: size)).tracking(-size * 0.02)
        .lineLimit(1).truncationMode(.tail)
        .frame(width: (room * (1 - t) + available * t) / scale, alignment: .leading)
        .visualEffect { text, geometry in
          // Keep the rendered line centered on the toolbar, independent of the date row.
          let top = geometry.frame(in: .named("trip-heading")).minY
          let endY = targetY - top - geometry.size.height * scale / 2
          return text.scaleEffect(scale, anchor: .topLeading)
            .offset(y: progress * (endY - startY))
        }
        .accessibilityAddTraits(.isHeader)
    }.frame(width: room, alignment: .leading)
      .coordinateSpace(name: "trip-heading")
      .offset(x: 32 + progress * 40, y: startY).foregroundStyle(.white).shadow(
        color: .black.opacity(0.35), radius: 4
      )
      .allowsHitTesting(false)
  }

  private var clockText: String {
    let formatter = DateFormatter()
    formatter.timeZone = calendar.timeZone
    formatter.timeStyle = .short
    formatter.dateFormat = formatter.dateFormat.replacingOccurrences(
      of: "(?<![hHkK])([hHkK])(?![hHkK])", with: "$1$1", options: .regularExpression)
    return formatter.string(from: now)
  }
  private var briefingLines: [String] {
    let place = trip.greetingPlace
    let hour = calendar.component(.hour, from: now)
    let sky =
      weather.current.map { $0.condition.emoji(day: $0.daylight) }
      ?? (hour < 6 || hour >= 19 ? "🌙" : "☀️")
    let temp = weather.current.map { TripWeatherModel.temperature($0.temp) }
    let words = weather.current.map { $0.condition.words.localizedLowercase }
    let time = clockText
    if trip.undated == true {
      if let temp, let words {
        return [String(localized: "It’s \(time) in \(place): \(temp), \(words) \(sky).")]
      }
      return [String(localized: "It’s \(time) in \(place) \(sky).")]
    }
    if phase == .after { return [String(localized: "Welcome back from \(place).")] }
    if phase == .before {
      let count = trip.daysTo(trip.start, from: now)
      let flights = stops.filter { $0.kind == "Flight" && $0.date >= now }
      let nextFlight = flights.first { trip.isMine($0, profile) }
      let otherFlight = flights.first { !trip.isMine($0, profile) }
      var lines = [
        count == 1
          ? String(localized: "You’re off to \(place) tomorrow!")
          : String(localized: "\(place) is \(count) days away."),
        temp.flatMap { temp in
          words.map { String(localized: "It’s \(time) there: \(temp), \($0) \(sky).") }
        } ?? String(localized: "It’s \(time) there \(sky)."),
      ]
      if let nextFlight {
        lines.append(String(localized: "Your flight leaves at \(trip.local(nextFlight.date)) ✈️."))
      }
      if let otherFlight, let name = trip.people(otherFlight)?.map(\.name).first {
        lines.append(
          String(localized: "\(name)’s flight leaves at \(trip.local(otherFlight.date)) ✈️."))
      } else if nextFlight == nil, let hotel = stops.first(where: { $0.kind == "Lodging" }) {
        lines.append(String(localized: "You’re staying at \(hotel.title) 🏨."))
      }
      return lines
    }
    let hello =
      hour < 5
      ? String(localized: "Late night from \(place)! 👋")
      : hour < 12
        ? String(localized: "Good morning from \(place)! 👋")
        : hour < 17
          ? String(localized: "Good afternoon from \(place)! 👋")
          : String(localized: "Good evening from \(place)! 👋")
    var lines = [
      hello,
      temp.flatMap { temp in
        words.map { String(localized: "It’s \(time): \(temp), \($0) \(sky).") }
      } ?? String(localized: "It’s \(time) \(sky)."),
    ]
    if let item = trip.next(at: now) {
      let days = trip.daysTo(item.date, from: now)
      let icon: String =
        switch item.kind.lowercased() {
        case "restaurant", "food": "🍽️"
        case "flight": "✈️"
        case "lodging": "🏨"
        case "transport": "🚆"
        case "note": "📝"
        default: "📍"
        }
      if item.date <= now {
        lines.append(String(localized: "\(item.title) is on now."))
      } else if days == 0 {
        lines.append(String(localized: "Next up: \(item.title) at \(trip.local(item.date))."))
      } else if days == 1 {
        lines.append(String(localized: "Tomorrow: \(item.title)."))
      } else {
        lines.append(String(localized: "Next up, on \(trip.local(item.date,day:true)): \(item.title)."))
      }
      lines[lines.count - 1] += " \(icon)"
    } else {
      lines.append(String(localized: "Nothing else is planned today ✨."))
    }
    return lines
  }

  private var greetingBlock: some View {
    let lines = briefingLines
    let clock = clockText
    let temp = weather.current.map { TripWeatherModel.temperature($0.temp) }
    let degrees = weather.current?.temp ?? 21
    let next = trip.next(at: now)
    let text = lines.enumerated().reduce(Text("")) { value, entry in
      let (i, line) = entry
      let source = (i == 0 ? "" : " ") + line
      let important = [
        trip.greetingPlace, clock,
        weather.current.map { TripWeatherModel.temperature($0.temp) } ?? "", next?.title ?? "",
        next.map { trip.local($0.date) } ?? "",
      ].filter { !$0.isEmpty }.sorted { $0.count > $1.count }
      var remaining = source[...]
      var result = value
      while !remaining.isEmpty {
        let word = important.first { remaining.hasPrefix($0) }
        let first = remaining.first!
        let special = first.unicodeScalars.contains {
          $0.properties.isEmojiPresentation || $0.value == 0xfe0f
        }
        var chunk = word ?? String(first)
        remaining = remaining.dropFirst(chunk.count)
        if word == nil && !special {
          while let ch = remaining.first,
            ch.isASCII && !important.contains(where: { remaining.hasPrefix($0) })
          {
            chunk.append(ch)
            remaining = remaining.dropFirst()
          }
        }
        let linked = word != nil && word == next?.title
        var part = AttributedString(chunk)
        part.foregroundColor = .white.opacity(word != nil || special ? 1 : 0.67)
        if chunk == clock {
          part.font = .system(.title2, design: .rounded, weight: .bold).monospacedDigit()
        }
        if chunk == temp {
          if degrees < 18 { part.foregroundColor = Color(red: 0.69, green: 0.90, blue: 1) }
          if degrees >= 26 { part.foregroundColor = Color(red: 1, green: 0.76, blue: 0.62) }
        }
        if linked {
          part.link = URL(string: "tupa-day://next")
          part.underlineStyle = Text.LineStyle(pattern: .dot, color: .clear)
        }
        var accent: InlineAccent =
          linked
          ? .link
          : chunk == "👋"
            ? .wave
            : ["🌧️", "⛈️", "🌨️"].contains(chunk)
              ? .rain : ["☁️", "🌤️", "🌫️", "💨"].contains(chunk) ? .cloud : chunk == "☀️" ? .sun : .none
        if chunk == temp { accent = degrees <= 4 ? .frost : degrees >= 30 ? .heat : .none }
        if special && accent == .none { accent = .bob }
        if chunk == "❄️" { accent = .snow }
        if chunk == "✨" { accent = .spark }
        if chunk == "🌙" { accent = .moon }
        if chunk == "✈️" { accent = .flight }
        let span = Text(part).customAttribute(PhraseIndex(value: i, accent: accent))
        result = Text("\(result)\(span)")
      }
      return result
    }
    let moving =
      !reduceMotion && scenePhase == .active && cards && scroll < 510 && panel == nil && !capture
      && details == nil && !fullMap && !showingPeople && !editing
    return LivingBrief(
      text: text, size: 23, elapsed: fullGreeting ? elapsed : 4, moving: moving
    )
    .reveal(fullGreeting || cards, 0, reduceMotion || fullGreeting)
    .contentTransition(.opacity)
    .animation(reduceMotion || !cards ? nil : .smooth(duration: 0.42), value: lines)
  }
}

private struct LivingBrief: View {
  let text: Text
  let size: CGFloat
  let elapsed: Double
  let moving: Bool
  @ViewState private var listener = UUID()
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  /// Time spent paused, so the accents continue from where they stopped instead of jumping.
  @ViewState private var pausedTotal: Double = 0
  @ViewState private var pausedAt: Double? = Date.timeIntervalSinceReferenceDate
  var body: some View {
    TimelineView(.animation(paused: !moving)) { tick in
      let now = tick.date.timeIntervalSinceReferenceDate
      let clock = (moving ? now : (pausedAt ?? now)) - pausedTotal
      text.font(.custom("Tupa-Display", size: size)).tracking(-0.35).lineSpacing(3).tint(.white)
        .textRenderer(
          PhraseFocus(
            time: elapsed, clock: reduceMotion ? 0 : max(1, clock), wave: Tilt.shared.lastWave - pausedTotal)
        )
        .fixedSize(horizontal: false, vertical: true)
        .shadow(color: .black.opacity(0.30), radius: 4, y: 1)
    }.onChange(of: moving, initial: true) { _, enabled in
      let now = Date.timeIntervalSinceReferenceDate
      if enabled, let start = pausedAt {
        pausedTotal += now - start
        pausedAt = nil
      } else if !enabled, pausedAt == nil {
        pausedAt = now
      }
      Tilt.shared.listen(listener, active: enabled)
    }
    .onDisappear { Tilt.shared.listen(listener, active: false) }
  }
}
private enum InlineAccent {
  case none, link, wave, rain, cloud, sun, frost, heat, moon, spark, flight, bob, snow
}
private struct PhraseIndex: TextAttribute {
  let value: Int
  let accent: InlineAccent
}
private struct PhraseFocus: TextRenderer {
  var time: Double
  var clock: Double
  let wave: Double

  private func drawHighlight(_ run: Text.Layout.Run, in context: inout GraphicsContext) {
    let style = run[PhraseIndex.self]?.accent ?? .none
    let box = run.typographicBounds.rect
    var layer = context
    if style == .link {
      let y = box.maxY - 1
      var path = Path()
      path.move(to: CGPoint(x: box.minX + 1, y: y))
      path.addLine(to: CGPoint(x: box.maxX - 1, y: y))
      layer.stroke(
        path, with: .color(.white.opacity(0.62)),
        style: StrokeStyle(lineWidth: 1.15, lineCap: .round, dash: [0.45, 3.1]))
    } else if clock != 0 {
      switch style {
      case .wave:
        let t = max(0, clock - wave).truncatingRemainder(dividingBy: 6.8)
        if t < 1.15 {
          let x = box.midX
          let y = box.minY + box.height * 0.82
          layer.translateBy(x: x, y: y)
          layer.rotate(by: .degrees(17 * sin(t * 4 * Double.pi / 1.15) * sin(t * Double.pi / 1.15)))
          layer.translateBy(x: -x, y: -y)
        }
      case .frost, .heat:
        for i in 0..<4 {
          let f = (clock * 0.48 + Double(i) * 0.27).truncatingRemainder(dividingBy: 1)
          let x = box.minX + box.width * (0.14 + Double(i) * 0.23) + sin(f * 6) * 1.8
          let y = box.minY + 2 + (style == .heat ? 1 - f : f) * 7
          let dot = CGRect(x: x, y: y, width: 2, height: style == .heat ? 3.5 : 2)
          layer.fill(
            Path(ellipseIn: dot),
            with: .color((style == .heat ? Color.orange : .white).opacity(sin(f * .pi) * 0.83)))
        }
      case .moon:
        let glint = pow(max(0, sin(clock * 1.7)), 3.0)
        var star = Path()
        let x = box.maxX - 4
        let y = box.minY + 5
        star.move(to: CGPoint(x: x - 3, y: y))
        star.addLine(to: CGPoint(x: x + 3, y: y))
        star.move(to: CGPoint(x: x, y: y - 3))
        star.addLine(to: CGPoint(x: x, y: y + 3))
        layer.stroke(star, with: .color(.white.opacity(glint * 0.83)), lineWidth: 1)
      case .snow, .bob:
        let angle =
          style == .snow ? clock.truncatingRemainder(dividingBy: 36) * 10 : 3 * sin(clock * 0.92)
        layer.translateBy(x: box.midX, y: box.midY)
        layer.rotate(by: .degrees(angle))
        layer.translateBy(x: -box.midX, y: -box.midY)
      case .spark:
        layer.opacity = 0.88 + 0.12 * sin(clock * 2)

      case .flight:
        let hop = max(0, sin(clock * 1.3))
        layer.translateBy(x: hop * 1.8, y: -hop * 2)
      case .cloud, .rain:
        layer.translateBy(x: sin(clock * 0.8) * 1.6, y: sin(clock * 1.1) * 0.6)
        if style == .rain {
          for i in 0..<3 {
            let progress = (clock * 1.25 + Double(i) * 0.36).truncatingRemainder(dividingBy: 1)
            let drop = CGRect(
              x: box.midX + CGFloat(i - 1) * 5 - progress * 1.4, y: box.maxY - 7 + progress * 6,
              width: 1.25, height: 2.4)
            layer.fill(
              Path(ellipseIn: drop), with: .color(.cyan.opacity(0.75 * sin(progress * Double.pi))))
          }
        }
      case .sun:
        layer.translateBy(x: box.midX, y: box.midY)
        layer.rotate(by: .degrees(clock.truncatingRemainder(dividingBy: 40) * 9))
        layer.translateBy(x: -box.midX, y: -box.midY)
      default: break
      }
    }
    layer.draw(run)
  }
  var animatableData: Double {
    get { time }
    set { time = newValue }
  }
  func draw(layout: Text.Layout, in context: inout GraphicsContext) {
    let runs = layout.flatMap { $0 }
    var counts = [Int: Int]()
    var indices = [Int: Int]()
    for run in runs { counts[run[PhraseIndex.self]?.value ?? 0, default: 0] += run.count }
    for run in runs {
      let key = run[PhraseIndex.self]?.value ?? 0
      let phase = (time - Double(key) * 0.58) / 0.418
      if phase >= 1 {
        drawHighlight(run, in: &context)
        continue
      }
      if phase <= 0 { continue }
      for glyph in run {
        let start =
          0.56 * Double(indices[key, default: 0]) / Double(max(1, counts[key, default: 1] - 1))
        indices[key, default: 0] += 1
        let t = min(1, max(0, (phase - start) / 0.44))
        guard t > 0 else { continue }
        let f = t * t * (3 - 2 * t)
        var copy = context
        copy.opacity = f
        copy.translateBy(x: 0, y: 3 * (1 - f))
        if f < 1 { copy.addFilter(.blur(radius: 5 * (1 - f))) }
        copy.draw(glyph)
      }
    }
  }
}

extension View {
  fileprivate func reveal(_ shown: Bool, _ order: Int, _ reduced: Bool) -> some View {
    opacity(shown ? 1 : 0).offset(y: shown || reduced ? 0 : 18)
      .animation(reduced ? nil : .smooth(duration: 0.36).delay(Double(order) * 0.055), value: shown)
      .allowsHitTesting(shown).accessibilityHidden(!shown)
  }
}

private enum TripPhase { case before, during, after }
private enum PlanPanel { case ideas, money }

extension TripWeatherCondition {
  fileprivate func emoji(day: Bool) -> String {
    switch self {
    case .clear: day ? "☀️" : "🌙"
    case .partlyCloudy: day ? "🌤️" : "☁️"
    case .cloudy: "☁️"
    case .haze, .fog: "🌫️"
    case .windy: "💨"
    case .rain, .drizzle: "🌧️"
    case .snow, .sleet: "❄️"
    case .thunder: "⛈️"
    }
  }
}

private struct StopDetails: View {
  @Binding var trip: Trip
  @Binding var profile: Profile
  let stop: Stop
  @Environment(\.dismiss) private var dismiss
  @ViewState private var editing = false
  @ViewState private var deleting = false
  var body: some View {
    NavigationStack {
      if let item = trip.items.first(where: { $0.id == stop.id }) {
        ScrollView {
          VStack(alignment: .leading, spacing: 22) {
            VStack(alignment: .leading, spacing: 0) {
              VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 8) {
                  Glyph(item.kind, 25)
                  Text(Wording.kind(item.kind).uppercased()).font(.custom("Tupa-Strong", size: 12)).tracking(1)
                    .foregroundStyle(.secondary)
                  Spacer()
                  HStack(spacing: 5) {
                    ActionLine(item.status.lowercased() == "booked" ? "check" : "flag", 16)
                    Text(Wording.status(item.status)).font(.custom("Tupa-Strong", size: 13))
                  }.padding(.horizontal, 11).padding(.vertical, 6).background(
                    .primary.opacity(0.06), in: .capsule)
                }
                Text(item.title).font(.custom("Tupa-Display", size: 32)).tracking(-0.6).fixedSize(
                  horizontal: false, vertical: true)
              }
              LandmarkArtwork(stop: item)
            }
            VStack(alignment: .leading, spacing: 15) {
              HStack(spacing: 14) {
                ActionLine("calendar", 23).foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 3) {
                  Text(trip.local(item.date, day: true)).font(.custom("Tupa-Strong", size: 17))
                  Text(timeRange(item)).font(.custom("Tupa-Text", size: 15)).foregroundStyle(
                    .secondary)
                }
                Spacer()
              }
              if !item.location.isEmpty {
                Divider()
                HStack(spacing: 14) {
                  ActionLine("pin", 23).foregroundStyle(.secondary)
                  Text(Destination.compact(item.location)).font(.custom("Tupa-Text", size: 16))
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                  Spacer(minLength: 0)
                  if item.hasPlace { DirectionsButton(stop: item, profile: $profile, inline: true) }
                }
                if item.hasPlace { RideButtons(stop: item, trip: trip).padding(.leading, 37) }
              }
              if item.isTravel, item.carrier != nil || item.number != nil || item.seat != nil {
                Divider()
                HStack(spacing: 14) {
                  Glyph(item.kind, 23)
                  VStack(alignment: .leading, spacing: 3) {
                    if let number = item.number {
                      Text(number).font(.custom("Tupa-Strong", size: 17)).textSelection(.enabled)
                    }
                    let detail = [item.number == nil ? nil : item.carrier, item.seat.map {
                      String(localized: "Seat \($0)")
                    }].compactMap { $0 }
                    if let carrier = item.number == nil ? item.carrier : nil {
                      Text(carrier).font(.custom("Tupa-Strong", size: 17))
                    }
                    if !detail.isEmpty {
                      Text(detail.joined(separator: " · ")).font(.custom("Tupa-Text", size: 15))
                        .foregroundStyle(.secondary)
                    }
                  }
                  Spacer()
                }
              }
              if let room = item.room ?? item.provider {
                Divider()
                HStack(spacing: 14) {
                  ActionLine(item.room == nil ? "receipt" : "home", 23).foregroundStyle(.secondary)
                  VStack(alignment: .leading, spacing: 3) {
                    Text(room).font(.custom("Tupa-Strong", size: 17))
                    if item.room != nil, let provider = item.provider {
                      Text(provider).font(.custom("Tupa-Text", size: 15)).foregroundStyle(.secondary)
                    }
                  }
                  Spacer()
                }
              }
              if let price = item.price {
                Divider()
                HStack(spacing: 14) {
                  ActionLine("coin", 23).foregroundStyle(.secondary)
                  VStack(alignment: .leading, spacing: 3) {
                    Text("Price").font(.custom("Tupa-Text", size: 13)).foregroundStyle(.secondary)
                    Text(price.formatted(.currency(code: item.priceCurrency ?? trip.currency)))
                      .font(.custom("Tupa-Strong", size: 17)).monospacedDigit()
                  }
                  Spacer()
                  if recorded(item) {
                    Text("In expenses").font(.custom("Tupa-Text", size: 14)).foregroundStyle(
                      .secondary)
                  } else {
                    Button("Add to expenses") { addExpense(item) }
                      .font(.custom("Tupa-Strong", size: 14)).buttonStyle(.glass)
                  }
                }
              }
              if let ref = item.confirmation, !ref.isEmpty {
                Divider()
                HStack(spacing: 14) {
                  ActionLine("ticket", 23).foregroundStyle(.secondary)
                  VStack(alignment: .leading, spacing: 3) {
                    Text("Confirmation").font(.custom("Tupa-Text", size: 13)).foregroundStyle(
                      .secondary)
                    Text(ref).font(.custom("Tupa-Strong", size: 17)).textSelection(.enabled)
                  }
                  Spacer()
                  Button {
                    UIPasteboard.general.string = ref
                  } label: {
                    ActionLine("copy").frame(width: 44, height: 44)
                  }.accessibilityLabel("Copy confirmation")
                }
              }
            }.padding(18).glassEffect(.regular, in: .rect(cornerRadius: 24))
            if let link = item.link.flatMap(URL.init(string:)), link.scheme?.hasPrefix("http") == true {
              Link(destination: link) {
                HStack(spacing: 9) {
                  ActionLine("share", 18)
                  Text("Open booking").font(.custom("Tupa-Strong", size: 16))
                }.frame(maxWidth: .infinity, minHeight: 36)
              }.buttonStyle(.glass)
            }
            if !item.notes.isEmpty {
              VStack(alignment: .leading, spacing: 6) {
                Text("NOTES").font(.custom("Tupa-Strong", size: 11)).tracking(1.2).foregroundStyle(
                  .secondary)
                Text(item.notes).font(.custom("Tupa-Text", size: 17)).lineSpacing(3).textSelection(
                  .enabled)
              }.padding(.horizontal, 6)
            }
          }.padding(.horizontal, 20).padding(.vertical, 8)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) {
            Button {
              dismiss()
            } label: {
              ActionLine("close")
            }.accessibilityLabel("Close")
          }
          ToolbarItemGroup(placement: .topBarTrailing) {
            Button {
              editing = true
            } label: {
              ActionLine("edit")
            }.accessibilityLabel("Edit")
            Menu {
              Menu("Move to day", systemImage: "calendar.badge.clock") {
                ForEach(
                  0..<min(120, max(1, 1 + trip.daysTo(trip.end, from: trip.start))), id: \.self
                ) { i in
                  if let day = trip.calendar.date(byAdding: .day, value: i, to: trip.start) {
                    Button(trip.local(day, day: true)) {
                      guard let index = trip.items.firstIndex(where: { $0.id == item.id }) else {
                        return
                      }
                      let delta = trip.daysTo(day, from: item.date)
                      trip.items[index].date =
                        trip.calendar.date(byAdding: .day, value: delta, to: item.date) ?? item.date
                      if let end = item.end {
                        trip.items[index].end = trip.calendar.date(
                          byAdding: .day, value: delta, to: end)
                      }
                      dismiss()
                    }
                  }
                }
              }
              Button("Move to ideas", systemImage: "lightbulb") {
                trip.ideas.append(item)
                trip.items.removeAll { $0.id == item.id }
                dismiss()
              }
              Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
            } label: {
              ActionLine("more")
            }.accessibilityLabel("More actions")
          }
        }
        .presentationDetents([.fraction(0.62), .large])
        .sheet(isPresented: $editing) { CaptureView(trip: $trip, initial: item).sheetStyle() }
        .onChange(of: trip.items.contains { $0.id == stop.id }) { _, still in
          if !still { dismiss() }
        }
        .confirmationDialog("Delete this stop?", isPresented: $deleting) {
          Button("Delete", role: .destructive) {
            trip.items.removeAll { $0.id == item.id }
            dismiss()
          }
        }
      }
    }
  }
  private func recorded(_ item: Stop) -> Bool {
    trip.expenses.contains {
      $0.title == item.title && $0.amount == item.price
        && $0.currency == (item.priceCurrency ?? trip.currency)
    }
  }
  private func addExpense(_ item: Stop) {
    guard let price = item.price, let payer = trip.travelers.first(where: {
      $0.name == profile.name
    })?.id ?? trip.travelers.first?.id else { return }
    trip.expenses.append(
      Expense(
        title: item.title, amount: price, payer: payer, participants: trip.travelers.map(\.id),
        date: min(item.date, Date()), currency: item.priceCurrency ?? trip.currency,
        settlement: false))
  }
  private func timeRange(_ item: Stop) -> String {
    let start = trip.local(item.date)
    guard let end = item.end else { return start }
    if trip.calendar.isDate(item.date, inSameDayAs: end) { return "\(start) – \(trip.local(end))" }
    return "\(start) – \(trip.local(end,day:true)), \(trip.local(end))"
  }
}
