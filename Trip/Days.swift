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
      stops.isEmpty ? "No plans" : "\(stops.count) \(stops.count == 1 ? "plan" : "plans")"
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
          .font(.system(size: 12, weight: .medium))
          .foregroundStyle(.secondary)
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
        Button(action: onAdd) {
          Label {
            Text("Add a plan")
          } icon: {
            ActionLine("addCircle", 20)
          }
          .font(.subheadline)
          .foregroundStyle(.secondary)
          .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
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
    HStack(alignment: .top, spacing: 10) {
      Text(trip.local(stop.date))
        .font(.custom("Tupa-Strong", size: 12))
        .monospacedDigit()
        .foregroundStyle(.secondary)
        .frame(width: 54, alignment: .trailing)
        .padding(.top, 8)
      VStack(spacing: 0) {
        Circle().fill(isCurrent(stop) ? Color.orange : kindTint(stop.kind)).frame(
          width: 7, height: 7
        ).padding(.top, 10)
        if row < stops.count - 1 {
          Rectangle().fill(.primary.opacity(0.1)).frame(width: 1).frame(minHeight: 31)
        }
      }.frame(width: 8)
      HStack(alignment: .top, spacing: 8) {
        Button {
          onSelect(stop)
        } label: {
          HStack(alignment: .top, spacing: 9) {
            Glyph(stop.kind, 23)
            VStack(alignment: .leading, spacing: 3) {
              HStack(spacing: 5) {
                Text(stop.title).font(.custom("Tupa-Strong", size: 16)).foregroundStyle(
                  .primary
                ).lineLimit(2)
                if isCurrent(stop) {
                  Circle().fill(.orange).frame(width: 5, height: 5).accessibilityLabel(
                    "Happening now")
                }
                if stop.status.lowercased() == "booked" {
                  Image(systemName: "checkmark.circle.fill").font(.system(size: 11))
                    .foregroundStyle(.secondary)
                }
              }
              if !stop.location.isEmpty {
                Text(stop.location).font(.custom("Tupa-Text", size: 13)).foregroundStyle(.secondary)
                  .lineLimit(1)
              }
              if !stop.notes.isEmpty {
                Text(stop.notes).font(.custom("Tupa-Text", size: 13)).foregroundStyle(.secondary)
                  .lineLimit(2)
              }
            }
            Spacer(minLength: 0)
          }
          .padding(.vertical, 7)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(
          [stop.title, stop.location, trip.local(stop.date)].filter { !$0.isEmpty }.joined(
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
          Text(stop.notes.isEmpty ? stop.title : stop.notes).font(.custom("Tupa-Strong", size: 13))
            .lineLimit(2)
          Spacer(minLength: 0)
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
  var body: some View {
    ZStack {
      Path { path in
        path.move(to: CGPoint(x: 3, y: 37))
        path.addQuadCurve(to: CGPoint(x: 79, y: 37), control: CGPoint(x: 41, y: 0))
      }.stroke(
        .white.opacity(0.82), style: StrokeStyle(lineWidth: 1, lineCap: .round, dash: [2, 3]))
      ForEach([3, 79], id: \.self) { x in
        Circle().fill(.white).frame(width: 5, height: 5).position(x: CGFloat(x), y: 37)
      }
      Group {
        if flight {
          Image(systemName: "airplane").font(.system(size: 21, weight: .medium))
        } else {
          Image(systemName: "tram.fill").font(.system(size: 17))
        }
      }.frame(width: 28, height: 28).shadow(color: .black.opacity(0.28), radius: 2, y: 1)
        .visualEffect { [reduce] view, geo in
          let t = reduce ? 0 : min(1, max(-1, (360 - geo.frame(in: .global).midY) / 300))
          return view.rotationEffect(.degrees(flight ? t * 29 : 0)).offset(
            x: t * 23, y: t * t * 6.78 - 9.5)
        }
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
      x: s.width * (0.51 + 0.22 * variation(0)) + p.x * 9,
      y: 21 + variation(1) * 29 + 4 * sin(t * 0.35 + phase) + p.y * 7)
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
      let r = 11 + variation(3) * 9
      let warmth = Color(red: 1, green: 0.68 + variation(4) * 0.19, blue: 0.39)
      glow(center, 126, warmth, 0.32)
      glow(center, r * 2.3, .yellow, 0.23)
      let box = CGRect(x: center.x - r, y: center.y - r, width: 2 * r, height: 2 * r)
      ctx.fill(
        Path(ellipseIn: box),
        with: .linearGradient(
          Gradient(colors: [.white.opacity(0.70), warmth.opacity(0.28)]), startPoint: box.origin,
          endPoint: CGPoint(x: box.maxX, y: box.maxY)))
      for i in 0..<3 {
        let a = Double(i) * 0.22 + 1.8 + 0.12 * sin(t * 0.31 + phase)
        var beam = Path()
        beam.move(to: center)
        for b in [a - 0.06, a + 0.06] {
          beam.addLine(to: CGPoint(x: center.x + cos(b) * 108, y: center.y + sin(b) * 108))
        }
        beam.closeSubpath()
        ctx.fill(
          beam,
          with: .radialGradient(
            Gradient(colors: [.white.opacity(0.09), .clear]), center: center, startRadius: 0,
            endRadius: 108))
      }
    } else {
      glow(CGPoint(x: s.width * 0.78, y: 16), 140, rain ? .cyan : .white, 0.16)
    }
    // Feathered overlapping banks at different depths.
    for layer in 0..<(sun && condition == .clear ? 1 : 3) {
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
      let length = snow ? 0.12 : 3 + z * 8
      let slope = 0.34 * p.x - 0.09
      let x = s.width * (0.42 + variation(i + 180) * 0.60) + slope * (progress - 0.5) * 99
      let y = 19 + progress * 105 + p.y * z * 9
      var path = Path()
      path.move(to: CGPoint(x: x, y: y))
      path.addLine(to: CGPoint(x: x + slope * length, y: y + length))
      ctx.stroke(
        path, with: .color(.white.opacity((0.12 + z * 0.27) * sin(progress * .pi))),
        style: StrokeStyle(lineWidth: snow ? 1.3 + z * 1.7 : 0.6 + z * 0.7, lineCap: .round))
    }
  }
}

private func weatherTint(_ condition: TripWeatherCondition) -> Color {
  switch condition {
  case .clear, .partlyCloudy: .orange
  case .cloudy, .fog, .haze: .gray
  case .windy: .teal
  case .drizzle, .rain, .thunder, .snow, .sleet: .blue
  }
}

private func kindTint(_ kind: String) -> Color {
  switch kind.lowercased() {
  case "flight": .blue
  case "lodging": .purple
  case "transport": .indigo
  case "restaurant": .orange
  case "note": .secondary
  default: .teal
  }
}
