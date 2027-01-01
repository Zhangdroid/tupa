import NoteCore
import SwiftUI
import TupaTokens
import TupaUI
import UIKit

/// The box in front of something to do. It looks like the one in every form of Tupa.
final class Tick: UIControl {
  var place: (() -> Void)?
  private let box = CALayer()
  private let sign = CAShapeLayer()
  private(set) var isDone = false
  private var wasShown = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    box.cornerRadius = TupaTokens.Radius.checkbox
    box.cornerCurve = .continuous
    box.borderWidth = 1.5
    layer.addSublayer(box)
    // The tick of the web, whose points are parts of a square.
    let points = [(0.08, 0.48), (0, 0.58), (0.38, 0.96), (1, 0.18), (0.89, 0.08), (0.37, 0.74)]
    let path = UIBezierPath()
    for (index, point) in points.enumerated() {
      let place = CGPoint(x: point.0 * 14, y: point.1 * 14)
      if index == 0 { path.move(to: place) } else { path.addLine(to: place) }
    }
    path.close()
    sign.path = path.cgPath
    sign.bounds = CGRect(x: 0, y: 0, width: 14, height: 14)
    box.addSublayer(sign)
    addAction(UIAction { [weak self] _ in self?.press() }, for: .touchUpInside)
    isAccessibilityElement = true
    registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (tick: Tick, _) in tick.paint() }
  }
  required init?(coder: NSCoder) { fatalError() }

  private func press() {
    UIImpactFeedbackGenerator(style: .light).impactOccurred()
    place?()
  }
  func show(_ done: Bool, _ words: String) {
    accessibilityLabel = words
    accessibilityTraits = done ? [.button, .selected] : .button
    guard !wasShown || done != isDone else { return }
    let isChange = wasShown
    (isDone, wasShown) = (done, true)
    paint()
    let scale = done ? 1.0 : 0.01
    if isChange, !UIAccessibility.isReduceMotionEnabled {
      let spring = CASpringAnimation(perceptualDuration: 0.3, bounce: 0.3)
      spring.keyPath = "transform.scale"
      spring.fromValue = done ? 0.01 : 1
      spring.toValue = scale
      sign.add(spring, forKey: "scale")
    }
    sign.setAffineTransform(CGAffineTransform(scaleX: scale, y: scale))
  }
  private func paint() {
    traitCollection.performAsCurrent {
      box.backgroundColor = UIColor(isDone ? Color.ink : .field).cgColor
      box.borderColor = isDone ? UIColor.clear.cgColor : Ink.outline.cgColor
      sign.fillColor = UIColor(Color.onInk).cgColor
    }
  }
  override func layoutSubviews() {
    super.layoutSubviews()
    let side = TupaTokens.Size.checkbox
    box.frame = CGRect(
      x: bounds.midX - side / 2, y: bounds.midY - side / 2, width: side, height: side)
    sign.position = CGPoint(x: side / 2, y: side / 2)
  }
}

/// Opens and closes a fold.
final class FoldArrow: UIControl {
  var place: (() -> Void)?
  private let picture = UIImageView()
  private var isOpen: Bool?

  override init(frame: CGRect) {
    super.init(frame: frame)
    picture.contentMode = .scaleAspectFit
    picture.isUserInteractionEnabled = false
    addSubview(picture)
    paint()
    addAction(UIAction { [weak self] _ in self?.place?() }, for: .touchUpInside)
    isAccessibilityElement = true
    accessibilityTraits = .button
    registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (arrow: FoldArrow, _) in
      arrow.paint()
    }
  }
  required init?(coder: NSCoder) { fatalError() }

  private func paint() { picture.image = Pictogram.image(.right, 18, traitCollection) }
  func show(isOpen: Bool, _ words: String) {
    accessibilityLabel = t(isOpen ? "fold.hide" : "fold.show")
    accessibilityValue = words
    guard isOpen != self.isOpen else { return }
    let isChange = self.isOpen != nil && !UIAccessibility.isReduceMotionEnabled
    self.isOpen = isOpen
    let turn = CGAffineTransform(rotationAngle: isOpen ? .pi / 2 : 0)
    if isChange {
      UIView.animate(springDuration: 0.3, bounce: 0.1, options: .overrideInheritedDuration) {
        self.picture.transform = turn
      }
    } else {
      picture.transform = turn
    }
  }
  override func layoutSubviews() {
    super.layoutSubviews()
    picture.bounds = CGRect(x: 0, y: 0, width: 18, height: 18)
    picture.center = CGPoint(x: bounds.midX, y: bounds.midY)
  }
}

/// An icon of Tupa for a view of UIKit.
enum Pictogram {
  private struct Key: Hashable {
    let icon: TupaIcon
    let side: CGFloat
    let isDark: Bool
  }
  private static var known: [Key: UIImage] = [:]
  static func image(_ icon: TupaIcon, _ side: CGFloat, _ traits: UITraitCollection) -> UIImage {
    let key = Key(icon: icon, side: side, isDark: traits.userInterfaceStyle == .dark)
    if let image = known[key] { return image }
    let renderer = ImageRenderer(
      content: TupaIconView(icon).frame(width: side, height: side).foregroundStyle(.ink)
        .environment(\.colorScheme, key.isDark ? .dark : .light))
    renderer.scale = 3
    let image = renderer.uiImage ?? UIImage()
    known[key] = image
    return image
  }
}

/// A record in the middle of a sentence: its icon and its name on a small ground.
enum Chip {
  static func attachment(
    _ ref: Ref, _ name: String, _ font: UIFont, _ traits: UITraitCollection, longest: CGFloat
  ) -> NSTextAttachment {
    let icon = ThingKind(type: ref.type).icon
    let side = (font.lineHeight * 0.82).rounded()
    let style = NSMutableParagraphStyle()
    style.lineBreakMode = .byTruncatingTail
    let strong = Ink.font(17, 620)
    let words = NSAttributedString(
      string: name.isEmpty ? "…" : name,
      attributes: [
        .font: strong, .foregroundColor: Ink.ink.resolvedColor(with: traits), .paragraphStyle: style,
      ])
    let wide = min(words.size().width.rounded(.up), max(40, longest - side - 18))
    let size = CGSize(width: wide + side + 18, height: strong.lineHeight.rounded(.up) + 3)
    let picture = Pictogram.image(icon, side, traits)
    let format = UIGraphicsImageRendererFormat(for: traits)
    let image = UIGraphicsImageRenderer(size: size, format: format).image { _ in
      UIColor(Color.field).resolvedColor(with: traits).setFill()
      UIBezierPath(
        roundedRect: CGRect(x: 1, y: 0, width: size.width - 2, height: size.height), cornerRadius: 9
      ).fill()
      picture.draw(in: CGRect(x: 6, y: (size.height - side) / 2, width: side, height: side))
      words.draw(in: CGRect(x: side + 10, y: 1.5, width: wide, height: strong.lineHeight + 1))
    }
    let place = NSTextAttachment()
    place.image = image
    place.bounds = CGRect(origin: CGPoint(x: 0, y: font.descender - 1.5), size: size)
    place.accessibilityLabel = name
    return place
  }
}

/// The title. It may stay empty, and then the first words of the note name it.
final class TitleBox: UITextView, UITextViewDelegate {
  /// Just before a letter comes or goes.
  var onType: ((_ isSpace: Bool) -> Void)?
  var onChange: ((String) -> Void)?
  var onFocus: (() -> Void)?
  /// The title and the words below it are taken back one after the other.
  var past: UndoManager?
  override var undoManager: UndoManager? { past }
  var onReturn: (() -> Void)?
  var onHeight: (() -> Void)?
  private let hint = UILabel()
  private var known: CGFloat = 0

  init() {
    super.init(frame: .zero, textContainer: nil)
    delegate = self
    backgroundColor = .clear
    isScrollEnabled = false
    textContainerInset = .zero
    textContainer.lineFragmentPadding = 0
    returnKeyType = .next
    tintColor = Ink.ink
    accessibilityLabel = t("note.title")
    accessibilityIdentifier = "title"
    accessibilityTraits.insert(.header)
    hint.text = t("note.title")
    hint.textColor = Ink.muted
    hint.isAccessibilityElement = false
    addSubview(hint)
    dress()
  }
  required init?(coder: NSCoder) { fatalError() }

  /// Without a title the first words name the note, so the empty line steps back.
  func dress() {
    let style = NSMutableParagraphStyle()
    style.lineSpacing = 2
    let own = Ink.font(text.isEmpty ? 20 : 31, text.isEmpty ? 640 : 760)
    typingAttributes = [.font: own, .foregroundColor: Ink.ink, .paragraphStyle: style]
    if markedTextRange == nil {
      textStorage.setAttributes(
        typingAttributes, range: NSRange(location: 0, length: textStorage.length))
    }
    hint.font = Ink.font(20, 640)
    hint.isHidden = !text.isEmpty
    hint.sizeToFit()
  }
  func show(_ title: String) {
    guard title != text, markedTextRange == nil else { return }
    text = title
    dress()
    onHeight?()
  }
  func height(_ width: CGFloat) -> CGFloat {
    max(hint.bounds.height, sizeThatFits(CGSize(width: width, height: .infinity)).height).rounded(.up)
  }
  func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText words: String)
    -> Bool
  {
    if words == "\n" {
      onReturn?()
      return false
    }
    if words.contains(where: \.isNewline) {
      insertText(words.split(whereSeparator: \.isNewline).joined(separator: " "))
      return false
    }
    let fits = text.count + words.count - range.length <= longestTitle
    // Letters that wait to become a word go back together with it.
    if fits, markedTextRange == nil { onType?(words == " ") }
    return fits
  }
  func textViewDidBeginEditing(_ view: UITextView) { onFocus?() }
  func textViewDidEndEditing(_ view: UITextView) { onFocus?() }
  func textViewDidChange(_ view: UITextView) {
    dress()
    onChange?(text)
    let now = height(bounds.width)
    if now != known {
      known = now
      onHeight?()
    }
  }
  override func layoutSubviews() {
    super.layoutSubviews()
    hint.frame.origin = .zero
  }
}
