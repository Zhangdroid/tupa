import Foundation

#if canImport(ImageIO)
  import CoreGraphics
  import ImageIO
#endif

/// A picture of the person's own, fit to keep in a record: an upright JPEG that no longer says where
/// and when it was taken.
public struct OwnPicture: Hashable, Sendable {
  public let file: Data
  public let width: Int
  public let height: Int
  /// Stands in while the picture loads.
  public let color: String

  public init(file: Data, width: Int, height: Int, color: String) {
    (self.file, self.width, self.height, self.color) = (file, width, height, color)
  }

  /// Draws a picture again so that its longer side is at most `longest`. The default is wide enough
  /// for a large screen, and small enough to send over a phone network. `part` keeps only that
  /// much of it. Nil if it can't be read.
  public init?(_ data: Data, longest: Int = 2400, part: PicturePart? = nil) {
    #if canImport(ImageIO)
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: longest,
      ]
      guard let source = CGImageSourceCreateWithData(data as CFData, nil),
        let whole = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
        let picture = part.map({ part in
          let (wide, high) = (Double(whole.width), Double(whole.height))
          return whole.cropping(
            to: CGRect(
              x: part.rect.minX * wide, y: part.rect.minY * high,
              width: part.rect.width * wide, height: part.rect.height * high
            ).integral)
        }) ?? .some(whole)
      else { return nil }
      let scale = min(1, Double(longest) / Double(max(picture.width, picture.height)))
      let width = max(1, Int((Double(picture.width) * scale).rounded()))
      let height = max(1, Int((Double(picture.height) * scale).rounded()))
      guard let page = canvas(width, height), let dot = canvas(1, 1) else { return nil }
      let area = CGRect(x: 0, y: 0, width: width, height: height)
      // JPEG has no transparency and would show black.
      page.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
      page.fill(area)
      page.interpolationQuality = .high
      page.draw(picture, in: area)
      guard let drawn = page.makeImage() else { return nil }
      dot.interpolationQuality = .high
      dot.draw(drawn, in: CGRect(x: 0, y: 0, width: 1, height: 1))
      guard let average = dot.data?.assumingMemoryBound(to: UInt8.self) else { return nil }
      let file = NSMutableData()
      guard
        let target = CGImageDestinationCreateWithData(file, "public.jpeg" as CFString, 1, nil)
      else { return nil }
      CGImageDestinationAddImage(
        target, drawn, [kCGImageDestinationLossyCompressionQuality: 0.84] as CFDictionary)
      guard CGImageDestinationFinalize(target) else { return nil }
      self.init(
        file: file as Data, width: width, height: height,
        color: "#" + (0..<3).map { String(format: "%02x", average[$0]) }.joined())
    #else
      return nil
    #endif
  }
}

#if canImport(ImageIO)
  private func canvas(_ width: Int, _ height: Int) -> CGContext? {
    CGColorSpace(name: CGColorSpace.sRGB).flatMap {
      CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: $0,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    }
  }
#endif
