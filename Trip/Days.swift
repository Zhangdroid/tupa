import SwiftUI

/// One local-calendar day in the trip itinerary. Past days start folded, while
/// current and future days keep their plans visible.
struct DaySection: View {
  @Binding var trip: Trip
  @Binding var profile: Profile
  let day: Date
  /// Zero based, matching the day position in the trip.
  let index: Int
  var forecast: TripForecastDay?
  let onSelect: (Stop) -> Void
  let onAdd: () -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.tripNow) private var now
  @ViewState private var expanded = false
  @ViewState private var didSetInitialState = false

  private var calendar: Calendar { trip.calendar }
  private var localToday: Date { calendar.startOfDay(for: now) }
  private var dateKey: Date { calendar.startOfDay(for: day) }
  private var isPast: Bool { trip.isActive(now) && dateKey < localToday }
  private var isToday: Bool { calendar.isDate(day, inSameDayAs: now) }
  private var stops: [Stop] {
    trip.items.filter { calendar.isDate($0.date, inSameDayAs: day) }.sorted { $0.date < $1.date }
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      header
      if !isPast || expanded {
        Rectangle()
          .fill(.primary.opacity(0.08))
          .frame(height: 0.5)
          .padding(.top, 13)
        dayContents
          .padding(.top, 8)
          .transition(reduceMotion ? .identity : .opacity.combined(with: .move(edge: .top)))
          .accessibilityHidden(isPast && !expanded)
          .allowsHitTesting(!isPast || expanded)
      }
    }
    .padding(16)
    .background {
      ZStack {

        if let forecast {
          DaySkyArt(
            condition: forecast.condition,
            seed: calendar.ordinality(of: .day, in: .era, for: day) ?? index
          )
          .clipShape(RoundedRectangle(cornerRadius: 27, style: .continuous))
          .allowsHitTesting(false)
        }
      }
    }
    .skySurface()
    .clipShape(RoundedRectangle(cornerRadius: 27, style: .continuous))
    .onAppear {
      guard !didSetInitialState else { return }
      didSetInitialState = true
      expanded = !isPast
    }
    .onChange(of: dateKey) { _, _ in
      if !isPast { expanded = true }
    }
  }

  @ViewBuilder private var header: some View {
    let summary =
      stops.isEmpty ? String(localized: "No plans") : String(localized: "\(stops.count) plans")
    if isPast {
      Button(action: toggle) {
        headerContents(summary: summary)
          .contentShape(Rectangle())
          .frame(minHeight: 44)
          .opacity(0.96)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(
        "\(trip.local(day,day:true)), \(summary)"
      )
      .accessibilityValue(expanded ? "Expanded" : "Collapsed")
      .accessibilityHint("Show or hide this day's plans")
    } else {
      headerContents(summary: summary)
        .frame(minHeight: 44)
    }
  }

  private func headerContents(summary: String) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack(alignment: .center, spacing: 8) {
        Text(isToday ? "TODAY · DAY \(index + 1)" : "DAY \(index + 1)")
          .font(.custom("Tupa-Strong", size: 11))
          .tracking(1.3)
          .foregroundStyle(
            isToday ? Color(red: 1, green: 0.86, blue: 0.65) : Color.white.opacity(0.68))
        Spacer(minLength: 4)
        if let forecast {
          HStack(spacing: 5) {
            Image(systemName: forecast.condition.symbol)
              .symbolRenderingMode(.palette)
              .foregroundStyle(weatherTint(forecast.condition), .secondary)
            Text(
              "\(TripWeatherModel.temperature(forecast.high)) / \(TripWeatherModel.temperature(forecast.low))"
            )
            .monospacedDigit()
          }
          .font(.custom("Tupa-Text", size: 11))
          .foregroundStyle(.white.opacity(0.65)).opacity(0.88)
          .accessibilityLabel(
            "\(forecast.condition.words), high \(TripWeatherModel.temperature(forecast.high)), low \(TripWeatherModel.temperature(forecast.low))"
          )
        } else if isPast {
          Text(summary).font(.caption).foregroundStyle(.secondary)
        }
      }
      HStack(spacing: 8) {
        Text(trip.local(day, day: true))
          .font(.custom("Tupa-Display", size: 22))
          .foregroundStyle(.primary)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        Spacer(minLength: 4)
        if !isPast, !stops.isEmpty {
          Text(summary).font(.caption).foregroundStyle(.secondary)
        }
        if isPast {
          Image(systemName: "chevron.down")
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(.tertiary)
            .rotationEffect(.degrees(expanded ? 0 : -90))
            .padding(.leading, 2)
        }
      }
    }
  }

  private var dayContents: some View {
    VStack(alignment: .leading, spacing: 4) {
      if stops.isEmpty {
        AddPlanButton(action: onAdd)
          .accessibilityHint("Add a place or activity to this day")
      } else {
        ForEach(Array(stops.enumerated()), id: \.element.id) { row, stop in
          if isRoute(stop) {
            RouteStopCard(stop: stop, trip: trip, profile: $profile, onSelect: { onSelect(stop) })
              .padding(.vertical, 5)
          } else {
            stopRow(stop, row: row)
          }
        }
      }
    }
  }

  private func stopRow(_ stop: Stop, row: Int) -> some View {
    let current = isCurrent(stop)
    let connectedAbove = row > 0 && !isRoute(stops[row - 1])
    let connectedBelow = row + 1 < stops.count && !isRoute(stops[row + 1])
    return HStack(alignment: .top, spacing: 8) {
      Color.clear.frame(width: 13)
        .overlay {
          Canvas { context, size in
            let gap: CGFloat = current ? 10 : 6
            var path = Path()
            if connectedAbove {
              path.move(to: CGPoint(x: size.width / 2, y: 0))
              path.addLine(to: CGPoint(x: size.width / 2, y: 15 - gap))
            }
            if connectedBelow {
              path.move(to: CGPoint(x: size.width / 2, y: 15 + gap))
              path.addLine(to: CGPoint(x: size.width / 2, y: size.height))
            }
            context.stroke(path, with: .color(.white.opacity(0.27)), lineWidth: 0.85)
          }.padding(.vertical, -2)
        }
        .overlay(alignment: .top) {
          ZStack {
            Circle().fill(.white.opacity(current ? 1 : 0.58)).frame(width: 6, height: 6)
            if current {
              Circle().stroke(.white.opacity(0.5), lineWidth: 1).frame(width: 13, height: 13)
            }
          }.frame(width: 13, height: 16).padding(.top, 7)
        }.accessibilityHidden(true)
      HStack(alignment: .top, spacing: 8) {
        Button {
          onSelect(stop)
        } label: {
          HStack(alignment: .top, spacing: 9) {
            LandmarkArtwork(stop: stop, iconSize: 21)
            VStack(alignment: .leading, spacing: 3) {
              Text(timeLine(stop)).font(.custom("Tupa-Strong", size: 12)).monospacedDigit()
                .foregroundStyle(.primary.opacity(current ? 1 : 0.62)).lineLimit(1)
              HStack(spacing: 5) {
                Text(stop.title).font(.custom("Tupa-Strong", size: 16)).foregroundStyle(
                  .primary
                ).lineLimit(2)
                if stop.status.lowercased() == "booked" {
                  Image(systemName: "checkmark.circle.fill").font(.system(size: 11))
                    .foregroundStyle(.secondary)
                }
              }
              if !stop.location.isEmpty {
                Text(Destination.cardAddress(stop.location)).font(.custom("Tupa-Text", size: 13))
                  .foregroundStyle(.secondary)
                  .lineLimit(2)
              }
              if let people = trip.people(stop) { WhoLine(people: people) }
            }
            Spacer(minLength: 0)
          }
          .padding(.top, 7).padding(.bottom, 12).frame(minHeight: 44)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(
          [
            current ? String(localized: "Happening now") : "", stop.title,
            stop.location, trip.local(stop.date),
          ].filter { !$0.isEmpty }.joined(
            separator: ", ")
        )
        .contextMenu {
          Button("Edit plan", systemImage: "pencil") { onSelect(stop) }
        }
        if stop.hasPlace { DirectionsButton(stop: stop, profile: $profile) }
      }
    }
  }

  private func toggle() {
    withAnimation(reduceMotion ? nil : .smooth(duration: expanded ? 0.36 : 0.58)) {
      expanded.toggle()
    }
  }

  /// "9:30 AM", or "3:00 PM – 11:00 AM" for a stay, above the title.
  private func timeLine(_ stop: Stop) -> String {
    guard let end = stop.end, end > stop.date else { return trip.local(stop.date) }
    if trip.calendar.isDate(stop.date, inSameDayAs: end) {
      return "\(trip.local(stop.date)) – \(trip.local(end))"
    }
    return trip.local(stop.date)
  }

  private func isCurrent(_ stop: Stop) -> Bool {
    guard isToday else { return false }
    if let end = stop.end { return stop.date <= now && end > now }
    return stop.date <= now && stop.date.addingTimeInterval(60 * 60) > now
  }

  private func isRoute(_ stop: Stop) -> Bool {
    let kind = stop.kind.lowercased()
    return kind == "flight" || kind == "transport"
  }
}

/// Who a plan is for, when it is not everyone.
struct WhoLine: View {
  let people: [Traveler]
  var names = true
  var body: some View {
    HStack(spacing: 5) {
      HStack(spacing: -6) {
        ForEach(people.prefix(4)) { person in
          PersonAvatar(name: person.name, emoji: person.emoji, photo: person.photo, size: 20)
        }
      }
      if names {
        Text(people.map(\.name).formatted(.list(type: .and)))
          .font(.custom("Tupa-Text", size: 13)).foregroundStyle(.secondary).lineLimit(1)
      }
    }.accessibilityElement(children: .ignore)
      .accessibilityLabel(people.map(\.name).formatted(.list(type: .and)))
  }
}

private struct RouteStopCard: View {
  let stop: Stop
  let trip: Trip
  @Binding var profile: Profile
  let onSelect: () -> Void
  @Environment(\.accessibilityReduceMotion) private var reduce
  private var flight: Bool { stop.kind.lowercased() == "flight" }
  private var ends: [String] {
    let parts = stop.location.components(separatedBy: " → ")
    if parts.count == 2 { return parts }
    return [stop.title, stop.location.isEmpty ? "—" : stop.location]
  }
  var body: some View {
    Button(action: onSelect) {
      VStack(spacing: 0) {
        HStack(spacing: 5) {
          endpoint(ends[0], stop.date, false)
          RouteTrack(flight: flight).frame(width: 82, height: 56).accessibilityHidden(true)
          endpoint(ends[1], stop.end, true)
        }.padding(.horizontal, 15).padding(.vertical, 21)
          .background {
            RouteSky(
              flight: flight,
              from: Sky(hour: trip.calendar.component(.hour, from: stop.date)),
              to: Sky(hour: trip.calendar.component(.hour, from: stop.end ?? stop.date))
            )
          }.clipped()
        HStack(spacing: 9) {
          Glyph(stop.kind, 20)
          Text(stop.travelLine ?? stop.title).font(.custom("Tupa-Strong", size: 13))
            .lineLimit(2)
          Spacer(minLength: 0)
          if let people = trip.people(stop) { WhoLine(people: people, names: false) }
          if stop.status.lowercased() == "booked" {
            ActionLine("check", 16).accessibilityLabel("Booked")
          }
          ActionLine("chevron", 15).opacity(0.65)
        }.padding(.horizontal, 14).padding(.vertical, 11).background(.white.opacity(0.08))
      }.foregroundStyle(.white).clipShape(.rect(cornerRadius: 20))
    }.buttonStyle(.plain)
  }
  private func endpoint(_ label: String, _ time: Date?, _ right: Bool) -> some View {
    VStack(alignment: right ? .trailing : .leading, spacing: 4) {
      Text(label).font(.custom("Tupa-Display", size: flight ? 32 : 20)).lineLimit(flight ? 1 : 2)
        .minimumScaleFactor(0.58)
      if let time {
        Text(trip.local(time)).font(.custom("Tupa-Strong", size: 14)).monospacedDigit()
      }
    }.multilineTextAlignment(right ? .trailing : .leading).frame(
      maxWidth: .infinity, alignment: right ? .trailing : .leading
    )
    .shadow(color: .black.opacity(0.26), radius: 3, y: 1)
  }
}

private struct RouteSky: View {
  let flight: Bool
  let from: Sky
  let to: Sky
  var body: some View {
    ZStack {
      from.gradient
      to.gradient.mask(
        LinearGradient(
          colors: [.clear, .white], startPoint: UnitPoint(x: 0.22, y: 0.5),
          endPoint: UnitPoint(x: 0.78, y: 0.5)))
      RadialGradient(
        colors: [.orange.opacity(0.40), .clear], center: .bottomLeading, startRadius: 0,
        endRadius: 145)
      RadialGradient(
        colors: [.white.opacity(0.30), .clear], center: .topTrailing, startRadius: 0, endRadius: 112
      )
      Canvas { ctx, s in
        // Two ridgelines share the horizon, with a soft inversion layer for flights.
        for layer in 0...1 {
          let w = s.width
          let h = s.height
          let base = h * (layer == 0 ? 0.68 : 0.81)
          var ridge = Path()
          ridge.move(to: CGPoint(x: 0, y: base))
          for i in 1...48 {
            let f = CGFloat(i) / 48
            let a = f * 12 + CGFloat(layer) * 4
            let y = base + 9 * sin(a) + 5 * cos(a * 2.4) + (flight ? 0 : 4 * sin(a * 7))
            ridge.addLine(to: CGPoint(x: w * f, y: y))
          }
          ridge.addLine(to: CGPoint(x: w, y: h))
          ridge.addLine(to: CGPoint(x: 0, y: h))
          ridge.closeSubpath()
          ctx.fill(ridge, with: .color(.indigo.opacity(layer == 0 ? 0.22 : 0.42)))
        }
        if flight {
          for i in 0..<6 {
            let x = s.width * CGFloat((i * 31 + 8) % 100) / 100
            let y = s.height * CGFloat(66 + (i * 13) % 31) / 100
            for j in -2...2 {
              let r = CGFloat(19 - abs(j) * 5)
              let rect = CGRect(
                x: x + CGFloat(j) * 14 - r, y: y - r * 0.64, width: 2 * r, height: r * 1.45)
              ctx.fill(Path(ellipseIn: rect), with: .color(.white.opacity(0.085)))
            }
          }
        }
        if to == .night || from == .night {
          for i in 1...23 {
            let u = CGFloat((i * 37) % 101) / 101
            if (u > 0.5 ? to : from) == .night {
              ctx.fill(
                Path(
                  ellipseIn: CGRect(
                    x: s.width * u, y: CGFloat((i * 23) % 57), width: 1.5, height: 1.5)),
                with: .color(.white.opacity(0.68)))
            }
          }
        }
      }
      LinearGradient(
        colors: [.clear, .black.opacity(0.18), .black.opacity(0.4)], startPoint: .top,
        endPoint: .bottom)
    }
  }
}

private struct RouteTrack: View {
  let flight: Bool
  @Environment(\.accessibilityReduceMotion) private var reduce
  @ViewState private var progress: CGFloat = 0
  var body: some View {
    let t = reduce ? 0 : progress
    let center = CGPoint(x: 41 + t * 17, y: 18.5 + t * t * 3.70)
    ZStack(alignment: .topLeading) {
      Canvas { ctx, size in
        var visible = Path(CGRect(origin: .zero, size: size))
        visible.addEllipse(in: CGRect(x: center.x - 18, y: center.y - 18, width: 36, height: 36))
        ctx.clip(to: visible, style: FillStyle(eoFill: true))
        var route = Path()
        route.move(to: CGPoint(x: 3, y: 37))
        route.addQuadCurve(to: CGPoint(x: 79, y: 37), control: CGPoint(x: 41, y: 0))
        ctx.stroke(
          route, with: .color(.white.opacity(0.63)),
          style: StrokeStyle(lineWidth: 1.1, lineCap: .round, dash: [1.5, 3.5]))
        for x: CGFloat in [3, 79] {
          ctx.fill(
            Path(ellipseIn: CGRect(x: x - 2.2, y: 34.8, width: 4.4, height: 4.4)),
            with: .color(.white.opacity(0.87)))
        }
      }
      Image(systemName: flight ? "airplane" : "tram.fill")
        .font(.system(size: flight ? 17 : 15, weight: .medium))
        .rotationEffect(.degrees(flight ? Double(t) * 23 : 0))
        .frame(width: 32, height: 32)
        .glassEffect(.regular.tint(.black.opacity(0.12)), in: .circle)
        .position(center)
    }
    .onGeometryChange(for: CGFloat.self) { geo in
      let bounds = geo.bounds(of: .scrollView) ?? CGRect(x: 0, y: 0, width: 390, height: 780)
      let mid = geo.frame(in: .scrollView).midY
      return min(1, max(-1, (bounds.height / 2 - mid) / max(1, bounds.height * 0.42)))
    } action: { next in
      if !reduce { progress = next }
    }
  }
}

private struct DaySkyArt: View {
  let condition: TripWeatherCondition
  let seed: Int
  @Environment(\.accessibilityReduceMotion) private var reduce
  @Environment(\.scenePhase) private var phase
  @ObservedObject private var tilt = Tilt.shared
  @ViewState private var owner = UUID()
  @ViewState private var visible = false

  private var active: Bool { visible && !reduce && phase == .active }
  // Stable across redraws and uncorrelated for adjacent dates.
  private func variation(_ n: Int) -> Double {
    let v = sin(Double(seed) * 12.9898 + Double(n) * 78.233) * 43758.5453
    return v - floor(v)
  }

  var body: some View {
    Color.clear.overlay(alignment: .topTrailing) {
      TimelineView(.animation(minimumInterval: 1.0 / 24, paused: !active)) { tick in
        let time = reduce ? 0 : tick.date.timeIntervalSinceReferenceDate
        let point = reduce ? CGPoint.zero : tilt.point
        Canvas { ctx, size in
          paint(&ctx, size, time, point)
        }.frame(height: 140)
          .visualEffect { [reduce] view, geo in
            let drift = min(1, max(-1, (geo.frame(in: .global).midY - 390) / 380))
            return view.offset(y: reduce ? 0 : -drift * 9)
          }
      }
    }.onScrollVisibilityChange(threshold: 0.01) { visible = $0 }
      .onChange(of: active, initial: true) { _, on in tilt.listen(owner, active: on) }
      .onDisappear {
        visible = false
        tilt.listen(owner, active: false)
      }
      .accessibilityHidden(true)
  }

  private func paint(_ ctx: inout GraphicsContext, _ s: CGSize, _ t: Double, _ p: CGPoint) {
    let sun = condition == .clear || condition == .partlyCloudy
    let rain = [.rain, .thunder, .drizzle, .sleet, .snow].contains(condition)
    let phase = variation(2) * 6.28
    let center = CGPoint(
      x: s.width * (0.42 + 0.48 * variation(0)) + p.x * 9,
      y: -16 - variation(1) * 18 + 4 * sin(t * 0.35 + phase) + p.y * 7)
    func glow(_ c: CGPoint, _ radius: Double, _ color: Color, _ opacity: Double) {
      let rect = CGRect(x: c.x - radius, y: c.y - radius, width: radius * 2, height: radius * 2)
      ctx.fill(
        Path(ellipseIn: rect),
        with: .radialGradient(
          Gradient(stops: [
            .init(color: color.opacity(opacity), location: 0),
            .init(color: color.opacity(opacity * 0.38), location: 0.42),
            .init(color: color.opacity(0), location: 1),
          ]),
          center: c, startRadius: 0, endRadius: radius))
    }
    if sun {
      let warmth = Color(red: 1, green: 0.72 + variation(4) * 0.17, blue: 0.47)
      let shift = sin(t * 0.34 + phase)
      glow(center, 148 + shift * 6, warmth, 0.29)
      glow(center, 72, .white, 0.24)
      let direction = 0.16 + variation(7) * 0.62 + shift * 0.05
      for i in 0..<5 {
        let length = 42 + variation(11 + i) * 76
        let x = center.x - direction * length + p.x * Double(i) * 2
        let y = center.y + length
        let size = 2 + variation(33 + i) * 9
        let alpha = 0.065 + 0.044 * sin(phase + Double(i) * 1.31 + t * 0.57)
        glow(CGPoint(x: x, y: y), size, i.isMultiple(of: 2) ? .white : warmth, alpha)
      }
      for i in 0..<12 {
        let f = variation(i + 45)
        let x = center.x + f * 146 - 73 + 5 * sin(t * 0.51 + Double(i))
        let y = 5 + variation(i + 90) * 76 + 4 * cos(t * 0.35 + Double(i))
        glow(CGPoint(x: x, y: y), 1.2 + f * 1.4, .white, 0.16 + 0.14 * sin(t * 0.84 + Double(i)))
      }
    } else {
      glow(CGPoint(x: s.width * 0.78, y: 16), 140, rain ? .cyan : .white, 0.16)
    }
    // Feathered overlapping banks at different depths.
    for layer in 0..<(condition == .clear ? 0 : 3) {
      let depth = Double(layer + 1)
      let x =
        s.width * (0.62 + variation(8 + layer) * 0.26) + sin(t * 0.19 * depth + phase) * 14 + p.x
        * depth * 5
      let y = 11 + depth * 12 + p.y * depth * 3 + (sun ? 19 : 0)
      var cloud = ctx
      cloud.translateBy(x: x, y: y)
      cloud.scaleBy(x: 1, y: 0.44)
      for i in 0..<6 {
        let c = CGPoint(x: Double(i - 3) * 22, y: variation(i + layer * 10) * 28)
        let radius = 29 + variation(20 + i) * 24
        cloud.fill(
          Path(
            ellipseIn: CGRect(
              x: c.x - radius, y: c.y - radius, width: 2 * radius, height: 2 * radius)),
          with: .radialGradient(
            Gradient(colors: [.white.opacity(sun ? 0.105 : 0.082), .white.opacity(0)]), center: c,
            startRadius: 0, endRadius: radius))
      }
    }
    guard rain else { return }
    let snow = condition == .snow
    for i in 0..<(condition == .drizzle ? 22 : 46) {
      let z = variation(i + 60)
      let progress = (t * (snow ? 0.28 : 0.78) * (0.7 + z) + variation(i + 120))
        .truncatingRemainder(dividingBy: 1)
      let length = snow ? 0.12 : 3 + z * 6
      let slope = 0.34 * p.x - 0.09
      let x = s.width * (0.42 + variation(i + 180) * 0.60) + slope * (progress - 0.5) * 99
      let y = 19 + progress * 105 + p.y * z * 9
      var path = Path()
      path.move(to: CGPoint(x: x, y: y))
      path.addLine(to: CGPoint(x: x + slope * length, y: y + length))
      ctx.stroke(
        path, with: .color(.white.opacity((0.09 + z * 0.19) * sin(progress * .pi))),
        style: StrokeStyle(lineWidth: snow ? 1.3 + z * 1.7 : 0.48 + z * 0.54, lineCap: .round))
    }
  }
}

private func weatherTint(_ condition: TripWeatherCondition) -> Color {
  switch condition {
  case .clear, .partlyCloudy: Color(red: 1, green: 0.85, blue: 0.58)
  case .cloudy, .fog, .haze: .white.opacity(0.7)
  case .windy: .teal
  case .drizzle, .rain, .thunder, .snow, .sleet: Color(red: 0.66, green: 0.85, blue: 1)
  }
}
