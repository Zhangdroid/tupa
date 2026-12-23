import HomeCore
import ImageIO
import SwiftUI
import TupaRecords
import TupaTokens
import TupaUI
import UniformTypeIdentifiers

/// Small copies of photos. What was shown once is there at once the next time.
@MainActor @Observable final class Pictures {
  @ObservationIgnored private let server: DataServer
  @ObservationIgnored private let known = NSCache<NSString, UIImage>()
  @ObservationIgnored private var running: [String: Task<UIImage?, Never>] = [:]
  init(_ server: DataServer) {
    self.server = server
    known.totalCostLimit = 80_000_000
  }

  func ready(_ item: Item) -> UIImage? {
    item.assetId.flatMap { known.object(forKey: $0 as NSString) }
  }

  func small(_ item: Item) async -> UIImage? {
    guard item.isPhoto, let hash = item.assetId else { return nil }
    if let picture = ready(item) { return picture }
    if let task = running[hash] { return await task.value }
    let (server, zone, hasSmall) = (server, item.record.zoneId, item.thumbnail)
    let task = Task { () -> UIImage? in
      if hasSmall, let data = try? await server.thumbnail(hash, zone: zone) {
        return await UIImage(data: data)?.byPreparingForDisplay()
      }
      // Nobody has made one yet, so this phone does it for all devices.
      guard let data = try? await server.file(hash, zone: zone), let small = await smallCopy(data)
      else { return nil }
      try? await server.keep(thumbnail: small, of: hash, zone: zone)
      return await UIImage(data: small)?.byPreparingForDisplay()
    }
    running[hash] = task
    let picture = await task.value
    running[hash] = nil
    if let picture {
      let size = picture.size
      known.setObject(picture, forKey: hash as NSString, cost: Int(size.width * size.height * 4))
    }
    return picture
  }
}

/// A photo, or the icon of its kind.
struct Thumb: View {
  let item: Item
  var radius: CGFloat = 14
  @State private var picture: UIImage?
  @Environment(Pictures.self) private var pictures

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    shape.fill(.field)
      .overlay {
        if let picture = pictures.ready(item) ?? picture {
          Image(uiImage: picture).resizable().scaledToFill().transition(.opacity)
        } else {
          // The light stays with the kind that is chosen.
          TupaIconView(TupaIcon(rawValue: describe(item.record.type).icon) ?? .chip, lit: false)
            .frame(width: 26, height: 26).foregroundStyle(.muted)
        }
      }
      .clipShape(shape)
      .contentShape(shape)
      .animation(.easeOut(duration: 0.2), value: picture)
      .task(id: item.assetId) { picture = await pictures.small(item) }
      .accessibilityHidden(true)
  }
}

@concurrent private func smallCopy(_ data: Data) async -> Data? {
  CGImageSourceCreateWithData(data as CFData, nil).flatMap(smallCopy)
}

/// At most 64 KB, as the server asks. The short side has 320 pixels, or the long one 960.
nonisolated private func smallCopy(_ source: CGImageSource) -> Data? {
  let facts = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
  guard let width = facts?[kCGImagePropertyPixelWidth] as? Double,
    let height = facts?[kCGImagePropertyPixelHeight] as? Double, min(width, height) > 0
  else { return nil }
  let longest = min(960, 320 * max(width, height) / min(width, height))
  guard let picture = decode(source, longest: longest) else { return nil }
  for quality in [0.75, 0.55, 0.35, 0.15] {
    let data = NSMutableData()
    guard
      let target = CGImageDestinationCreateWithData(
        data, UTType.jpeg.identifier as CFString, 1, nil)
    else { return nil }
    CGImageDestinationAddImage(
      target, picture, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
    if CGImageDestinationFinalize(target), data.length <= 65_536 { return data as Data }
  }
  return nil
}

/// Upright, whatever way the phone was held.
nonisolated private func decode(_ source: CGImageSource, longest: Double) -> CGImage? {
  CGImageSourceCreateThumbnailAtIndex(
    source, 0,
    [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: longest,
    ] as CFDictionary)
}

/// Large enough for the whole screen, and never the full size of a camera.
@concurrent func pagePicture(_ data: Data) async -> UIImage? {
  CGImageSourceCreateWithData(data as CFData, nil)
    .flatMap { decode($0, longest: 2400) }.map { UIImage(cgImage: $0) }
}

/// When and where a photo was taken, and its small copy.
nonisolated func readCamera(_ data: Data) -> Uploads.Camera {
  guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return .init() }
  let notes = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
  let exif = notes?[kCGImagePropertyExifDictionary] as? [CFString: Any]
  let gps = notes?[kCGImagePropertyGPSDictionary] as? [CFString: Any]
  func text(_ key: CFString, _ notes: [CFString: Any]?) -> String? { notes?[key] as? String }

  // The satellites know the time in UTC.
  let day = text(kCGImagePropertyGPSDateStamp, gps)?.replacing(":", with: "-")
  let time = text(kCGImagePropertyGPSTimeStamp, gps)?.prefix(8)
  let satellites = day.flatMap { day in time.map { "\(day)T\($0)Z" } }
  func side(_ value: CFString, _ sign: CFString, minus: String) -> Double? {
    (gps?[value] as? Double).map { text(sign, gps) == minus ? -abs($0) : $0 }
  }
  var payload: [String: JSON] = [:]
  payload["takenAt"] = CameraNotes.takenAt(
    text(kCGImagePropertyExifDateTimeOriginal, exif),
    offset: text(kCGImagePropertyExifOffsetTimeOriginal, exif), satellites: satellites
  ).map { .string($0) }
  payload["location"] = CameraNotes.location(
    side(kCGImagePropertyGPSLatitude, kCGImagePropertyGPSLatitudeRef, minus: "S"),
    side(kCGImagePropertyGPSLongitude, kCGImagePropertyGPSLongitudeRef, minus: "W"))
  return .init(payload: payload, thumbnail: smallCopy(source))
}
