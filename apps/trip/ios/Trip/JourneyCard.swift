import SwiftUI
import TripCore
import TupaTokens
import TupaUI

/// A flight or a train, from one place to another. The sky runs from the hour of leaving to the hour
/// of arriving, each in the time of its own place.
struct JourneyCard: View {
  let stop: Stop
  let now: Date
  /// It is on now or comes next, so it has the light and says how long it takes.
  var focus = false
  let open: () -> Void
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    let (from, to) = stop.ends
    let minutes = stop.end.map { Int($0.timeIntervalSince(stop.start) / 60) } ?? 0
    let more = [
      stop.details.number, to != nil && stop.place != from ? stop.place : nil,
      stop.details.seat.map { t("trip.seat", ["seat": $0]) },
    ].compactMap(\.self)
    Button(action: open) {
      VStack(spacing: 0) {
        if focus { FocusLine(stop: stop, now: now).padding([.horizontal, .top], 18) }
        // Large times do not fit beside each other, so they go below each other.
        ViewThatFits(in: .horizontal) {
          HStack(spacing: 10) {
            leaving(from)
            VStack(spacing: 2) { way(minutes) }.padding(.top, 8)
            arriving(to, alignment: .trailing)
          }
          VStack(alignment: .leading, spacing: 12) {
            leaving(from)
            VStack(alignment: .leading, spacing: 4) { way(minutes) }
            arriving(to, alignment: .leading)
          }
        }
        .padding(18)
        if !more.isEmpty || stop.details.status == .booked {
          let foot =
            typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 12))
          foot {
            Text(more.joined(separator: " · ")).multilineTextAlignment(.leading)
              .frame(maxWidth: .infinity, alignment: .leading)
            StatusMark(status: stop.details.status).fontWeight(.semibold).fixedSize()
          }
          .font(tupaFont(14, relativeTo: .footnote))
          .padding(.vertical, 10).padding(.horizontal, 18)
          .background(.shade.opacity(0.24))
        }
      }
      .foregroundStyle(.onPhoto)
      .background { sky }
      .clipShape(.rect(cornerRadius: 24, style: .continuous))
      .environment(\.colorScheme, .dark)
    }
    .buttonStyle(RowButton())
    .accessibilityElement(children: .combine)
  }

  /// How much of the way is done, while it is under way.
  private var gone: Double? {
    guard let end = stop.end, stop.start <= now, now < end else { return nil }
    return now.timeIntervalSince(stop.start) / max(1, end.timeIntervalSince(stop.start))
  }

  private func leaving(_ from: String) -> some View {
    end(
      from, stop.anytime ? t("trip.anytime") : clock(stop.start, stop.timeZone),
      alignment: .leading)
  }
  private func arriving(_ to: String?, alignment: HorizontalAlignment) -> some View {
    end(
      to ?? stop.place ?? "", stop.end.map { clock($0, stop.endTimeZone) },
      later: stop.endDay.map { $0 != stop.day } ?? false, alignment: alignment)
  }
  @ViewBuilder private func way(_ minutes: Int) -> some View {
    Track(kind: stop.kind, gone: gone)
    if minutes > 0, stop.knowsLength {
      Text(formats.duration(minutes: minutes))
        .font(tupaFont(13, relativeTo: .caption)).fixedSize()
    }
  }

  private func clock(_ date: Date, _ zone: TimeZone) -> String {
    formats.clock(date.clock(in: zone))
  }
  private func end(
    _ place: String, _ time: String?, later: Bool = false, alignment: HorizontalAlignment
  ) -> some View {
    VStack(alignment: alignment, spacing: 4) {
      // A long name gets smaller, so only the times decide what fits.
      PlaceName(name: place, alignment: alignment).frame(
        minWidth: 0, idealWidth: 0, maxWidth: .infinity,
        alignment: Alignment(horizontal: alignment, vertical: .center))
      if let time {
        HStack(alignment: .top, spacing: 2) {
          Text(time).monospacedDigit()
          if later { Text(verbatim: "+1").font(tupaFont(11, .semibold, relativeTo: .caption2)) }
        }
        .font(tupaFont(16, .semibold, relativeTo: .callout)).fixedSize()
      }
    }
    .frame(maxWidth: .infinity, alignment: alignment == .leading ? .leading : .trailing)
  }

  private var sky: some View {
    let leaving = Sky(at: stop.start.clock(in: stop.timeZone))
    let arriving = stop.end.map { Sky(at: $0.clock(in: stop.endTimeZone)) } ?? leaving
    return ZStack {
      leaving.gradient
      arriving.gradient.mask {
        LinearGradient(
          stops: [.init(color: .clear, location: 0.2), .init(color: .black, location: 0.8)],
          startPoint: .leading, endPoint: .trailing)
      }
      Land(flies: stop.kind == .flight, stars: (leaving == .night, arriving == .night))
      LinearGradient(
        colors: [.shade.opacity(0), .shade.opacity(0.36)], startPoint: .top, endPoint: .bottom)
    }
  }
}

/// Two ridges on the horizon, with clouds between them for a flight, and stars where it is night.
private struct Land: View {
  let flies: Bool
  let stars: (left: Bool, right: Bool)
  var body: some View {
    Canvas { context, size in
      for layer in 0...1 {
        let base = size.height * (layer == 0 ? 0.68 : 0.81)
        var ridge = Path()
        ridge.move(to: CGPoint(x: 0, y: base))
        for step in 1...48 {
          let along = Double(step) / 48
          let wave = along * 12 + Double(layer) * 4
          let y = base + 9 * sin(wave) + 5 * cos(wave * 2.4) + (flies ? 0 : 4 * sin(wave * 7))
          ridge.addLine(to: CGPoint(x: size.width * along, y: y))
        }
        ridge.addLine(to: CGPoint(x: size.width, y: size.height))
        ridge.addLine(to: CGPoint(x: 0, y: size.height))
        ridge.closeSubpath()
        context.fill(ridge, with: .color(.shade.opacity(layer == 0 ? 0.16 : 0.3)))
      }
      if flies {
        for cloud in 0..<6 {
          let x = size.width * Double((cloud * 31 + 8) % 100) / 100
          let y = size.height * Double(66 + (cloud * 13) % 31) / 100
          for part in -2...2 {
            let radius = Double(19 - abs(part) * 5)
            let puff = CGRect(
              x: x + Double(part) * 14 - radius, y: y - radius * 0.64, width: radius * 2,
              height: radius * 1.45)
            context.fill(Path(ellipseIn: puff), with: .color(.onPhoto.opacity(0.085)))
          }
        }
      }
      for star in 1...23 {
        let along = Double((star * 37) % 101) / 101
        guard along > 0.5 ? stars.right : stars.left else { continue }
        let point = CGRect(
          x: size.width * along, y: Double((star * 23) % 57), width: 1.5, height: 1.5)
        context.fill(Path(ellipseIn: point), with: .color(.onPhoto.opacity(0.68)))
      }
    }
    .accessibilityHidden(true)
  }
}

/// The way as a dotted line. The plane or train moves along it while the page scrolls. Under way, it
/// is where it really is. Moving must never change the layout: the whole card around it would be
/// measured again with every frame.
private struct Track: View {
  let kind: StopKind
  let gone: Double?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  var body: some View {
    let still = gone.map { min(0.96, max(0.04, $0)) } ?? (reduceMotion ? 0.5 : nil)
    let turn: Double = kind == .flight ? 70 : 30
    Arc()
      .stroke(.onPhoto.opacity(0.7), style: StrokeStyle(lineWidth: 1.4, lineCap: .round, dash: [1, 4]))
      .frame(width: 92, height: 34)
      .overlay(alignment: .bottomLeading) { dot.offset(x: -2.5, y: 2.5) }
      .overlay(alignment: .bottomTrailing) { dot.offset(x: 2.5, y: 2.5) }
      .overlay(alignment: .topLeading) {
        TupaIconView(kind.icon).frame(width: 19, height: 19)
          // It leans into its way.
          .visualEffect { view, place in
            view.rotationEffect(.degrees(((still ?? along(place)) - 0.5) * turn))
          }
          .frame(width: 34, height: 34)
          .onGlass(.overPhoto, in: .circle)
          .visualEffect { view, place in
            // The same curve as `Arc`, near its middle.
            let part = still ?? along(place)
            return view.offset(
              x: 92 * part - 17, y: 17 - 2 * part * (1 - part) * 34 * 1.4)
          }
      }
  }
  private var dot: some View { Circle().fill(.onPhoto).frame(width: 5, height: 5) }
}

/// How far the plane has come, from where its card is on the page.
private nonisolated func along(_ place: GeometryProxy) -> Double {
  let page = place.bounds(of: .scrollView)?.height ?? 780
  let middle = place.frame(in: .scrollView).midY
  return 0.5 + 0.23 * min(1, max(-1, (page / 2 - middle) / max(1, page * 0.42)))
}

/// A long name gets smaller before one of its words would break in two.
private struct PlaceName: View {
  let name: String
  let alignment: HorizontalAlignment

  var body: some View {
    // Chinese and Japanese may break anywhere.
    let ideographs = name.unicodeScalars.contains { $0.properties.isIdeographic }
    let longest = ideographs ? "" : name.split(separator: " ").max { $0.count < $1.count } ?? ""
    ViewThatFits(in: .horizontal) {
      ForEach([19, 17, 15, 13], id: \.self) { (size: CGFloat) in
        ZStack(alignment: Alignment(horizontal: alignment, vertical: .center)) {
          // Only this word decides whether the size fits.
          Text(longest).fixedSize().hidden()
          Text(name).frame(
            minWidth: 0, idealWidth: 0, maxWidth: .infinity,
            alignment: Alignment(horizontal: alignment, vertical: .center))
        }
        .font(tupaFont(size, .bold))
      }
    }
    .multilineTextAlignment(alignment == .leading ? .leading : .trailing)
  }
}

/// The way through the air, higher in the middle.
private nonisolated struct Arc: Shape {
  func path(in rect: CGRect) -> Path {
    Path { path in
      path.move(to: CGPoint(x: rect.minX, y: rect.maxY))
      path.addQuadCurve(
        to: CGPoint(x: rect.maxX, y: rect.maxY), control: CGPoint(x: rect.midX, y: -rect.height * 0.4))
    }
  }
}

/// The sky at an hour. Every one is dark enough for white words. The colors are those of the sky, not
/// of the app, and the same as in `apps/trip/web/ui/plan/sky.css`.
private enum Sky {
  case night, dawn, day, dusk
  init(at clock: String) {
    switch Int(clock.prefix(2)) ?? 12 {
    case ..<5, 20...: self = .night
    case ..<9: self = .dawn
    case ..<17: self = .day
    default: self = .dusk
    }
  }
  var gradient: LinearGradient {
    let (top, bottom): (UInt32, UInt32) =
      switch self {
      case .night: (0x15254B, 0x223A66)
      case .dawn: (0x4A4A78, 0xA25F62)
      case .day: (0x245584, 0x37719F)
      case .dusk: (0x472D65, 0xA24C58)
      }
    func color(_ value: UInt32) -> Color {
      func part(_ shift: UInt32) -> Double { Double((value >> shift) & 0xFF) / 255 }
      return Color(.sRGB, red: part(16), green: part(8), blue: part(0))
    }
    return LinearGradient(colors: [color(top), color(bottom)], startPoint: .top, endPoint: .bottom)
  }
}
