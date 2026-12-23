#if os(iOS)
  @preconcurrency import MapLibre
  import SwiftUI
  import TupaMapStyle

  /// Where the map looks. Give it another number to move the map there.
  public struct MapView: Equatable {
    public var points: [CLLocationCoordinate2D]
    public var number: Int
    public init(_ points: [CLLocationCoordinate2D], number: Int) {
      (self.points, self.number) = (points, number)
    }
    public static func == (a: Self, b: Self) -> Bool { a.number == b.number }
  }

  /// Turns positions into points on the screen, for signs that lie over the map.
  @MainActor public struct MapPlaces {
    let map: MLNMapView
    public func point(_ place: CLLocationCoordinate2D) -> CGPoint {
      map.convert(place, toPointTo: map)
    }
  }

  /// A map in our colors to move around in, with the ways of the days as dotted lines. The signs are
  /// views of the app. It says where they go each time the map moves. They leave every touch to the
  /// map, so that a drag can begin on one, and the map says where someone tapped.
  public struct MapCanvas: UIViewRepresentable {
    let dark: Bool
    let language: String
    let ways: [[CLLocationCoordinate2D]]
    let view: MapView
    /// Room for what lies over the map.
    let room: UIEdgeInsets
    let onMove: (MapPlaces) -> Void
    /// Whether a sign is there. It answers at once, while the ground waits for a second tap.
    let isSign: (CGPoint) -> Bool
    let onTap: (CGPoint) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(
      dark: Bool, language: String, ways: [[CLLocationCoordinate2D]], view: MapView,
      room: UIEdgeInsets, onMove: @escaping (MapPlaces) -> Void,
      isSign: @escaping (CGPoint) -> Bool, onTap: @escaping (CGPoint) -> Void
    ) {
      (self.dark, self.language, self.ways) = (dark, language, ways)
      (self.view, self.room, self.onMove) = (view, room, onMove)
      (self.isSign, self.onTap) = (isSign, onTap)
    }

    private var paper: UIColor {
      dark
        ? UIColor(red: 0.102, green: 0.129, blue: 0.122, alpha: 1)
        : UIColor(red: 0.961, green: 0.941, blue: 0.898, alpha: 1)
    }

    public func makeCoordinator() -> Coordinator { Coordinator() }

    public func makeUIView(context: Context) -> MLNMapView {
      let map = Canvas(
        frame: CGRect(x: 0, y: 0, width: 400, height: 800),
        styleURL: MapStyle.file(dark: dark, language: language))
      map.delegate = context.coordinator
      map.backgroundColor = paper
      map.logoView.isHidden = true
      map.compassView.isHidden = true
      // The app names the sources itself, with links.
      map.attributionButton.isHidden = true
      map.automaticallyAdjustsContentInset = false
      map.isRotateEnabled = false
      map.isPitchEnabled = false
      let coordinator = context.coordinator
      map.onLayout = { [weak coordinator, weak map] in
        if let coordinator, let map { coordinator.laidOut(map) }
      }
      let tap = UITapGestureRecognizer(target: coordinator, action: #selector(Coordinator.tapped(_:)))
      tap.delegate = coordinator
      map.addGestureRecognizer(tap)
      return map
    }

    public func updateUIView(_ map: MLNMapView, context: Context) {
      let coordinator = context.coordinator
      let before = coordinator.canvas
      coordinator.canvas = self
      // The same map gets other colors, so it stays where someone moved it. iOS asks for both schemes
      // each time the app leaves the screen.
      if let before, before.dark != dark || before.language != language {
        map.backgroundColor = paper
        map.styleURL = MapStyle.file(dark: dark, language: language)
        return
      }
      if before?.view != view { coordinator.show(map, animated: before != nil && !reduceMotion) }
      coordinator.draw(map.style)
    }

    final class Canvas: MLNMapView {
      var onLayout: (() -> Void)?
      override func layoutSubviews() {
        super.layoutSubviews()
        onLayout?()
      }
    }

    @MainActor public final class Coordinator: NSObject, @preconcurrency MLNMapViewDelegate,
      UIGestureRecognizerDelegate
    {
      fileprivate var canvas: MapCanvas?
      private var size = CGSize.zero

      fileprivate func laidOut(_ map: MLNMapView) {
        guard map.bounds.size != size else { return }
        size = map.bounds.size
        show(map, animated: false)
      }

      fileprivate func show(_ map: MLNMapView, animated: Bool) {
        guard let canvas, size.width > 100, let bounds = bounds(of: canvas.view.points) else {
          return
        }
        let camera = map.cameraThatFitsCoordinateBounds(bounds, edgePadding: canvas.room)
        map.setCamera(
          camera, withDuration: animated ? 0.6 : 0,
          animationTimingFunction: CAMediaTimingFunction(name: .easeInEaseOut))
        if !animated { moved(map) }
      }

      fileprivate func draw(_ style: MLNStyle?) {
        guard let style, let canvas else { return }
        var ways = canvas.ways
        let lines = ways.indices.filter { ways[$0].count > 1 }.map { index in
          MLNPolylineFeature(coordinates: &ways[index], count: UInt(ways[index].count))
        }
        let shape = MLNShapeCollectionFeature(shapes: lines)
        if let known = style.source(withIdentifier: "way") as? MLNShapeSource {
          known.shape = shape
          return
        }
        let source = MLNShapeSource(identifier: "way", shape: shape, options: nil)
        style.addSource(source)
        let line = MLNLineStyleLayer(identifier: "way", source: source)
        line.lineColor = NSExpression(forConstantValue: wayColor(dark: canvas.dark))
        line.lineWidth = NSExpression(forConstantValue: 3)
        line.lineDashPattern = NSExpression(forConstantValue: [0.01, 2.2])
        line.lineCap = NSExpression(forConstantValue: "round")
        line.lineJoin = NSExpression(forConstantValue: "round")
        if let names = style.layer(withIdentifier: "sea") {
          style.insertLayer(line, below: names)
        } else {
          style.addLayer(line)
        }
      }

      private func moved(_ map: MLNMapView) { canvas?.onMove(MapPlaces(map: map)) }
      @objc fileprivate func tapped(_ tap: UITapGestureRecognizer) {
        canvas?.onTap(tap.location(in: tap.view))
      }
      public func gestureRecognizer(
        _ tap: UIGestureRecognizer, shouldRequireFailureOf other: UIGestureRecognizer
      ) -> Bool {
        guard let other = other as? UITapGestureRecognizer, other.numberOfTapsRequired > 1 else {
          return false
        }
        return canvas?.isSign(tap.location(in: tap.view)) != true
      }

      public func mapView(_ mapView: MLNMapView, didFinishLoading style: MLNStyle) { draw(style) }
      public func mapViewRegionIsChanging(_ mapView: MLNMapView) { moved(mapView) }
      public func mapView(_ mapView: MLNMapView, regionDidChangeAnimated animated: Bool) {
        moved(mapView)
      }
    }
  }

  private func wayColor(dark: Bool) -> UIColor {
    dark
      ? UIColor(red: 0.953, green: 0.945, blue: 0.914, alpha: 1)
      : UIColor(red: 0.153, green: 0.29, blue: 0.259, alpha: 1)
  }

  /// The part of the world that holds all of them. A single place shows its part of the town.
  private func bounds(of points: [CLLocationCoordinate2D]) -> MLNCoordinateBounds? {
    guard let first = points.first else { return nil }
    var (south, north, west, east) = (
      first.latitude, first.latitude, first.longitude, first.longitude
    )
    for point in points {
      (south, north) = (min(south, point.latitude), max(north, point.latitude))
      (west, east) = (min(west, point.longitude), max(east, point.longitude))
    }
    let least = 0.008
    if north - south < least {
      let more = (least - (north - south)) / 2
      (south, north) = (south - more, north + more)
    }
    if east - west < least {
      let more = (least - (east - west)) / 2
      (west, east) = (west - more, east + more)
    }
    return MLNCoordinateBounds(
      sw: CLLocationCoordinate2D(latitude: south, longitude: west),
      ne: CLLocationCoordinate2D(latitude: north, longitude: east))
  }

  /// One picture of a map, so that a page scrolls as smoothly as without it.
  public struct MapPicture: Sendable {
    public let image: UIImage
    /// The points in the picture, in the order in which they were given.
    public let points: [CGPoint]
  }

  /// Draws the part of the world between two corners. Nothing without a connection, unless the phone
  /// has seen this part before.
  @MainActor public func mapPicture(
    southWest: CLLocationCoordinate2D, northEast: CLLocationCoordinate2D, size: CGSize,
    scale: CGFloat, dark: Bool, language: String, places: [CLLocationCoordinate2D]
  ) async -> MapPicture? {
    let options = MLNMapSnapshotOptions(
      styleURL: MapStyle.file(dark: dark, language: language), camera: MLNMapCamera(), size: size)
    options.coordinateBounds = MLNCoordinateBounds(sw: southWest, ne: northEast)
    options.scale = scale
    options.showsLogo = false
    // The app says whom to thank in its own words.
    options.showsAttribution = false
    let snapshotter = MLNMapSnapshotter(options: options)
    return await withCheckedContinuation { done in
      snapshotter.start { shot, _ in
        // It has to live until here.
        withExtendedLifetime(snapshotter) {
          done.resume(
            returning: shot.map { shot in
              MapPicture(image: shot.image, points: places.map { shot.point(for: $0) })
            })
        }
      }
    }
  }
#endif
