import SwiftUI
import TripCore
import TupaTokens
import TupaUI

/// A flight or a train, from one place to another. The sky runs from the hour of leaving to the hour
/// of arriving, each in the time of its own place.
struct JourneyCard: View {
  let stop: Stop
  let open: () -> Void

  var body: some View {
    let (from, to) = stop.ends
    let minutes = stop.end.map { Int($0.timeIntervalSince(stop.start) / 60) } ?? 0
    let more = [
      stop.details.number, to != nil && stop.place != from ? stop.place : nil,
      stop.details.seat.map { t("trip.seat", ["seat": $0]) },
    ].compactMap(\.self)
    Button(action: open) {
      VStack(spacing: 0) {
        HStack(spacing: 10) {
          end(
            from, stop.anytime ? t("trip.anytime") : clock(stop.start, stop.timeZone),
            alignment: .leading)
          VStack(spacing: 4) {
            Arc().stroke(
              .onPhoto.opacity(0.7), style: StrokeStyle(lineWidth: 1.4, lineCap: .round, dash: [1, 4])
            )
            .frame(width: 90, height: 30)
            .overlay(alignment: .bottomLeading) { dot.offset(x: -2.5, y: 2.5) }
            .overlay(alignment: .bottomTrailing) { dot.offset(x: 2.5, y: 2.5) }
            .overlay(alignment: .top) {
              TupaIconView(stop.kind.icon).frame(width: 26, height: 26).offset(y: -8)
            }
            if minutes > 0 {
              Text(formats.duration(minutes: minutes))
                .font(tupaFont(13, relativeTo: .caption)).fixedSize()
            }
          }
          .padding(.top, 8)
          end(
            to ?? stop.place ?? "", stop.end.map { clock($0, stop.endTimeZone) },
            later: stop.endDay.map { $0 != stop.day } ?? false, alignment: .trailing)
        }
        .padding(18)
        if !more.isEmpty || stop.details.status == .booked {
          HStack(spacing: 12) {
            Text(more.joined(separator: " · ")).multilineTextAlignment(.leading)
            Spacer(minLength: 0)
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

  private var dot: some View { Circle().fill(.onPhoto).frame(width: 5, height: 5) }
  private func clock(_ date: Date, _ zone: TimeZone) -> String {
    formats.clock(date.clock(in: zone))
  }
  private func end(
    _ place: String, _ time: String?, later: Bool = false, alignment: HorizontalAlignment
  ) -> some View {
    VStack(alignment: alignment, spacing: 4) {
      PlaceName(name: place, alignment: alignment)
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
    }
  }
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
/// of the app, and the same as in `apps/trip/src/plan/sky.css`.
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
