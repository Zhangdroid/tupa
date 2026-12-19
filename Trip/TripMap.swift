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
  @Environment(\.colorScheme) private var scheme
  var body: some View {
    GeometryReader { proxy in
      MapCanvas(stops: stops, expanded: expanded, night: scheme == .dark, size: proxy.size)
    }
    .id(scheme)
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
  var kind = ""
}

private struct MapCanvas: UIViewRepresentable {
  let stops: [Stop]
  let expanded: Bool
  let night: Bool
  let size: CGSize
  func makeCoordinator() -> Coordinator { Coordinator() }
  func makeUIView(context: Context) -> MLNMapView {
    let style = Bundle.main.url(
      forResource: night ? "Map-dark" : "Map-light", withExtension: "json")
    let map = MLNMapView(
      frame: CGRect(x: 0, y: 0, width: max(1, size.width), height: max(1, size.height)),
      styleURL: style)
    map.delegate = context.coordinator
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
    guard size.width > 90, size.height > 100, c.previous != stops || c.size != size else { return }
    c.size = size
    c.previous = stops
    if let annotations = map.annotations { map.removeAnnotations(annotations) }
    let pins = stops.compactMap { stop -> StopPin? in
      guard let lat = stop.latitude, let lon = stop.longitude else { return nil }
      let point = StopPin()
      point.coordinate = CLLocationCoordinate2D(latitude: lat, longitude: lon)
      guard CLLocationCoordinate2DIsValid(point.coordinate) else { return nil }
      point.title = stop.title
      point.kind = stop.kind
      return point
    }
    guard let first = pins.first else { return }
    if pins.count > 1 {
      var coords = pins.map(\.coordinate)
      let count = UInt(coords.count)
      let line = MLNPolyline(coordinates: &coords, count: count)
      map.addAnnotation(line)
    }
    map.addAnnotations(pins)
    if pins.count == 1 {
      map.setCenter(first.coordinate, zoomLevel: 13, animated: false)
    } else {
      map.showAnnotations(
        pins, edgePadding: UIEdgeInsets(top: 34, left: 38, bottom: 56, right: 38), animated: false,
        completionHandler: nil)
    }
  }
  final class Coordinator: NSObject, MLNMapViewDelegate {
    var previous: [Stop] = []
    var size = CGSize.zero
    func mapView(_ mapView: MLNMapView, annotationCanShowCallout annotation: MLNAnnotation) -> Bool
    { true }
    func mapView(_ mapView: MLNMapView, lineWidthForPolylineAnnotation annotation: MLNPolyline)
      -> CGFloat
    { 1.8 }
    func mapView(_ mapView: MLNMapView, strokeColorForShapeAnnotation annotation: MLNShape)
      -> UIColor
    { UIColor(red: 0.52, green: 0.49, blue: 0.43, alpha: 0.68) }
    func mapView(_ mapView: MLNMapView, viewFor annotation: MLNAnnotation) -> MLNAnnotationView? {
      guard let pin = annotation as? StopPin else { return nil }
      let view =
        mapView.dequeueReusableAnnotationView(withIdentifier: "stop")
        ?? MLNAnnotationView(reuseIdentifier: "stop")
      let ink = UIColor(red: 0.17, green: 0.19, blue: 0.21, alpha: 1)
      view.bounds = CGRect(x: 0, y: 0, width: 32, height: 32)
      view.backgroundColor = .white
      view.layer.cornerRadius = 16
      view.layer.shadowColor = ink.cgColor
      view.layer.shadowRadius = 3
      view.layer.shadowOpacity = 0.20
      view.layer.shadowOffset = CGSize(width: 0, height: 2)
      let image =
        (view.viewWithTag(71) as? UIImageView)
        ?? UIImageView(frame: view.bounds.insetBy(dx: 5, dy: 5))
      image.tag = 71
      image.image = UIImage(
        named: "glyph-" + Glyph(pin.kind).name, in: .main,
        compatibleWith: UITraitCollection(userInterfaceStyle: .light))?.withRenderingMode(
          .alwaysOriginal)
      image.contentMode = .scaleAspectFit
      if image.superview == nil { view.addSubview(image) }
      view.accessibilityLabel = pin.title
      return view
    }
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
