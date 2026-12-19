import AppKit

// App Store screenshots for Tupa Trip, in the app's own look: the illustrated sky gradients,
// soft clouds and stars, the Tupa display and text faces, and the app screen as a glass-rimmed card.
//
// usage: render <copy.json> <raw dir> <out dir> <lang>
//   raw dir holds <lang>/<shot>.png simulator captures (portrait iPhone).
//   copy.json: { "<lang>": [ { "shot": "01", "sky": "dawn|day|dusk|night", "tag": "…", "head": "…\n…", "sub": "…" } ] }
// Output: <out>/<lang>/<index>.png at 1320×2868 (6.9" iPhone).
let a = CommandLine.arguments
let copyAll = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: a[1])))
  as! [String: [[String: String]]]
let rawDir = a[2], outRoot = a[3], lang = a[4]
let W: CGFloat = 1320, H: CGFloat = 2868
let outDir = "\(outRoot)/\(lang)"
try? FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)
let cjk = ["zh-Hans", "zh-Hant", "ja", "ko"].contains(lang)

let fonts = URL(fileURLWithPath: a[1]).deletingLastPathComponent().appendingPathComponent("../Fonts")
for f in ["Tupa-Display", "Tupa-Strong", "Tupa-Text"] {
  CTFontManagerRegisterFontsForURL(fonts.appendingPathComponent("\(f).ttf") as CFURL, .process, nil)
}

func rgb(_ r: Double, _ g: Double, _ b: Double, _ a: CGFloat = 1) -> NSColor {
  NSColor(srgbRed: r, green: g, blue: b, alpha: a)
}
// The app's sky gradients (Shared/Sky.swift).
let skies: [String: [(NSColor, CGFloat)]] = [
  "dawn": [(rgb(0.1804, 0.2196, 0.3882), 0), (rgb(0.4314, 0.3765, 0.5373), 0.36),
           (rgb(0.7843, 0.5569, 0.5176), 0.68), (rgb(0.9373, 0.7569, 0.6275), 0.9), (rgb(0.9725, 0.8549, 0.7529), 1)],
  "day": [(rgb(0.1608, 0.3490, 0.5804), 0), (rgb(0.3098, 0.5098, 0.7412), 0.38),
          (rgb(0.5451, 0.7059, 0.8627), 0.72), (rgb(0.7686, 0.8627, 0.9412), 0.92), (rgb(0.8627, 0.9176, 0.9608), 1)],
  "dusk": [(rgb(0.1020, 0.0863, 0.2431), 0), (rgb(0.2745, 0.1765, 0.3961), 0.34),
           (rgb(0.6078, 0.2902, 0.4510), 0.66), (rgb(0.8745, 0.4902, 0.3686), 0.88), (rgb(0.9490, 0.6745, 0.4784), 1)],
  "night": [(rgb(0.0157, 0.0275, 0.0706), 0), (rgb(0.0431, 0.0784, 0.1804), 0.44),
            (rgb(0.0824, 0.1451, 0.2941), 0.8), (rgb(0.1294, 0.2118, 0.3843), 1)],
]

func cjkFont(_ size: CGFloat, _ heavy: Bool) -> NSFont {
  let name: String
  switch lang {
  case "zh-Hans": name = heavy ? "PingFangSC-Semibold" : "PingFangSC-Regular"
  case "zh-Hant": name = heavy ? "PingFangTC-Semibold" : "PingFangTC-Regular"
  case "ja": name = heavy ? "HiraginoSans-W7" : "HiraginoSans-W4"
  default: name = heavy ? "AppleSDGothicNeo-Bold" : "AppleSDGothicNeo-Regular"
  }
  return NSFont(name: name, size: size)!
}
func headFont(_ s: CGFloat) -> NSFont { cjk ? cjkFont(s, true) : NSFont(name: "Tupa-Display", size: s)! }
func bodyFont(_ s: CGFloat) -> NSFont { cjk ? cjkFont(s, false) : NSFont(name: "Tupa-Text", size: s)! }
func tagFont(_ s: CGFloat) -> NSFont { cjk ? cjkFont(s, true) : NSFont(name: "Tupa-Strong", size: s)! }

func attr(_ s: String, _ f: NSFont, _ c: NSColor, lh: CGFloat = 1, kern: CGFloat = 0) -> NSAttributedString {
  let p = NSMutableParagraphStyle()
  p.lineHeightMultiple = lh
  p.lineBreakMode = .byWordWrapping
  if lang == "ko" { p.lineBreakStrategy = .hangulWordPriority }
  return NSAttributedString(string: s, attributes: [.font: f, .foregroundColor: c, .paragraphStyle: p, .kern: kern])
}
func size(_ s: NSAttributedString, _ w: CGFloat) -> CGSize {
  s.boundingRect(with: CGSize(width: w, height: 4000), options: [.usesLineFragmentOrigin, .usesFontLeading]).size
}
@discardableResult
func draw(_ s: NSAttributedString, x: CGFloat, y: CGFloat, w: CGFloat) -> CGFloat {
  let h = ceil(size(s, w).height)
  s.draw(with: CGRect(x: x, y: y, width: w, height: h + 4), options: [.usesLineFragmentOrigin, .usesFontLeading])
  return h
}
/// Widest single line of a multi-line string at this font.
func widest(_ s: String, _ f: NSFont) -> CGFloat {
  s.split(separator: "\n").map { attr(String($0), f, .white).size().width }.max() ?? 0
}

var rng = SystemRandomNumberGenerator()
struct Seeded: RandomNumberGenerator {
  var state: UInt64
  mutating func next() -> UInt64 {
    state = state &* 6364136223846793005 &+ 1442695040888963407
    return state
  }
}

func cloud(_ ctx: CGContext, x: CGFloat, y: CGFloat, w: CGFloat, alpha: CGFloat) {
  // Flat, rounded clouds like the illustrated covers: a base capsule with two bumps.
  ctx.setFillColor(NSColor.white.withAlphaComponent(alpha).cgColor)
  let h = w * 0.22
  ctx.addPath(CGPath(roundedRect: CGRect(x: x, y: y, width: w, height: h), cornerWidth: h / 2, cornerHeight: h / 2, transform: nil))
  ctx.addEllipse(in: CGRect(x: x + w * 0.18, y: y + h * 0.35, width: w * 0.34, height: w * 0.3))
  ctx.addEllipse(in: CGRect(x: x + w * 0.42, y: y + h * 0.2, width: w * 0.42, height: w * 0.4))
  ctx.fillPath()
}

let copy = copyAll[lang]!
for (i, slide) in copy.enumerated() {
  let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: Int(W), pixelsHigh: Int(H), bitsPerSample: 8, samplesPerPixel: 4,
    hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  let ctx = NSGraphicsContext(bitmapImageRep: rep)!.cgContext
  ctx.translateBy(x: 0, y: H)
  ctx.scaleBy(x: 1, y: -1)
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: true)
  let skyName = slide["sky"] ?? "dusk"
  let stops = skies[skyName]!
  let gradient = CGGradient(
    colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: stops.map { $0.0.cgColor } as CFArray,
    locations: stops.map { $0.1 })!
  ctx.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: 0, y: H), options: [])

  var seed = Seeded(state: UInt64(i + 1) * 7919)
  if skyName == "night" || skyName == "dusk" || skyName == "dawn" {
    for _ in 0..<46 {
      let x = CGFloat.random(in: 0...W, using: &seed), y = CGFloat.random(in: 0...(H * 0.42), using: &seed)
      let r = CGFloat.random(in: 2...5, using: &seed)
      ctx.setFillColor(NSColor.white.withAlphaComponent(CGFloat.random(in: 0.25...0.7, using: &seed)).cgColor)
      ctx.fillEllipse(in: CGRect(x: x, y: y, width: r, height: r))
    }
  }
  // A low sun or moon, half hidden by the screen.
  let disc: NSColor = skyName == "night" ? rgb(0.93, 0.92, 0.85, 0.85) : rgb(1, 0.93, 0.8, 0.55)
  ctx.setFillColor(disc.cgColor)
  let side = i % 2 == 0
  ctx.fillEllipse(in: CGRect(x: side ? 920 : 90, y: 1060, width: 300, height: 300))
  cloud(ctx, x: side ? -120 : 820, y: 990, w: 620, alpha: 0.13)
  cloud(ctx, x: side ? 860 : -60, y: 1240, w: 520, alpha: 0.10)

  // Text block.
  let margin: CGFloat = 110, textW = W - margin * 2
  var y: CGFloat = 190
  let tag = slide["tag"] ?? ""
  y += draw(attr(cjk ? tag : tag.uppercased(), tagFont(38), NSColor.white.withAlphaComponent(0.72), kern: cjk ? 2 : 5), x: margin, y: y, w: textW)
  y += 34
  let head = slide["head"] ?? ""
  var hs: CGFloat = cjk ? 112 : 124
  while widest(head, headFont(hs)) > textW && hs > 60 { hs -= 2 }
  y += draw(attr(head, headFont(hs), .white, lh: cjk ? 1.12 : 1.0), x: margin, y: y, w: textW + 4)
  y += 40
  y += draw(attr(slide["sub"] ?? "", bodyFont(cjk ? 44 : 48), NSColor.white.withAlphaComponent(0.82), lh: 1.18), x: margin, y: y, w: textW)

  // The screen, bleeding off the bottom edge.
  let raw = NSImage(contentsOfFile: "\(rawDir)/\(lang)/\(slide["shot"]!).png")!
  let sw: CGFloat = 1060
  let sh = sw * raw.size.height / raw.size.width
  let top = max(y + 110, 880)
  let frame = CGRect(x: (W - sw) / 2, y: top, width: sw, height: sh)
  let radius: CGFloat = 118
  let path = CGPath(roundedRect: frame, cornerWidth: radius, cornerHeight: radius, transform: nil)
  ctx.saveGState()
  ctx.setShadow(offset: CGSize(width: 0, height: 30), blur: 90, color: NSColor.black.withAlphaComponent(0.35).cgColor)
  ctx.addPath(path)
  ctx.setFillColor(NSColor.black.cgColor)
  ctx.fillPath()
  ctx.restoreGState()
  ctx.saveGState()
  ctx.addPath(path)
  ctx.clip()
  raw.draw(in: frame, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
  ctx.restoreGState()
  // Glass rim.
  let rim = CGPath(roundedRect: frame.insetBy(dx: -9, dy: -9), cornerWidth: radius + 9, cornerHeight: radius + 9, transform: nil)
  ctx.addPath(rim)
  ctx.setStrokeColor(NSColor.white.withAlphaComponent(0.32).cgColor)
  ctx.setLineWidth(14)
  ctx.strokePath()

  NSGraphicsContext.restoreGraphicsState()
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(outDir)/\(String(format: "%02d", i + 1)).png"))
  print("\(lang) \(i + 1)")
}
