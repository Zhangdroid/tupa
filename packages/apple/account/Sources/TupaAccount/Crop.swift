import CoreGraphics

/// Which square of a picture to keep. `packages/web/account/src/crop.ts` does the same on the web.
struct Crop: Equatable {
  static let maxZoom = 4.0
  /// The middle, as parts of the picture.
  var x: Double
  var y: Double
  /// 1 is the largest square that fits.
  var zoom: Double

  /// Faces are above the middle of a tall picture.
  static func first(in size: CGSize) -> Crop { Crop(x: 0.5, y: 0.4, zoom: 1).inside(size) }

  /// The side of the square, in points of the picture.
  func side(in size: CGSize) -> Double { min(size.width, size.height) / zoom }

  /// The nearest square that does not reach over an edge.
  func inside(_ size: CGSize) -> Crop {
    var next = self
    next.zoom = min(Self.maxZoom, max(1, zoom))
    let half = next.side(in: size) / 2
    let (w, h) = (half / size.width, half / size.height)
    next.x = min(1 - w, max(w, x))
    next.y = min(1 - h, max(h, y))
    return next
  }

  /// Moves the picture under the frame. The distance is in parts of the frame.
  func moved(right: Double, down: Double, in size: CGSize) -> Crop {
    let side = side(in: size)
    return Crop(x: x - right * side / size.width, y: y - down * side / size.height, zoom: zoom)
      .inside(size)
  }

  func rect(in size: CGSize) -> CGRect {
    let side = side(in: size)
    return CGRect(x: x * size.width - side / 2, y: y * size.height - side / 2, width: side, height: side)
  }
}
