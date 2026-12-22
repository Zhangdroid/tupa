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
  /// The trip lies on a dark photo by day too, so it says what the phone shows.
  let scheme: ColorScheme
  @State private var opens = false
  @Namespace private var space

  var body: some View {
    let stops = plan.places
    if !stops.isEmpty {
      Button { opens = true } label: {
        Color.clear.aspectRatio(1 / 0.62, contentMode: .fit)
          .overlay { StillMap(stops: stops) }
          // The places stay below it, and the mark of Apple lies at the bottom.
          .overlay(alignment: .topLeading) {
            HStack(spacing: 6) {
              TupaIconView(.pin).frame(width: 17, height: 17)
              Text(t("trip.places", ["count": stops.count]))
            }
            .font(tupaFont(14, .semibold, relativeTo: .footnote))
            .padding(.horizontal, 12).padding(.vertical, 8)
            .background(.page.opacity(0.86), in: .capsule).padding(14)
          }
          .foregroundStyle(.ink)
          // Paper by day, also between dark cards. At night it would dazzle.
          .environment(\.colorScheme, scheme)
          .clipShape(.rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
      }
      .buttonStyle(PressButton())
      .matchedTransitionSource(id: "map", in: space) {
        $0.clipShape(.rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
      }
      .accessibilityLabel(t("trip.map"))
      .fullScreenCover(isPresented: $opens) {
        WholeMap(plan: plan, stops: stops, scheme: scheme)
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

/// The plans that a map shows at first. A flight from another continent would make it a map of the
/// world.
private func close(_ stops: [Stop]) -> [CLLocationCoordinate2D] {
  let points = stops.compactMap(\.point)
  let center = points.sorted { $0.latitude < $1.latitude }[points.count / 2]
  return points.filter { MKMapPoint($0).distance(to: MKMapPoint(center)) < 400_000 }
}

/// The part of the world that holds all of them, with room for their signs.
private func region(of stops: [Stop]) -> MKCoordinateRegion {
  let close = close(stops)
  let (south, north) = (close.map(\.latitude).min() ?? 0, close.map(\.latitude).max() ?? 0)
  let (west, east) = (close.map(\.longitude).min() ?? 0, close.map(\.longitude).max() ?? 0)
  return MKCoordinateRegion(
    center: .init(latitude: (south + north) / 2, longitude: (west + east) / 2),
    span: .init(
      latitudeDelta: max(0.012, (north - south) * 1.45),
      longitudeDelta: max(0.012, (east - west) * 1.3)))
}

/// The same for a small picture. The signs stay below its label and above the mark of Apple.
private func part(of stops: [Stop], in size: CGSize) -> MKMapRect {
  let points = close(stops).map { MKMapPoint($0) }
  let (west, east) = (points.map(\.x).min() ?? 0, points.map(\.x).max() ?? 0)
  let (north, south) = (points.map(\.y).min() ?? 0, points.map(\.y).max() ?? 0)
  let room = CGRect(x: 40, y: 84, width: size.width - 80, height: size.height - 84 - 34)
  // A single place shows its part of the town.
  let least = MKMapPointsPerMeterAtLatitude(points.first?.coordinate.latitude ?? 0) * 1500
  let scale = max(max(east - west, least) / room.width, (south - north) / room.height)
  return MKMapRect(
    x: (west + east) / 2 - room.midX * scale, y: (north + south) / 2 - room.midY * scale,
    width: size.width * scale, height: size.height * scale)
}

/// Plans that lie too close together for a sign each.
private struct Spot: Identifiable {
  var stops: [Stop]
  var at: CGPoint
  var id: String { stops[0].id }

  /// The first plan of a spot gives it its place. The rest join in the order of the trip.
  static func gather(_ points: [(stop: Stop, at: CGPoint)]) -> [Spot] {
    points.reduce(into: []) { spots, next in
      let near = spots.firstIndex { hypot($0.at.x - next.at.x, $0.at.y - next.at.y) < 34 }
      if let near { spots[near].stops.append(next.stop) } else {
        spots.append(Spot(stops: [next.stop], at: next.at))
      }
    }
  }
}

/// The way from spot to spot, without the short steps inside one.
private func way(_ stops: [Stop], through spots: [Spot]) -> [Spot] {
  stops.reduce(into: []) { way, stop in
    guard let spot = spots.first(where: { $0.stops.contains { $0.id == stop.id } }),
      way.last?.id != spot.id
    else { return }
    way.append(spot)
  }
}

/// One picture instead of a live map, so the page scrolls as smoothly as without it.
private struct StillMap: View {
  let stops: [Stop]
  private final class Picture {
    let image: UIImage
    let spots: [Spot]
    let way: [CGPoint]
    init(image: UIImage, spots: [Spot], way: [CGPoint]) {
      (self.image, self.spots, self.way) = (image, spots, way)
    }
  }
  /// A trip that opens again has its map at once.
  private static let drawn = NSCache<NSString, Picture>()
  @State private var picture: Picture?
  @State private var walked = false
  @State private var size = CGSize.zero
  @Environment(\.displayScale) private var scale
  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let key =
      stops.map { "\($0.id)\($0.kind)\($0.details.latitude ?? 0),\($0.details.longitude ?? 0)" }
      .joined() + "\(size)\(scheme)"
    ZStack {
      // As light as the map, so that the map only gains its lines.
      Rectangle().fill(.page)
      if let picture {
        ZStack {
          Image(uiImage: picture.image).resizable().saturation(0.42).opacity(0.9)
          Way(points: picture.way).trim(to: walked || reduceMotion ? 1 : 0)
            .stroke(
              .ink.opacity(0.62), style: StrokeStyle(lineWidth: 2, lineCap: .round, dash: [1, 5]))
          ForEach(picture.spots) { MapSign(spot: $0).position(x: $0.at.x, y: $0.at.y - MapSign.rise) }
        }
        .transition(.opacity)
      }
    }
    .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
    .onScrollVisibilityChange(threshold: 0.5) { seen in
      if seen { withAnimation(.easeInOut(duration: 1.4)) { walked = true } }
    }
    .animation(.easeOut(duration: 0.3), value: picture == nil)
    .task(id: key) { await draw(key as NSString) }
  }

  private func draw(_ key: NSString) async {
    guard size.width > 60, size.height > 60 else { return }
    if let known = Self.drawn.object(forKey: key) { return picture = known }
    let options = MKMapSnapshotter.Options()
    options.mapRect = part(of: stops, in: size)
    options.size = size
    let style: UIUserInterfaceStyle = scheme == .dark ? .dark : .light
    options.traitCollection = UITraitCollection {
      $0.userInterfaceStyle = style
      $0.displayScale = scale
    }
    let look = MKStandardMapConfiguration(elevationStyle: .flat, emphasisStyle: .muted)
    look.pointOfInterestFilter = .excludingAll
    options.preferredConfiguration = look
    guard let shot = try? await MKMapSnapshotter(options: options).start(), !Task.isCancelled
    else { return }
    let frame = CGRect(origin: .zero, size: size)
    let spots = Spot.gather(
      stops.compactMap { stop in stop.point.map { (stop, shot.point(for: $0)) } }
        .filter { frame.contains($0.1) })
    let picture = Picture(image: shot.image, spots: spots, way: way(stops, through: spots).map(\.at))
    Self.drawn.setObject(picture, forKey: key)
    self.picture = picture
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

/// What kind of plan is there, or how many. It stands above its point, so that the name of the town
/// stays readable.
private struct MapSign: View {
  let spot: Spot
  var chosen = false
  /// How far its middle lies above its point.
  static let rise: CGFloat = 17
  var body: some View {
    VStack(spacing: 4) {
      Group {
        if spot.stops.count == 1 {
          TupaIconView(spot.stops[0].kind.icon).frame(width: 18, height: 18)
        } else {
          Text(String(spot.stops.count)).font(tupaFont(14, .bold, relativeTo: .footnote))
            .monospacedDigit()
        }
      }
      .foregroundStyle(chosen ? .onInk : .ink)
      .frame(width: 30, height: 30)
      .background(chosen ? Color.ink : .page, in: .circle)
      .overlay { Circle().strokeBorder(.ink.opacity(0.16), lineWidth: 1) }
      .shadow(color: .shade.opacity(0.18), radius: 4, y: 2)
      .scaleEffect(chosen ? 1.2 : 1, anchor: .bottom)
      Circle().fill(.ink).frame(width: 7, height: 7)
        .background { Circle().fill(.page).padding(-1.5) }
    }
    .animation(TupaTokens.Motion.lift, value: chosen)
    .dynamicTypeSize(...DynamicTypeSize.large)
  }
}

private struct WholeMap: View {
  let plan: TripPlan
  let stops: [Stop]
  let scheme: ColorScheme
  @State private var chosen: String?
  @State private var spots: [Spot] = []
  @State private var camera: MapCameraPosition
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  init(plan: TripPlan, stops: [Stop], scheme: ColorScheme) {
    (self.plan, self.stops, self.scheme) = (plan, stops, scheme)
    _camera = State(initialValue: .region(region(of: stops)))
  }

  var body: some View {
    let stop = stops.first { $0.id == chosen }
    MapReader { map in
      Map(position: $camera, selection: $chosen) {
        MapPolyline(coordinates: way(stops, through: spots).compactMap { $0.stops[0].point })
          .stroke(.ink.opacity(0.6), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, dash: [1, 6]))
        ForEach(spots) { spot in
          Annotation(
            spot.stops[0].title, coordinate: spot.stops[0].point ?? .init(), anchor: .bottom
          ) { sign(spot) }
          .tag(spot.id)
          .annotationTitles(.hidden)
        }
      }
      .onMapCameraChange(frequency: .onEnd) { _ in
        spots = Spot.gather(
          stops.compactMap { stop in
            stop.point.flatMap { map.convert($0, to: .local) }.map { (stop, $0) }
          })
      }
    }
    .onChange(of: chosen) {
      // Several plans come apart first. When they share one address, the first one speaks for them.
      guard let spot = spots.first(where: { $0.id == chosen }), spot.stops.count > 1 else { return }
      let points = spot.stops.compactMap(\.point).map { MKMapPoint($0) }
      guard points.contains(where: { $0.distance(to: points[0]) > 40 }) else { return }
      chosen = nil
      withAnimation(reduceMotion ? nil : .smooth(duration: 0.6)) {
        camera = .region(region(of: spot.stops))
      }
    }
    .mapStyle(.standard(elevation: .flat, emphasis: .muted, pointsOfInterest: .excludingAll))
    // As pale as the small one.
    .saturation(0.5)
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
        .glassEffect(.regular, in: .rect(cornerRadius: 26, style: .continuous))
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
    .environment(\.colorScheme, scheme).environment(\.standsOnPhoto, false)
    .font(tupaFont(17))
  }

  private func sign(_ spot: Spot) -> some View {
    let label =
      spot.stops.count == 1
      ? spot.stops[0].title : t("trip.places", ["count": spot.stops.count])
    return MapSign(spot: spot, chosen: chosen == spot.id)
      .padding(.horizontal, 7).padding(.top, 4).contentShape(.rect)
      .accessibilityElement(children: .ignore).accessibilityLabel(label)
  }
}
