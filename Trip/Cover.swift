import Combine
import CoreMotion
import SwiftUI

struct TripTitle: View {
  let title: String
  let width: CGFloat
  @Environment(\.dynamicTypeSize) private var dynamicType
  static func pointSize(_ title: String, width: CGFloat, scale: CGFloat = 1) -> CGFloat {
    for size: CGFloat in [44, 34, 32] {
      let font =
        UIFont(name: "Tupa-Display", size: size * scale)
        ?? UIFont.boldSystemFont(ofSize: size * scale)
      if (title as NSString).size(withAttributes: [.font: font, .kern: -size * 0.02]).width <= width
      {
        return size
      }
    }
    return 28
  }
  @ScaledMetric private var scale: CGFloat = 1
  var body: some View {
    let size = Self.pointSize(title, width: width, scale: scale)
    Text(title).font(.custom("Tupa-Display", size: size)).tracking(-size * 0.02)
      .lineLimit(dynamicType.isAccessibilitySize ? 3 : 2).fixedSize(
        horizontal: false, vertical: true
      )
      .multilineTextAlignment(.leading).frame(maxWidth: width, alignment: .leading)
      .accessibilityAddTraits(.isHeader)
  }
}

struct TravelerStack: View {
  let people: [Traveler]
  var toolbar = false
  private var diameter: CGFloat { toolbar ? 44 : 30 }
  var body: some View {
    HStack(spacing: toolbar ? -22 : -7) {
      ForEach(people.prefix(people.count > 3 ? 2 : 3)) { person in
        PersonAvatar(name: person.name, emoji: person.emoji, photo: person.photo, size: diameter)
      }
      if people.count > 3 {
        Text("+\(people.count-2)").font(.custom("Tupa-Strong", size: 12)).foregroundStyle(
          .black.opacity(0.79)
        )
        .lineLimit(1).minimumScaleFactor(0.58).frame(width: diameter, height: diameter).background(
          Color(white: 0.95), in: .circle)
      }
    }.frame(maxWidth: toolbar ? 88 : 76, alignment: .trailing).fixedSize().accessibilityElement(
      children: .ignore
    )
    .accessibilityLabel("\(people.count) travelers")
  }
}

final class Tilt: ObservableObject {
  static let shared = Tilt()
  @Published var point = CGPoint.zero
  private let manager = CMMotionManager()
  private var motion = Parallax()
  private(set) var lastWave: TimeInterval = 0
  private var owners = Set<UUID>()
  func listen(_ id: UUID, active: Bool) {
    if active { owners.insert(id) } else { owners.remove(id) }
    if owners.isEmpty {
      manager.stopDeviceMotionUpdates()
      motion = Parallax()
      point = .zero
      return
    }
    guard manager.isDeviceMotionAvailable, !manager.isDeviceMotionActive else { return }
    manager.deviceMotionUpdateInterval = 1 / 60
    manager.startDeviceMotionUpdates(to: .main) { [weak self] value, _ in
      guard let self, !owners.isEmpty, let value else { return }
      let rate = value.rotationRate
      if abs(rate.z) + abs(rate.y) > 2.6 {
        let now = Date.timeIntervalSinceReferenceDate
        if now - lastWave > 1.5 { lastWave = now }
      }
      motion.update(time: value.timestamp, pitch: rate.x, yaw: rate.y, roll: rate.z)
      let next = motion.point
      if abs(next.x - point.x) + abs(next.y - point.y) > 0.002 { point = next }
    }
  }
}

struct Landscape: View {
  let scene: String
  let code: String
  let scroll: CGFloat
  @Environment(\.accessibilityReduceMotion) var reduce
  @Environment(\.scenePhase) var phase
  @ObservedObject private var tilt = Tilt.shared
  @ViewState private var owner = UUID()
  @ViewState private var visible = false
  let seed: Double

  var body: some View {
    GeometryReader { proxy in
      let w = max(1, proxy.size.width)
      let h = max(1, min(proxy.size.height, w * 1.65))
      let ratio = h / w
      let name = scene + "-" + (ratio < 0.88 ? "wide-" : ratio < 1.42 ? "hero-" : "")
      let unit = min(min(w, h) / 280, 1)
      let letter = min(w * 0.28, h * 0.30)
      let layout = ratio < 0.88 ? 0 : ratio < 1.42 ? 1 : 2
      let assetRatio: CGFloat = [0.65, 1.15, 1.65][layout]
      // Match the ridge after aspect-fill cropping and the overscan used by plane().
      let ridge = Self.horizons[scene]?[layout] ?? 0.5
      let horizon = h / 2 + (ridge - 0.5) * max(h, w * assetRatio) * 1.17
      let y = max(letter * 0.41, horizon - letter * 0.14)
      ZStack(alignment: .topLeading) {
        plane(name + "sky", w, h, unit, -0.20)
        QuietAir(
          asset: name + "air", snow: scene == "snow", seed: seed,
          active: visible && !reduce && w > 120 && phase == .active
        )
        .frame(width: w, height: h).scaleEffect(1.17)
        .offset(x: reduce ? 0 : -tilt.point.x * unit * 4, y: reduce ? 0 : -tilt.point.y * unit * 4)
        Text(code).font(.custom("Tupa-Display", fixedSize: letter)).tracking(-letter * 0.04)
          .lineLimit(1).minimumScaleFactor(0.5).foregroundStyle(
            scene == "snow" ? .white.opacity(0.30) : .black.opacity(0.30)
          )
          .frame(width: w * 0.90, height: letter * 1.35, alignment: .leading)
          .offset(x: w * 0.05, y: y - letter * 0.675)
          .offset(x: reduce ? 0 : tilt.point.x * unit * 5, y: reduce ? 0 : tilt.point.y * unit * 5)
        plane(name + "far", w, h, unit, 0.12)
        plane(name + "middle", w, h, unit, 0.54)
        plane(name + "land", w, h, unit, 1.0)
      }.frame(width: w, height: h).clipped()
        .mask {
          if proxy.size.height > h {
            LinearGradient(
              stops: [.init(color: .white, location: 0.72), .init(color: .clear, location: 1)],
              startPoint: .top, endPoint: .bottom)
          } else {
            Rectangle()
          }
        }
    }.background(Color(red: 0.09, green: 0.13, blue: 0.19))
      .onAppear {
        visible = true
        tilt.listen(owner, active: !reduce && phase == .active)
      }
      .onChange(of: visible && !reduce && phase == .active, initial: true) { _, active in
        tilt.listen(owner, active: active)
      }
      .onDisappear {
        visible = false
        tilt.listen(owner, active: false)
      }
  }

  // Calibrated silhouette height of the first terrain plane, wide / hero / portrait.
  private static let horizons: [String: [CGFloat]] = [
    "city": [0.38, 0.40, 0.55], "coast": [0.46, 0.47, 0.61],
    "countryside": [0.43, 0.45, 0.59], "desert": [0.43, 0.44, 0.59],
    "mountains": [0.30, 0.32, 0.50], "snow": [0.48, 0.49, 0.62],
    "tropics": [0.51, 0.51, 0.65],
  ]

  private func plane(
    _ asset: String, _ width: CGFloat, _ height: CGFloat, _ unit: CGFloat, _ depth: CGFloat
  ) -> some View {
    let strength = reduce ? 0 : unit * depth
    // Reserve separate overscan for tilt and both scroll effects.
    let travel = min(1, max(-1, scroll / 340)) * min(12, height * 0.018)
    let horizontal = min(25, width * 0.08)
    let vertical = min(26, height * 0.052)
    return Image(asset).resizable().scaledToFill()
      .frame(width: width, height: height)
      .background {
        // Apply the exact same transform to the lantern and beam. No animated
        // modifier can interpolate a previous sensor sample independently.
        if scene == "coast" && asset.hasSuffix("-land") {
          Image(String(asset.dropLast(4)) + "beacon").resizable().scaledToFill()
            .frame(width: width, height: height)
            .opacity(0.68)
        }
      }
      .scaleEffect(1.17)
      .offset(
        x: strength * tilt.point.x * horizontal,
        y: strength * (tilt.point.y * vertical + travel)
      )
      .visualEffect { view, geo in
        let drift = min(1, max(-1, (390 - geo.frame(in: .global).midY) / 330))
        return view.offset(y: strength * drift * min(9, height * 0.014))
      }
  }
}

struct CoverView: View {
  let trip: Trip?
  var scroll: CGFloat = 0
  @ViewState private var loaded: URL?
  private static let cache = NSCache<NSString, UIImage>()
  private var scene: String {
    if let value = trip?.scene,
      ["coast", "city", "mountains", "countryside", "desert", "snow", "tropics"].contains(value)
    {
      return value
    }
    let name = trip?.city.lowercased() ?? ""
    if name.contains("san diego") || name.isEmpty { return "coast" }
    if name.contains("mount") || name.contains("alps") { return "mountains" }
    if let lat = trip?.latitude {
      if abs(lat) > 60 { return "snow" }
      if abs(lat) < 23.5 { return "tropics" }
    }
    return "city"
  }
  private var code: String {
    let city = trip?.city.components(separatedBy: ",").first ?? "Tupa"
    let codes = [
      "San Diego": "SAN", "San Francisco": "SFO", "Los Angeles": "LAX", "東京と京都": "京",
      "Lisbon": "LIS", "Porto": "OPO", "Iceland": "KEF", "Tokyo": "HND", "New York": "NYC",
      "Paris": "CDG", "Seville": "SVQ", "Madeira": "FNC",
    ]
    return codes[city] ?? String(city.uppercased().prefix(4))
  }
  private var photo: UIImage? {
    if let data = trip?.cover {
      let key = String(data.hashValue) as NSString
      if let image = Self.cache.object(forKey: key) { return image }
      if let image = UIImage(data: data) {
        Self.put(image, key)
        return image
      }
    }
    if let url = trip?.unsplash?.url {
      let key = url.absoluteString as NSString
      if let image = Self.cache.object(forKey: key) { return image }
      // Kept on disk too, so the cover is there at once after the app was in the background.
      if let data = try? Data(contentsOf: Self.file(url)), let image = UIImage(data: data) {
        Self.put(image, key)
        return image
      }
    }
    return nil
  }
  private static func file(_ url: URL) -> URL {
    let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("Covers", isDirectory: true)
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let name = url.absoluteString.utf8.reduce(UInt64(14_695_981_039_346_656_037)) {
      ($0 ^ UInt64($1)) &* 1_099_511_628_211
    }
    return folder.appendingPathComponent(String(name, radix: 16) + ".jpg")
  }
  private static func put(_ image: UIImage, _ key: NSString) {
    cache.totalCostLimit = 100 * 1024 * 1024
    cache.setObject(image, forKey: key, cost: Int(image.size.width * image.size.height * 4))
  }
  var body: some View {
    GeometryReader { proxy in
      let _ = loaded
      if let photo {
        PhotoPlane(image: photo, size: proxy.size, scroll: scroll)
      } else {
        Landscape(
          scene: scene, code: code, scroll: scroll, seed: Double(trip?.id.uuid.15 ?? 57) * 0.137)
      }
    }.clipped().accessibilityHidden(true)
      .task(id: trip?.unsplash?.url) {
        guard photo == nil, let url = trip?.unsplash?.url, url.scheme == "https",
          url.host == "images.unsplash.com"
        else { return }
        guard let (data, _) = try? await URLSession.shared.data(from: url),
          let image = UIImage(data: data), !Task.isCancelled
        else { return }
        let prepared = await image.byPreparingForDisplay() ?? image
        try? data.write(to: Self.file(url), options: .atomic)
        Self.put(prepared, url.absoluteString as NSString)
        loaded = url
      }
  }
}

private struct QuietAir: View {
  let asset: String
  let snow: Bool
  let seed: Double
  let active: Bool
  @ViewState private var inFrame = true
  var body: some View {
    TimelineView(.animation(minimumInterval: 1.0 / 12, paused: !active || !inFrame)) { tick in
      let t = tick.date.timeIntervalSinceReferenceDate
      let wave =
        sin(t * (0.064 + 0.009 * cos(seed)) + seed) * 0.67 + sin(t * 0.113 + seed * 3) * 0.33
      Image(asset).resizable().scaledToFill()
        .offset(x: active && !snow ? wave * 5.5 : 0)
        .opacity(snow && active ? 0.90 + 0.09 * wave : 1)
        .overlay {
          if active {
            Canvas { ctx, size in
              for i in 1...7 {
                let f = Double(i)
                let a = t * (0.23 + f * 0.026) + f * 2.91 + seed
                let c = CGPoint(
                  x: size.width * Double(i * 53 % 97) / 100,
                  y: size.height * Double(i * 37 % 39) / 100)
                let r = snow ? 1.6 : 1.15
                ctx.fill(
                  Path(ellipseIn: CGRect(x: c.x, y: c.y, width: r, height: r)),
                  with: .color(.white.opacity(0.1 + 0.1 * sin(a))))
              }
            }
          }
        }
    }.onScrollVisibilityChange(threshold: 0.01) { inFrame = $0 }.allowsHitTesting(false)
  }
}

/// A single image with spare pixels on each edge. Only the bitmap moves.
private struct PhotoPlane: View {
  let image: UIImage
  let size: CGSize
  let scroll: CGFloat
  @ObservedObject private var tilt = Tilt.shared
  @ViewState private var owner = UUID()
  @ViewState private var visible = false
  @Environment(\.scenePhase) private var phase
  @Environment(\.accessibilityReduceMotion) private var reduce
  private var active: Bool { visible && phase == .active && !reduce && size.width > 120 }
  var body: some View {
    let w = max(1, size.width)
    let h = max(1, size.height)
    let x = min(w * 0.029, 11)
    let y = min(h * 0.014, 8)
    let inset = min(h * 0.021, 14)
    let travel = min(1, max(-1, scroll / 480))
    return Image(uiImage: image).resizable().scaledToFill()
      .frame(width: w, height: h)
      .scaleEffect(reduce || w <= 120 ? 1 : 1.078)
      .offset(x: active ? tilt.point.x * x : 0, y: active ? tilt.point.y * y - inset * travel : 0)
      .visualEffect { [reduce] view, geo in
        let mid = geo.frame(in: .scrollView).midY
        let height = geo.bounds(of: .scrollView)?.height ?? 0
        let t = height > 0 ? max(-1, min(1, (height / 2 - mid) / height * 2)) : 0
        return view.offset(y: reduce || w <= 120 || travel != 0 ? 0 : t * inset)
      }
      .onAppear { visible = true }
      .onChange(of: active, initial: true) { _, on in tilt.listen(owner, active: on) }
      .onDisappear {
        visible = false
        tilt.listen(owner, active: false)
      }
  }
}
