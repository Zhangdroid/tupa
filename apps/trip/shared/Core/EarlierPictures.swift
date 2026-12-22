import Foundation

#if canImport(ImageIO)
  import CoreGraphics
  import ImageIO
#endif

/// A picture of the first Trip, made fit to keep.
struct EarlierPicture: Sendable {
  let file: Data
  let cover: TripCover
}

/// Draws a picture again as an upright JPEG whose longer side is at most `longest`. The first Trip
/// kept covers as they came from the photo library: large, often HEIC, and with the place where
/// they were taken. Returns nil if this is not a picture.
func redraw(_ data: Data, longest: Int) -> EarlierPicture? {
  #if canImport(ImageIO)
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: longest,
    ]
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let picture = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
      let page = canvas(picture.width, picture.height), let dot = canvas(1, 1)
    else { return nil }
    let area = CGRect(x: 0, y: 0, width: picture.width, height: picture.height)
    // JPEG has no transparency and would show black.
    page.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
    page.fill(area)
    page.draw(picture, in: area)
    guard let drawn = page.makeImage() else { return nil }
    dot.interpolationQuality = .high
    dot.draw(drawn, in: CGRect(x: 0, y: 0, width: 1, height: 1))
    guard let average = dot.data?.assumingMemoryBound(to: UInt8.self) else { return nil }
    let color = "#" + (0..<3).map { String(format: "%02x", average[$0]) }.joined()
    let file = NSMutableData()
    guard
      let target = CGImageDestinationCreateWithData(file, "public.jpeg" as CFString, 1, nil)
    else { return nil }
    CGImageDestinationAddImage(
      target, drawn, [kCGImageDestinationLossyCompressionQuality: 0.84] as CFDictionary)
    guard CGImageDestinationFinalize(target) else { return nil }
    return EarlierPicture(
      file: file as Data,
      cover: TripCover(width: picture.width, height: picture.height, color: color))
  #else
    return nil
  #endif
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
