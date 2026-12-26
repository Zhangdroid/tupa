import Foundation

/// The largest part of a picture that has one point in its middle, in parts of the picture. Every
/// screen cuts a picture around its middle, a phone more at the sides and a computer more above and
/// below, so the point is in sight on all of them. `packages/app-web/src/photo/middle.ts` does the
/// same.
public struct PicturePart: Hashable, Sendable {
  public let rect: CGRect
  /// Closer to an edge, too little of the picture would be left.
  private static let edge = 0.2

  public init(around x: Double, _ y: Double) {
    func inside(_ value: Double) -> Double { min(1 - Self.edge, max(Self.edge, value)) }
    let (x, y) = (inside(x), inside(y))
    let (w, h) = (min(x, 1 - x), min(y, 1 - y))
    rect = CGRect(x: x - w, y: y - h, width: 2 * w, height: 2 * h)
  }

  /// Where the whole picture stands in a window that shows only this part of it.
  public func place(of picture: CGSize, in window: CGSize) -> CGRect {
    let part = CGSize(width: rect.width * picture.width, height: rect.height * picture.height)
    let scale = max(window.width / part.width, window.height / part.height)
    return CGRect(
      x: window.width / 2 - rect.midX * picture.width * scale,
      y: window.height / 2 - rect.midY * picture.height * scale,
      width: picture.width * scale, height: picture.height * scale)
  }
}
