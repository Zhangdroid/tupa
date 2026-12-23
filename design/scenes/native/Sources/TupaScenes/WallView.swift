#if os(iOS)
  import MetalKit
  import SwiftUI

  /// What stands in an opening of a `Wall`, as `design/scenes/src/wall/view.ts` has it. Two with the
  /// same name are the same.
  public struct WallView: Equatable {
    fileprivate enum Look {
      case thing(solid: CGPath, lit: CGPath)
      case figure(CGImage)
    }
    let name: String
    fileprivate let look: Look
    var isPerson: Bool { if case .figure = look { true } else { false } }
    public static func == (one: Self, other: Self) -> Bool { one.name == other.name }

    /// A thing of stone with a light in it. Its shapes are drawn on a grid of 24 by 24.
    public static func thing(_ name: String, solid: CGPath, lit: CGPath) -> Self {
      Self(name: "thing " + name, look: .thing(solid: solid, lit: lit))
    }

    /// Someone who is an emoji. Their own colors stay.
    @MainActor public static func face(_ text: String) -> Self? {
      figure("face " + text) {
        let side = WallSheet.side
        let words = NSAttributedString(
          string: text, attributes: [.font: UIFont.systemFont(ofSize: side * 0.8)])
        let size = words.size()
        let drawn = picture { _ in
          words.draw(at: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2))
        }
        // It stands on the sill, wherever the font puts it.
        guard let from = drawn.cgImage, let low = lowest(in: from) else { return nil }
        return picture { _ in drawn.draw(at: CGPoint(x: 0, y: side - 1 - low)) }
      }
    }

    /// Someone with a photo.
    @MainActor public static func photo(_ data: Data) -> Self? {
      figure("photo \(data.hashValue)") {
        guard let photo = UIImage(data: data) else { return nil }
        let side = WallSheet.side
        let scale = side / min(photo.size.width, photo.size.height)
        let size = CGSize(width: photo.size.width * scale, height: photo.size.height * scale)
        return picture { context in
          context.cgContext.addEllipse(in: CGRect(x: 0, y: 0, width: side, height: side))
          context.cgContext.clip()
          photo.draw(
            in: CGRect(
              origin: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2), size: size))
        }
      }
    }

    @MainActor private static var known: (name: String, view: Self)?
    @MainActor private static func figure(_ name: String, _ draw: () -> UIImage?) -> Self? {
      if let known, known.name == name { return known.view }
      guard let image = draw()?.cgImage else { return nil }
      let view = Self(name: name, look: .figure(image))
      known = (name, view)
      return view
    }

    @MainActor private static func picture(_ draw: (UIGraphicsImageRendererContext) -> Void)
      -> UIImage
    {
      let format = UIGraphicsImageRendererFormat()
      (format.scale, format.opaque, format.preferredRange) = (1, false, .standard)
      let size = CGSize(width: WallSheet.side, height: WallSheet.side)
      return UIGraphicsImageRenderer(size: size, format: format).image(actions: draw)
    }

    /// The last row that is not clear.
    private static func lowest(in image: CGImage) -> CGFloat? {
      let side = Int(WallSheet.side)
      guard let pixels = WallSheet.canvas(side, side) else { return nil }
      pixels.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
      guard let data = pixels.data?.assumingMemoryBound(to: UInt8.self) else { return nil }
      let last = stride(from: side * side - 1, through: 0, by: -1).first { data[$0 * 4 + 3] > 127 }
      return last.map { CGFloat($0 / side) }
    }
  }

  /// All that stands in the openings of one wall, side by side, for the shader.
  enum WallSheet {
    static let columns = 5
    static let rows = 4
    static let side: CGFloat = 320

    static func canvas(_ width: Int, _ height: Int) -> CGContext? {
      CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
        space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    }

    static func texture(of views: [WallView?], device: any MTLDevice) -> (any MTLTexture)? {
      guard views.contains(where: { $0 != nil }) else { return nil }
      let side = Int(side)
      let texture = make(device, side * columns, side * rows)
      for (index, view) in views.prefix(columns * rows).enumerated() {
        guard let view, let canvas = canvas(side, side) else { continue }
        switch view.look {
        case .figure(let image):
          canvas.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
        case .thing(let solid, let lit): relief(of: solid, lit, on: canvas)
        }
        guard let data = canvas.data else { continue }
        texture?.replace(
          region: MTLRegionMake2D(index % columns * side, index / columns * side, side, side),
          mipmapLevel: 0, withBytes: data, bytesPerRow: side * 4)
      }
      return texture
    }

    /// For a wall with nothing in its windows.
    @MainActor static func empty(_ device: any MTLDevice) -> (any MTLTexture)? {
      if blank == nil { blank = make(device, 1, 1) }
      return blank
    }
    @MainActor private static var blank: (any MTLTexture)?

    private static func make(_ device: any MTLDevice, _ width: Int, _ height: Int) -> (
      any MTLTexture
    )? {
      device.makeTexture(
        descriptor: .texture2DDescriptor(
          pixelFormat: .rgba8Unorm, width: width, height: height, mipmapped: false))
    }

    /// Red says how thick the thing is, green where its light comes through, blue where it is at all.
    private static func relief(of solid: CGPath, _ lit: CGPath, on canvas: CGContext) {
      let side = canvas.width
      guard let light = self.canvas(side, side) else { return }
      for (context, path) in [(canvas, solid), (light, lit)] {
        // The grid begins at the top.
        context.translateBy(x: 0, y: CGFloat(side))
        context.scaleBy(x: CGFloat(side) / 24, y: -CGFloat(side) / 24)
        context.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
        context.addPath(path)
        context.fillPath()
      }
      guard let body = canvas.data?.assumingMemoryBound(to: UInt8.self),
        let shine = light.data?.assumingMemoryBound(to: UInt8.self)
      else { return }
      let far = depths(side) { body[$0 * 4 + 3] > 127 }
      // How far in from its edge a shape gets thicker, on the grid.
      let round = Float(side) / 24 * 2.2
      for at in 0..<side * side {
        let near = min(1, far[at] / round)
        body[at * 4 + 2] = body[at * 4 + 3]
        body[at * 4] = UInt8(255 * (1 - (1 - near) * (1 - near)).squareRoot())
        body[at * 4 + 1] = shine[at * 4 + 3]
        body[at * 4 + 3] = 255
      }
    }

    /// How far each pixel lies inside, by walking over the picture twice.
    static func depths(_ side: Int, isInside: (Int) -> Bool) -> [Float] {
      var far = (0..<side * side).map { isInside($0) ? Float(1000) : 0 }
      let slant = Float(2).squareRoot()
      far.withUnsafeMutableBufferPointer { far in
        for y in 1..<side - 1 {
          for x in 1..<side - 1 {
            let at = y * side + x
            far[at] = min(
              far[at], far[at - 1] + 1, far[at - side] + 1, far[at - side - 1] + slant,
              far[at - side + 1] + slant)
          }
        }
        for y in (1..<side - 1).reversed() {
          for x in (1..<side - 1).reversed() {
            let at = y * side + x
            far[at] = min(
              far[at], far[at + 1] + 1, far[at + side] + 1, far[at + side + 1] + slant,
              far[at + side - 1] + slant)
          }
        }
      }
      return far
    }
  }
#endif
