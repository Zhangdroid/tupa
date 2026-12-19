import MapKit
import MapLibre
import SwiftUI

extension Trip {
  var mappedStops: [Stop] {
    items.filter { stop in
      guard let lat = stop.latitude, let lon = stop.longitude else { return false }
      return CLLocationCoordinate2DIsValid(.init(latitude: lat, longitude: lon))
    }.sorted { $0.date == $1.date ? $0.id.uuidString < $1.id.uuidString : $0.date < $1.date }
  }
}

struct TripMap: View {
  let stops: [Stop]
  let expanded: Bool
  @Binding var profile: Profile
  @ViewState private var selected: Stop?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme
  var body: some View {
    GeometryReader { proxy in
      MapCanvas(stops: stops, expanded: expanded, night: scheme == .dark, size: proxy.size) {
        stop in
        if expanded { selected = stop }
      }
    }
    .id(scheme)
    .overlay(alignment: .bottom) {
      if expanded, let stop = selected {
        HStack(spacing: 12) {
          Glyph(stop.kind, 28)
          VStack(alignment: .leading, spacing: 3) {
            Text(stop.title).font(.custom("Tupa-Strong", size: 17)).lineLimit(2)
            if !stop.location.isEmpty && stop.location != stop.title {
              Text(Destination.cardAddress(stop.location)).font(.subheadline).foregroundStyle(
                .secondary
              ).lineLimit(1)
            }
          }.frame(maxWidth: .infinity, alignment: .leading)
          DirectionsButton(stop: stop, profile: $profile)
          Button {
            selected = nil
          } label: {
            Image(systemName: "xmark").font(.body.weight(.medium)).frame(width: 44, height: 44)
          }.buttonStyle(.plain).accessibilityLabel("Close")
        }.padding(.leading, 16).padding(.trailing, 6).padding(.vertical, 12)
          .glassEffect(.regular, in: .rect(cornerRadius: 26))
          .padding(.horizontal, 16).padding(.bottom, 54)
          .id(stop.id)
          .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : 12)))
      }
    }
    .animation(reduceMotion ? nil : .smooth(duration: 0.26), value: selected?.id)
    .overlay(alignment: .bottomLeading) {
      if !expanded {
        HStack(spacing: 5) {
          Glyph("place", 17)
          Text("\(stops.count) places").font(.custom("Tupa-Strong", size: 13))
        }
        .padding(.horizontal, 12).padding(.vertical, 8).glassEffect().padding(.leading, 14)
        .padding(.bottom, 14)
      }
    }
  }
}

private final class StopPin: MLNPointAnnotation {
  var stop: Stop?
}

private final class RouteMapView: MLNMapView {
  var didLayout: (() -> Void)?
  override func layoutSubviews() {
    super.layoutSubviews()
    didLayout?()
  }
}

private struct MapCanvas: UIViewRepresentable {
  let stops: [Stop]
  let expanded: Bool
  let night: Bool
  let size: CGSize
  let select: (Stop) -> Void
  func makeCoordinator() -> Coordinator { Coordinator() }
  func makeUIView(context: Context) -> MLNMapView {
    let style = Bundle.main.url(
      forResource: night ? "Map-dark" : "Map-light", withExtension: "json")
    let map = RouteMapView(
      frame: CGRect(x: 0, y: 0, width: max(1, size.width), height: max(1, size.height)),
      styleURL: style)
    let coordinator = context.coordinator
    map.delegate = coordinator
    map.didLayout = { [weak coordinator, weak map] in
      if let map { coordinator?.fit(map) }
    }
    map.showsLogoView = false
    map.attributionButton.tintColor = night ? .white : .darkGray
    map.attributionButtonMargins = CGPoint(x: 14, y: 14)
    map.automaticallyAdjustsContentInset = false
    map.isRotateEnabled = false
    map.isPitchEnabled = false
    map.isScrollEnabled = expanded
    map.isZoomEnabled = expanded
    map.compassView.isHidden = true
    return map
  }
  func updateUIView(_ map: MLNMapView, context: Context) {
    let c = context.coordinator
    c.select = select
    c.expanded = expanded
    guard c.previous != stops else { return }
    c.previous = stops
    if !c.pins.isEmpty { map.removeAnnotations(c.pins) }
    c.pins = stops.compactMap { stop -> StopPin? in
      guard let lat = stop.latitude, let lon = stop.longitude else { return nil }
      let point = StopPin()
      point.coordinate = CLLocationCoordinate2D(latitude: lat, longitude: lon)
      guard CLLocationCoordinate2DIsValid(point.coordinate) else { return nil }
      point.title = stop.title
      point.stop = stop
      return point
    }
    map.addAnnotations(c.pins)
    c.fitted = .zero
    if c.ready, let style = map.style { c.drawRoute(style) }
    c.fit(map)
  }
  final class Coordinator: NSObject, MLNMapViewDelegate {
    var previous: [Stop] = []
    var pins: [StopPin] = []
    var expanded = false
    var ready = false
    var fitted = CGSize.zero
    var select: ((Stop) -> Void)?

    func mapView(_ mapView: MLNMapView, didFinishLoading style: MLNStyle) {
      ready = true
      fitted = .zero
      drawRoute(style)
      fit(mapView)
    }

    func fit(_ map: MLNMapView) {
      let size = map.bounds.size
      guard ready, size.width > 100, size.height > 130, fitted != size, let first = pins.first
      else { return }
      fitted = size
      let center = CLLocation(
        latitude: first.coordinate.latitude, longitude: first.coordinate.longitude)
      if pins.allSatisfy({
        center.distance(
          from: CLLocation(latitude: $0.coordinate.latitude, longitude: $0.coordinate.longitude))
          < 80
      }) {
        map.setCenter(first.coordinate, zoomLevel: 15, animated: false)
      } else {
        let bottom: CGFloat = expanded ? min(164, size.height * 0.28) : 56
        map.showAnnotations(
          pins,
          edgePadding: UIEdgeInsets(top: expanded ? 66 : 34, left: 38, bottom: bottom, right: 38),
          animated: false, completionHandler: nil)
      }
    }

    func drawRoute(_ style: MLNStyle) {
      let key = "tupa-route"
      if let old = style.layer(withIdentifier: key) { style.removeLayer(old) }
      if let old = style.source(withIdentifier: key) { style.removeSource(old) }
      var coords = pins.map(\.coordinate)
      guard coords.count > 1 else { return }
      let count = UInt(coords.count)
      let line = MLNPolyline(coordinates: &coords, count: count)
      let source = MLNShapeSource(identifier: key, shape: line, options: nil)
      style.addSource(source)
      let route = MLNLineStyleLayer(identifier: key, source: source)
      route.lineColor = NSExpression(
        forConstantValue: UIColor(red: 0.44, green: 0.51, blue: 0.56, alpha: 1))
      route.lineOpacity = NSExpression(forConstantValue: 0.78)
      route.lineWidth = NSExpression(forConstantValue: 2.0)
      route.lineDashPattern = NSExpression(forConstantValue: [1.15, 2.5])
      route.lineCap = NSExpression(forConstantValue: "round")
      route.lineJoin = NSExpression(forConstantValue: "round")
      style.addLayer(route)
    }

    func mapView(_ mapView: MLNMapView, didSelect annotation: MLNAnnotation) {
      // Never keep a pin selected: a selected pin can stop being drawn after the map moves.
      mapView.deselectAnnotation(annotation, animated: false)
      guard expanded, let stop = (annotation as? StopPin)?.stop else { return }
      select?(stop)
    }
    func mapView(_ mapView: MLNMapView, viewFor annotation: MLNAnnotation) -> MLNAnnotationView? {
      guard let pin = annotation as? StopPin else { return nil }
      let view =
        mapView.dequeueReusableAnnotationView(withIdentifier: PinView.reuse) as? PinView
        ?? PinView(reuseIdentifier: PinView.reuse)
      view.show(kind: pin.stop?.kind ?? "place", title: pin.title)
      return view
    }
  }
}

/// A stop on the map: its glyph on Liquid Glass.
private final class PinView: MLNAnnotationView {
  static let reuse = "stop-glass"
  private let glass = UIVisualEffectView(effect: UIGlassEffect(style: .regular))
  private let icon = UIImageView()

  override init(reuseIdentifier: String?) {
    super.init(reuseIdentifier: reuseIdentifier)
    frame = CGRect(x: 0, y: 0, width: 34, height: 34)
    scalesWithViewingDistance = false
    glass.frame = bounds
    glass.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    glass.layer.cornerRadius = 17
    glass.clipsToBounds = true
    glass.isUserInteractionEnabled = false
    addSubview(glass)
    icon.frame = bounds.insetBy(dx: 6, dy: 6)
    icon.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    icon.contentMode = .scaleAspectFit
    glass.contentView.addSubview(icon)
    layer.shadowColor = UIColor.black.cgColor
    layer.shadowRadius = 4
    layer.shadowOpacity = 0.16
    layer.shadowOffset = CGSize(width: 0, height: 2)
    isAccessibilityElement = true
    accessibilityTraits = .button
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  func show(kind: String, title: String?) {
    icon.image = UIImage(
      named: "glyph-" + Glyph(kind).name, in: .main,
      compatibleWith: UITraitCollection(userInterfaceStyle: .light))?.withRenderingMode(
        .alwaysOriginal)
    accessibilityLabel = title
    isHidden = false
    alpha = 1
  }

  override func prepareForReuse() {
    super.prepareForReuse()
    isHidden = false
    alpha = 1
    transform = .identity
  }

  override func setSelected(_ selected: Bool, animated: Bool) {
    // Selection opens the stop; the pin itself does not change.
  }
}

// Keep address lookup independent of the vector map renderer. Never request the user's position.
enum StopLookup {
  static func coordinate(for stop: Stop, in trip: Trip) async -> CLLocationCoordinate2D? {
    let request = MKLocalSearch.Request()
    request.naturalLanguageQuery = stop.location + ", " + trip.city
    if let lat = trip.latitude, let lon = trip.longitude {
      request.region = MKCoordinateRegion(
        center: .init(latitude: lat, longitude: lon), latitudinalMeters: 60000,
        longitudinalMeters: 60000)
    }
    return try? await MKLocalSearch(request: request).start().mapItems.first?.location.coordinate
  }
}
