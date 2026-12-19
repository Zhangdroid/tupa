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
          DaySkyArt(condition: forecast.condition)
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
          .foregroundStyle(isToday ? Color.accentColor : Color.secondary)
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
  @Environment(\.accessibilityReduceMotion) private var reduce
  @Environment(\.scenePhase) private var phase
  @ViewState private var visible = false
  let condition: TripWeatherCondition

  private var colors: [Color] {
    switch condition {
    case .clear: [Color.orange.opacity(0.15), Color.yellow.opacity(0.035)]
    case .partlyCloudy: [Color.cyan.opacity(0.13), Color.orange.opacity(0.04)]
    case .cloudy, .fog, .haze: [Color.gray.opacity(0.14), Color.blue.opacity(0.035)]
    case .windy: [Color.teal.opacity(0.12), Color.cyan.opacity(0.035)]
    case .drizzle, .rain, .thunder, .sleet: [Color.blue.opacity(0.16), Color.indigo.opacity(0.04)]
    case .snow: [Color.cyan.opacity(0.12), Color.white.opacity(0.03)]
    }
  }

  var body: some View {
    GeometryReader { proxy in
      ZStack(alignment: .topTrailing) {
        LinearGradient(colors: colors, startPoint: .topTrailing, endPoint: .bottomLeading)
        TimelineView(
          .animation(minimumInterval: 1.0 / 20, paused: reduce || !visible || phase != .active)
        ) { tick in
          let t = reduce ? 0 : tick.date.timeIntervalSinceReferenceDate
          Canvas { context, size in
            paint(&context, size, t)
          }.frame(width: 158, height: 104)
        }
      }
    }.onScrollVisibilityChange(threshold: 0.01) { visible = $0 }
      .accessibilityHidden(true)
  }

  private func paint(_ ctx: inout GraphicsContext, _ s: CGSize, _ t: Double) {
    let x = s.width - 57
    if condition == .clear || condition == .partlyCloudy {
      let color = Color.yellow
      let radius = 25.0 + sin(t * 1.4) * 1.5
      ctx.fill(
        Path(
          ellipseIn: CGRect(x: x - radius, y: 23 - radius, width: radius * 2, height: radius * 2)),
        with: .color(color.opacity(0.20)))
      for i in 0..<12 {
        let a = Double(i) * Double.pi / 6 + t * 0.19
        var ray = Path()
        ray.move(to: CGPoint(x: x + cos(a) * 34, y: 23 + sin(a) * 34))
        ray.addLine(to: CGPoint(x: x + cos(a) * 45, y: 23 + sin(a) * 45))
        ctx.stroke(
          ray, with: .color(color.opacity(0.25)), style: StrokeStyle(lineWidth: 4, lineCap: .round))
      }
    }
    guard condition != .clear else { return }
    let drift = sin(t * 0.95) * 10
    var cloud = Path()
    cloud.addRoundedRect(
      in: CGRect(x: 37 + drift, y: 26, width: 103, height: 27),
      cornerSize: CGSize(width: 14, height: 14))
    cloud.addEllipse(in: CGRect(x: 54 + drift, y: 16, width: 35, height: 33))
    cloud.addEllipse(in: CGRect(x: 76 + drift, y: 6, width: 47, height: 45))
    ctx.fill(cloud, with: .color(.white.opacity(0.16)))
    if [.rain, .drizzle, .thunder, .sleet, .snow].contains(condition) {
      let snow = condition == .snow
      for i in 0..<11 {
        let v = (t * (snow ? 0.46 : 1.1) + Double(i) * 0.39).truncatingRemainder(dividingBy: 1)
        let start = 50 + Double(i) * 8 + drift - v * 9
        let y = 53 + v * 35
        var drop = Path()
        drop.move(to: CGPoint(x: start, y: y))
        drop.addLine(to: CGPoint(x: start - (snow ? 0 : 2), y: y + (snow ? 0.2 : 6)))
        ctx.stroke(
          drop, with: .color(.white.opacity(0.33 * sin(v * .pi))),
          style: StrokeStyle(lineWidth: snow ? 3 : 1.6, lineCap: .round))
      }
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
