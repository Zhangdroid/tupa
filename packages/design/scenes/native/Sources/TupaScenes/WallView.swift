#if os(iOS)
  import MetalKit
  import SwiftUI

  /// What one sees in an opening of a `Wall`, as `packages/design/scenes/src/wall/view.ts` has it. Two with the
  /// same name are the same.
  public struct WallView: Equatable {
    let name: String
    let isPerson: Bool
    fileprivate let image: CGImage
    public static func == (one: Self, other: Self) -> Bool { one.name == other.name }

    /// The scene in `packages/design/scenes/views` that has the name of an icon.
    @MainActor public static func scene(_ name: String) -> Self? {
      if let known = scenes[name] { return known }
      guard
        let file = Bundle.module.url(
          forResource: name, withExtension: "webp", subdirectory: "Views"),
        let image = UIImage(contentsOfFile: file.path)?.cgImage
      else {
        assertionFailure("There is no scene for \(name) in packages/design/scenes/views.")
        return nil
      }
      let view = Self(name: "scene " + name, isPerson: false, image: image)
      scenes[name] = view
      return view
    }
    @MainActor private static var scenes: [String: Self] = [:]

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
      let view = Self(name: name, isPerson: true, image: image)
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

  /// What is in the openings of one wall, side by side, for the shader. Each place is 1.5 times as tall
  /// as wide, and someone stands in the upper part of theirs.
  enum WallSheet {
    static let columns = 5
    static let rows = 4
    /// The width of a place, in pixels.
    static let side: CGFloat = 320

    static func canvas(_ width: Int, _ height: Int) -> CGContext? {
      CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
        space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    }

    static func texture(of views: [WallView?], device: any MTLDevice) -> (any MTLTexture)? {
      guard views.contains(where: { $0 != nil }) else { return nil }
      let (width, height) = (Int(side), Int(side * 1.5))
      let texture = make(device, width * columns, height * rows)
      for (index, view) in views.prefix(columns * rows).enumerated() {
        let tall = view?.isPerson == true ? width : height
        guard let view, let canvas = canvas(width, tall) else { continue }
        canvas.draw(view.image, in: CGRect(x: 0, y: 0, width: width, height: tall))
        guard let data = canvas.data else { continue }
        texture?.replace(
          region: MTLRegionMake2D(index % columns * width, index / columns * height, width, tall),
          mipmapLevel: 0, withBytes: data, bytesPerRow: width * 4)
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
  }
#endif
