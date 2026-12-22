import MapKit
import SwiftUI
import TripCore
import TupaAppUI
import TupaTokens
import TupaUI

/// Where the trip goes: a still map with every place on it, and the way between them. A tap makes it
/// a map to move around in.
struct TripMap: View {
  let plan: TripPlan
  @State private var opens = false
  @Namespace private var space

  var body: some View {
    let stops = plan.places
    if !stops.isEmpty {
      Button { opens = true } label: {
        Color.clear.aspectRatio(1 / 0.59, contentMode: .fit)
          .overlay { StillMap(stops: stops) }
          .overlay(alignment: .bottomLeading) {
            HStack(spacing: 6) {
              TupaIconView(.pin).frame(width: 17, height: 17)
              Text(t("trip.places", ["count": stops.count]))
            }
            .font(tupaFont(14, .semibold, relativeTo: .footnote))
            .padding(.horizontal, 12).padding(.vertical, 8)
            .glassEffect(.regular, in: .capsule).padding(14)
          }
          .clipShape(.rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
      }
      .buttonStyle(PressButton())
      .matchedTransitionSource(id: "map", in: space) {
        $0.clipShape(.rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
      }
      .accessibilityLabel(t("trip.map"))
      .fullScreenCover(isPresented: $opens) {
        WholeMap(plan: plan, stops: stops)
          .navigationTransition(.zoom(sourceID: "map", in: space))
      }
    }
  }
}

extension TripPlan {
  /// Every plan that has a position, in the order of the trip.
  fileprivate var places: [Stop] { days.flatMap(\.stops).filter { $0.point != nil } }
}
extension Stop {
  fileprivate var point: CLLocationCoordinate2D? {
    guard let latitude = details.latitude, let longitude = details.longitude else { return nil }
    let point = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
    return CLLocationCoordinate2DIsValid(point) ? point : nil
  }
}

/// The part of the world that holds all of them, with room for their signs.
private func region(of stops: [Stop]) -> MKCoordinateRegion {
  let points = stops.compactMap(\.point)
  // A flight from another continent would make the map a map of the world.
  let center = points.sorted { $0.latitude < $1.latitude }[points.count / 2]
  let close = points.filter { MKMapPoint($0).distance(to: MKMapPoint(center)) < 400_000 }
  let (south, north) = (close.map(\.latitude).min() ?? 0, close.map(\.latitude).max() ?? 0)
  let (west, east) = (close.map(\.longitude).min() ?? 0, close.map(\.longitude).max() ?? 0)
  return MKCoordinateRegion(
    center: .init(latitude: (south + north) / 2, longitude: (west + east) / 2),
    span: .init(
      latitudeDelta: max(0.012, (north - south) * 1.45),
      longitudeDelta: max(0.012, (east - west) * 1.3)))
}

/// One picture instead of a live map, so the page scrolls as smoothly as without it.
private struct StillMap: View {
  let stops: [Stop]
  private struct Picture {
    let image: UIImage
    let points: [(stop: Stop, at: CGPoint)]
  }
  @State private var picture: Picture?
  @State private var drawn = false
  @State private var size = CGSize.zero
  @Environment(\.displayScale) private var scale
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private struct Wanted: Hashable {
    let stops: [String]
    let size: CGSize
  }
  var body: some View {
    ZStack {
      Rectangle().fill(.field)
      if let picture {
        Image(uiImage: picture.image).resizable()
        Way(points: picture.points.map(\.at)).trim(to: drawn || reduceMotion ? 1 : 0)
          .stroke(.ink.opacity(0.7), style: StrokeStyle(lineWidth: 2, lineCap: .round, dash: [1, 5]))
        ForEach(picture.points, id: \.stop.id) { item in
          MapSign(kind: item.stop.kind).position(item.at)
        }
      }
    }
    .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
    .onScrollVisibilityChange(threshold: 0.5) { seen in
      if seen { withAnimation(.easeInOut(duration: 1.4)) { drawn = true } }
    }
    .animation(.easeOut(duration: 0.3), value: picture == nil)
    .task(
      id: Wanted(
        stops: stops.map { "\($0.id)\($0.details.latitude ?? 0)\($0.details.longitude ?? 0)" },
        size: size)
    ) { await draw() }
  }

  private func draw() async {
    guard size.width > 60, size.height > 60 else { return }
    let options = MKMapSnapshotter.Options()
    options.region = region(of: stops)
    options.size = size
    options.traitCollection = UITraitCollection {
      $0.userInterfaceStyle = .dark
      $0.displayScale = scale
    }
    let look = MKStandardMapConfiguration(elevationStyle: .flat, emphasisStyle: .muted)
    look.pointOfInterestFilter = .excludingAll
    options.preferredConfiguration = look
    guard let shot = try? await MKMapSnapshotter(options: options).start(), !Task.isCancelled
    else { return }
    let frame = CGRect(origin: .zero, size: size).insetBy(dx: -20, dy: -20)
    picture = Picture(
      image: shot.image,
      points: stops.compactMap { stop in
        stop.point.map { (stop, shot.point(for: $0)) }
      }.filter { frame.contains($0.at) })
  }
}

private nonisolated struct Way: Shape {
  let points: [CGPoint]
  func path(in rect: CGRect) -> Path {
    Path { path in
      if points.count > 1 { path.addLines(points) }
    }
  }
}

/// What kind of plan is there, on a small piece of glass.
private struct MapSign: View {
  let kind: StopKind
  var chosen = false
  var body: some View {
    TupaIconView(kind.icon).frame(width: 19, height: 19)
      .foregroundStyle(chosen ? .onInk : .ink)
      .frame(width: 32, height: 32)
      .background(chosen ? Color.ink : .page.opacity(0.78), in: .circle)
      .overlay { Circle().strokeBorder(.ink.opacity(0.22), lineWidth: 1) }
      .scaleEffect(chosen ? 1.2 : 1)
      .animation(TupaTokens.Motion.lift, value: chosen)
  }
}

private struct WholeMap: View {
  let plan: TripPlan
  let stops: [Stop]
  @State private var chosen: String?
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let stop = stops.first { $0.id == chosen }
    Map(initialPosition: .region(region(of: stops)), selection: $chosen) {
      MapPolyline(coordinates: stops.compactMap(\.point))
        .stroke(.ink.opacity(0.6), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, dash: [1, 6]))
      ForEach(stops) { stop in
        if let point = stop.point {
          Annotation(stop.title, coordinate: point) {
            MapSign(kind: stop.kind, chosen: chosen == stop.id)
          }
          .tag(stop.id)
          .annotationTitles(.hidden)
        }
      }
    }
    .mapStyle(.standard(elevation: .flat, emphasis: .muted, pointsOfInterest: .excludingAll))
    .mapControls { MapCompass() }
    .safeAreaInset(edge: .bottom) {
      if let stop {
        HStack(spacing: 14) {
          StopMark(stop: stop)
          VStack(alignment: .leading, spacing: 1) {
            Text(stop.title).font(tupaFont(17, .semibold))
            Text(
              formats.day(stop.day)
                + (stop.anytime
                  ? "" : " · " + formats.clock(stop.start.clock(in: stop.timeZone)))
            )
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          Directions(stop: stop, near: plan.destinations.first?.name)
        }
        .padding(14)
        .glassEffect(.overPhoto, in: .rect(cornerRadius: 26, style: .continuous))
        .padding(.horizontal, 16).padding(.bottom, 8)
        .id(stop.id)
        .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : 12)))
      }
    }
    .animation(.smooth(duration: 0.26), value: chosen)
    .overlay(alignment: .topLeading) {
      Button { dismiss() } label: {
        IconLabel(t("common.close"), .close, size: 24).frame(width: 30, height: 30)
      }
      .buttonStyle(.glass).buttonBorderShape(.circle).padding(.leading, 16).padding(.top, 6)
    }
    .foregroundStyle(.ink).tint(.ink)
    .environment(\.colorScheme, .dark)
    .font(tupaFont(17))
  }
}
