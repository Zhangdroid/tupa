import NoteCore
import SwiftUI
import TupaTokens
import TupaUI
import UIKit

// SwiftUI, the design base and the core each have something of these names.
typealias Line = NoteCore.Line
typealias Table = NoteCore.Table
typealias Note = NoteCore.Note

/// How the letters of one place look.
nonisolated final class Look: NSObject {
  let style: Style
  let link: String?
  let record: Ref?
  /// What the record was called when it was put in.
  let name: String
  init(_ run: Run) {
    (style, link, record) = (run.style, run.link, run.record)
    name = run.record == nil ? "" : run.text
  }
  override func isEqual(_ other: Any?) -> Bool {
    guard let other = other as? Look else { return false }
    return style == other.style && link == other.link && record == other.record && name == other.name
  }
  override var hash: Int { style.rawValue ^ (link?.hashValue ?? 0) ^ (record?.hashValue ?? 0) }
}
/// What the paragraph is. It lies on the sign that ends it.
final class Mark: NSObject {
  let line: Line
  init(_ line: Line) {
    var line = line
    line.runs = []
    self.line = line
  }
}
extension NSAttributedString.Key {
  static let look = NSAttributedString.Key("tupa.look")
  static let mark = NSAttributedString.Key("tupa.mark")
}

/// A break inside of a paragraph.
let softBreak = "\u{2028}"

/// Turns lines into text for a text view of the system, and back.
struct Ink {
  /// What a record in a sentence shows, with its name of today.
  let chip: (Ref, String, UIFont) -> NSTextAttachment
  /// How high something without words is.
  let height: (Line) -> CGFloat

  // MARK: Letters

  static func font(_ size: CGFloat, _ weight: CGFloat = 400) -> UIFont {
    // What is large already grows less, or a long word would not fit into its line.
    let style: UIFont.TextStyle = size >= 26 ? .title1 : size >= 20 ? .title2 : .body
    return UIFontMetrics(forTextStyle: style).scaledFont(for: plainFont(size, weight))
  }
  private static func plainFont(_ size: CGFloat, _ weight: CGFloat) -> UIFont {
    guard let family else {
      let system = UIFont.systemFont(ofSize: size, weight: weight > 600 ? .bold : .regular)
      return system.fontDescriptor.withDesign(.rounded).map { UIFont(descriptor: $0, size: size) }
        ?? system
    }
    let axis = 0x7767_6874  // wght
    let variation = UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String)
    return UIFont(
      descriptor: UIFontDescriptor(fontAttributes: [.family: family, variation: [axis: weight]]),
      size: size)
  }
  private static let family: String? = {
    let language = Bundle.main.preferredLocalizations.first ?? ""
    let isLatin = language.hasPrefix("zh-Hant") || language.hasPrefix("ja")
    return [isLatin ? TupaTokens.fontFamily + " Latin" : nil, TupaTokens.fontFamily]
      .compactMap(\.self).first(where: UIFont.familyNames.contains)
  }()
  static func mono(_ size: CGFloat) -> UIFont {
    UIFontMetrics(forTextStyle: .body).scaledFont(
      for: .monospacedSystemFont(ofSize: size, weight: .regular))
  }
  static let ink = UIColor(Color.ink)
  static let muted = UIColor(Color.muted)
  static let outline = UIColor(Color(TupaTokens.ColorValue.outline))

  static func base(_ kind: Line.Kind, bold: Bool = false) -> UIFont {
    switch kind {
    case .heading(1): font(26, bold ? 800 : 720)
    case .heading(2): font(22, bold ? 800 : 700)
    case .heading: font(18, bold ? 800 : 700)
    case .title: font(17, bold ? 800 : 650)
    case .code, .raw: mono(15)
    default: font(17, bold ? 700 : 400)
    }
  }

  func attributes(_ line: Line, _ look: Look?) -> [NSAttributedString.Key: Any] {
    let style = look?.style ?? []
    var result: [NSAttributedString.Key: Any] = [.mark: Mark(line)]
    var color = Self.ink
    if line.kind == .task(true) {
      color = Self.muted
      result[.strikethroughStyle] = NSUnderlineStyle.single.rawValue
      result[.strikethroughColor] = Self.outline
    } else if case .quote? = line.boxes.last?.kind {
      color = Self.muted
    } else if line.kind == .raw {
      color = Self.muted
    }
    result[.font] = style.contains(.code)
      ? Self.mono(15) : Self.base(line.kind, bold: style.contains(.bold))
    if style.contains(.italic), let font = result[.font] as? UIFont {
      let leaning = font.fontDescriptor.withMatrix(CGAffineTransform(a: 1, b: 0, c: 0.2, d: 1, tx: 0, ty: 0))
      result[.font] = UIFont(descriptor: leaning, size: font.pointSize)
    }
    if style.contains(.strike) { result[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
    if style.contains(.code) { result[.backgroundColor] = UIColor(Color.field) }
    if look?.link != nil {
      result[.underlineStyle] = NSUnderlineStyle.single.rawValue
      result[.underlineColor] = Self.outline
    }
    result[.foregroundColor] = color
    if let look, look.record != nil || look.link != nil || !look.style.isEmpty { result[.look] = look }
    return result
  }

  func text(_ line: Line) -> NSMutableAttributedString {
    let result = NSMutableAttributedString()
    if line.isBlock {
      let place = NSTextAttachment()
      place.image = UIImage()
      place.bounds = CGRect(x: 0, y: 0, width: 1, height: height(line))
      let sign = NSMutableAttributedString(attachment: place)
      sign.addAttributes(attributes(line, nil), range: NSRange(location: 0, length: sign.length))
      result.append(sign)
    } else {
      result.append(text(line.runs, in: line))
    }
    result.append(NSAttributedString(string: "\n", attributes: attributes(line, nil)))
    return result
  }
  func text(_ runs: [Run], in line: Line) -> NSMutableAttributedString {
    let result = NSMutableAttributedString()
    for run in runs {
      let attributes = attributes(line, Look(run))
      if let ref = run.record {
        let font = attributes[.font] as! UIFont
        let sign = NSMutableAttributedString(attachment: chip(ref, run.text, font))
        sign.addAttributes(attributes, range: NSRange(location: 0, length: sign.length))
        result.append(sign)
      } else {
        result.append(
          NSAttributedString(
            string: run.text.replacing("\n", with: softBreak), attributes: attributes))
      }
    }
    return result
  }

  static func runs(_ text: NSAttributedString, _ range: NSRange) -> [Run] {
    var runs: [Run] = []
    text.enumerateAttribute(.look, in: range) { value, part, _ in
      let look = value as? Look
      if let record = look?.record {
        // Two of the same record beside each other count as one stretch.
        for _ in 0..<part.length { runs.append(Run(look!.name, look!.style, record: record)) }
        return
      }
      // Dictation puts a picture where it still listens.
      let words = text.attributedSubstring(from: part).string.replacing("\u{FFFC}", with: "")
        .replacing(softBreak, with: "\n")
      runs.append(Run(words, look?.style ?? [], link: look?.link))
    }
    return joinedRuns(runs)
  }

  // MARK: Where a paragraph stands

  static let step: CGFloat = 26
  /// The room for a box to tick.
  static let tick: CGFloat = 37
  static let padding: CGFloat = 18

  /// How far the words are from the left and the right edge.
  static func sides(_ line: Line) -> (left: CGFloat, right: CGFloat) {
    var (left, right) = (CGFloat(line.level) * step, CGFloat(0))
    for box in line.boxes {
      switch box.kind {
      case .quote: left += padding
      case .fold: left += step
      case .callout:
        left += padding
        right += padding
      }
    }
    if case .task = line.kind { left += tick } else if line.isItem { left += step }
    if line.isSource { (left, right) = (left + padding, right + padding) }
    return (left, right)
  }

  static func paragraph(_ line: Line, before: Line?, after: Line?) -> NSParagraphStyle {
    let style = NSMutableParagraphStyle()
    let (left, right) = sides(line)
    (style.headIndent, style.firstLineHeadIndent, style.tailIndent) = (left, left, -right)
    style.lineSpacing = line.isBlock ? 0 : 5
    /// The room between two lines. Half of it belongs to each, but the system counts it below.
    func gap(_ a: Line, _ b: Line) -> CGFloat {
      var gap: CGFloat = 12
      if a.isItem && b.isItem || a.level > 0 || b.level > 0 { gap = 5 }
      if case .task = a.kind, case .task = b.kind { gap = 11 }
      if case .heading = b.kind { gap = 26 }
      if case .heading = a.kind { gap = 8 }
      if a.isBlock || b.isBlock { gap = 16 }
      if a.kind == .rule || b.kind == .rule { gap = 14 }
      // A box has room around its words.
      let (own, next) = (Set(a.boxes.map(\.id)), Set(b.boxes.map(\.id)))
      for (one, others) in [(a, next), (b, own)] {
        for box in one.boxes where !others.contains(box.id) {
          if case .callout = box.kind { gap += 14 }
        }
        if one.isSource { gap += 16 }
      }
      return gap
    }
    style.paragraphSpacing = after.map { gap(line, $0) } ?? 0
    if before == nil {
      if line.isSource { style.paragraphSpacingBefore = 16 }
      if case .callout? = line.boxes.first?.kind { style.paragraphSpacingBefore += 14 }
    }
    return style
  }
}

/// Neighbors of one look become one.
func joinedRuns(_ runs: [Run]) -> [Run] { runs.part(0..<runs.length) }
