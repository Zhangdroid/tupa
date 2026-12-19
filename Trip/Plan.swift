import MapKit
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
  @ViewState private var dayToAdd: Date?
  @ViewState private var cards = false
  @Environment(\.dismiss) private var dismiss

  var body: some View {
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
      itinerary.scaleEffect(panel == nil || reduceMotion ? 1 : 0.975).offset(
        y: panel == nil || reduceMotion ? 0 : -20
      ).opacity(panel == nil ? 1 : 0).allowsHitTesting(panel == nil).accessibilityHidden(
        panel != nil)
      if let panel {
        Group {
          switch panel {
          case .ideas: IdeasView(trip: $trip)
          case .money: MoneyView(trip: $trip)
          }
        }.environment(\.colorScheme, .dark)
          .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : 22)))
      }
    }
    .animation(reduceMotion ? nil : .smooth(duration: 0.38), value: panel)
    .navigationBarBackButtonHidden(panel != nil)
    .navigationBarTitleDisplayMode(.inline)
    .toolbarBackground(.hidden, for: .navigationBar)
    .toolbarColorScheme(.dark, for: .navigationBar)
    .toolbar {
      if panel != nil {
        ToolbarItem(placement: .topBarLeading) {
          Button("Back", systemImage: "chevron.left") { panel = nil }
        }
      }
      ToolbarItem(placement: .topBarTrailing) {
        Button {
          editing = true
        } label: {
          ActionLine("edit", 22)
        }.accessibilityLabel("Edit trip")
      }
      ToolbarItem(placement: .topBarTrailing) {
        Button {
          showingPeople = true
        } label: {
          if trip.travelers.isEmpty {
            Image(systemName: "person.2")
          } else {
            TravelerStack(people: trip.travelers)
          }
        }.accessibilityLabel("People")
      }.sharedBackgroundVisibility(.hidden)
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
    .sheet(isPresented: $fullMap) {
      NavigationStack {
        TripMap(stops: placed, expanded: true).navigationTitle(trip.city)
          .navigationBarTitleDisplayMode(.inline)
          .toolbar { Button("Done") { fullMap = false } }
      }
    }
    .task(
      id: "\(trip.latitude ?? 0)/\(trip.longitude ?? 0)/\(trip.timeZone)/\(scenePhase == .active)"
    ) {
      if scenePhase == .active { await weather.load(for: trip) }
    }
    .task {
      guard !entered else { return }

      withAnimation(reduceMotion ? nil : .smooth(duration: 0.36)) { entered = true }
      if reduceMotion {
        elapsed = 4
        cards = true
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
        .presentationDetents([.fraction(0.82), .large]).sheetStyle()
    }
    .sheet(isPresented: $showingPeople) { PeopleView(trip: $trip).sheetStyle() }
    .overlay(alignment: .bottomTrailing) {
      if panel != .money {
        Button {
          capture = true
        } label: {
          ActionLine("plus", 34).frame(width: 52, height: 52)
        }.buttonStyle(.glassProminent).buttonBorderShape(.circle).controlSize(.small)
          .accessibilityLabel("Add to this trip")
          .padding(.trailing, 16).padding(.bottom, 4).reveal(cards, 2, reduceMotion)
      }
    }
  }

  private var placed: [Stop] { stops.filter { $0.latitude != nil && $0.longitude != nil } }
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
                onDay: { show($0, reader) }, onMoney: { panel = .money }, onAdd: { capture = true }
              )
              .reveal(cards, 0, reduceMotion)
            }
            if !placed.isEmpty {
              Button {
                fullMap = true
              } label: {
                TripMap(stops: placed, expanded: false).allowsHitTesting(false)
                  .frame(height: (geo.size.width - 32) * 0.59).clipShape(.rect(cornerRadius: 28))
              }.buttonStyle(.plain).accessibilityLabel("Open trip map").reveal(
                cards, 1, reduceMotion)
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
            TripLinks(trip: trip, onIdeas: { panel = .ideas }, onMoney: { panel = .money }).reveal(
              cards, 4, reduceMotion)
            if let url = weather.attribution,
              (weather.current != nil && phase != .after)
                || dates.contains(where: { forecast($0) != nil })
            {
              Link(destination: url) {
                HStack(spacing: 6) {
                  Text(" Weather").font(.system(size: 13, weight: .medium))
                  Text("Data sources").font(.custom("Tupa-Text", size: 13))
                  Image(systemName: "arrow.up.right").font(.caption2)
                }
                .foregroundStyle(.white.opacity(0.86)).frame(minHeight: 44)
              }.accessibilityLabel("Apple Weather data sources").reveal(cards, 4, reduceMotion)
            }
            if let credit = trip.unsplash {
              HStack(spacing: 3) {
                Text("Photo by")
                Link(credit.author, destination: credit.profile)
                Text("on")
                Link("Unsplash", destination: credit.page)
              }
              .font(.custom("Tupa-Text", size: 10)).foregroundStyle(.white.opacity(0.72)).tint(
                .white.opacity(0.75))
            }
          }.padding(.horizontal, 16).padding(.bottom, 108).frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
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
        .overlay(alignment: .topLeading) { movingTitle(geo.size.width, baseline) }
      }
    }.environment(\.timeZone, calendar.timeZone)
  }

  private func show(_ date: Date, _ reader: ScrollViewProxy) {
    withAnimation(reduceMotion ? nil : .smooth) {
      reader.scrollTo(calendar.startOfDay(for: date), anchor: .top)
    }
  }

  private func movingTitle(_ width: CGFloat, _ baseline: CGFloat) -> some View {
    let room = width - 64
    let size = TripTitle.pointSize(trip.title, width: room)
    let t = min(1, max(0, scroll / 72))
    let lift: CGFloat = entered || reduceMotion ? 1 : 0
    let compact = min(15 / size, max(0.24, (width - 247) / room))
    let scale = (1 - lift) + lift * ((22 / size) * (1 - t) + compact * t)
    let y = (baseline - 60) * (1 - lift) + lift * (22 - 80 * t - min(0, scroll))
    return VStack(alignment: .leading, spacing: 4) {
      Text(trip.dateLine).textCase(.uppercase).tracking(1).font(.custom("Tupa-Strong", size: 11))
        .lineLimit(1).opacity(1 - t)
      TripTitle(title: trip.title, width: room).scaleEffect(scale, anchor: .topLeading)
    }.frame(width: room, alignment: .leading)
      .offset(x: 32 + t * 34, y: y).foregroundStyle(.white).shadow(
        color: .black.opacity(0.35), radius: 4
      )
      .allowsHitTesting(false)
  }

  private var briefingLines: [String] {
    let place = trip.city.isEmpty ? trip.title : trip.city
    let hour = calendar.component(.hour, from: now)
    let hello =
      hour < 5
      ? "Late night" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"
    let sky =
      weather.current.map { $0.condition.emoji(day: $0.daylight) }
      ?? (hour < 6 || hour >= 19 ? "🌙" : "☀️")
    let conditions =
      weather.current.map {
        ": \(TripWeatherModel.temperature($0.temp)), \($0.condition.words.lowercased())"
      } ?? ""
    let time = trip.local(now)
    if trip.undated == true { return ["It’s \(time) in \(place)\(conditions) \(sky)."] }
    if phase == .after { return ["Welcome back from \(place)."] }
    if phase == .before {
      let count = trip.daysTo(trip.start, from: now)
      let nextFlight = stops.first { $0.kind == "Flight" && $0.date >= now }
      var lines = [
        count == 1 ? "You’re off to \(place) tomorrow!" : "\(place) is \(count) days away.",
        "It’s \(time) there\(conditions) \(sky).",
      ]
      if let nextFlight {
        lines.append("Your flight leaves at \(trip.local(nextFlight.date)) ✈️.")
      } else if let hotel = stops.first(where: { $0.kind == "Lodging" }) {
        lines.append("You’re staying at \(hotel.title) 🏨.")
      }
      return lines
    }
    var lines = ["\(hello) from \(place)! 👋", "It’s \(time)\(conditions) \(sky)."]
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
        lines.append("\(item.title) is on now.")
      } else if days == 0 {
        lines.append("Next up: \(item.title) at \(trip.local(item.date)).")
      } else if days == 1 {
        lines.append("Tomorrow: \(item.title).")
      } else {
        lines.append("Next up, on \(trip.local(item.date,day:true)): \(item.title).")
      }
      lines[lines.count - 1] += " \(icon)"
    } else {
      lines.append("Nothing else is planned today ✨.")
    }
    return lines
  }

  private var greetingBlock: some View {
    let lines = briefingLines
    let next = trip.next(at: now)
    let text = lines.enumerated().reduce(Text("")) { value, entry in
      let (i, line) = entry
      var part = AttributedString((i == 0 ? "" : " ") + line)
      part.foregroundColor = .white.opacity(0.67)
      for emoji in line
      where emoji.unicodeScalars.contains(where: {
        $0.properties.isEmojiPresentation || $0.value == 0xfe0f
      }) {
        if let range = part.range(of: String(emoji)) { part[range].foregroundColor = .white }
      }
      for word in [
        trip.city.isEmpty ? trip.title : trip.city, trip.local(now),
        weather.current.map { TripWeatherModel.temperature($0.temp) } ?? "", next?.title ?? "",
        next.map { trip.local($0.date) } ?? "",
      ] where !word.isEmpty {
        if let range = part.range(of: word) {
          part[range].foregroundColor = .white
          if word == next?.title {
            part[range].link = URL(string: "tupa-day://next")
            part[range].underlineStyle = Text.LineStyle(pattern: .dash, color: .white.opacity(0.72))
          }
        }
      }
      return Text("\(value)\(Text(part).customAttribute(PhraseIndex(value:i)))")
    }
    return text.font(.custom("Tupa-Display", size: lines.joined().count > 95 ? 22 : 24))
      .tracking(-0.35).lineSpacing(2).tint(.white)
      .textRenderer(PhraseFocus(time: elapsed)).fixedSize(horizontal: false, vertical: true)
      .shadow(color: .black.opacity(0.30), radius: 4, y: 1)
  }
}

private struct PhraseIndex: TextAttribute { let value: Int }
private struct PhraseFocus: TextRenderer {
  var time: Double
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
        context.draw(run)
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

private struct TripMap: View {
  let stops: [Stop]
  let expanded: Bool
  var body: some View {
    Map(interactionModes: expanded ? .all : []) {
      ForEach(stops) { stop in
        if let lat = stop.latitude, let lng = stop.longitude {
          Marker(stop.title, coordinate: CLLocationCoordinate2D(latitude: lat, longitude: lng))
            .tint(.indigo)
        }
      }
    }.mapStyle(.standard(pointsOfInterest: .excludingAll))
      .overlay(alignment: .bottomLeading) {
        if !expanded {
          Label("\(stops.count) places", systemImage: "mappin").font(
            .custom("Tupa-Strong", size: 13)
          ).padding(10).glassEffect().padding(.leading, 12).padding(.bottom, 26)
        }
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
        List {
          Section {
            HStack(spacing: 12) {
              Glyph(item.kind, 28)
              Text(item.title).font(.custom("Tupa-Display", size: 25))
            }
            Label(item.status, systemImage: "checkmark.circle")
            Label(
              item.date.formatted(
                Date.FormatStyle(
                  date: .abbreviated, time: .shortened, timeZone: trip.calendar.timeZone)),
              systemImage: "calendar")
            if let end = item.end {
              Label(
                end.formatted(
                  Date.FormatStyle(
                    date: .abbreviated, time: .shortened, timeZone: trip.calendar.timeZone)),
                systemImage: "clock")
            }
            if !item.location.isEmpty {
              HStack {
                Label(item.location, systemImage: "mappin")
                Spacer()
                if item.hasPlace { DirectionsButton(stop: item, profile: $profile) }
              }
            }
            if let ref = item.confirmation {
              Label(ref, systemImage: "ticket").textSelection(.enabled)
            }
            if !item.notes.isEmpty { Text(item.notes).textSelection(.enabled) }
          }
          Section {
            Menu("Move to day", systemImage: "calendar.badge.clock") {
              ForEach(0..<min(120, max(1, 1 + trip.daysTo(trip.end, from: trip.start))), id: \.self)
              { i in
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
          }
        }.scrollContentBackground(.hidden).navigationTitle(item.kind).navigationBarTitleDisplayMode(
          .inline
        )
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } }
          ToolbarItem(placement: .primaryAction) { Button("Edit") { editing = true } }
        }
        .sheet(isPresented: $editing) { CaptureView(trip: $trip, initial: item).sheetStyle() }
        .confirmationDialog("Delete this stop?", isPresented: $deleting) {
          Button("Delete", role: .destructive) {
            trip.items.removeAll { $0.id == item.id }
            dismiss()
          }
        }
      }
    }
  }
}
