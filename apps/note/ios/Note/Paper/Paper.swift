import NoteCore
import SwiftUI
import TupaTokens
import TupaUI
import UIKit

/// What the bars around the paper show, and what they can ask of it.
@MainActor protocol PaperOwner: AnyObject {
  /// The words changed under the hand of this person.
  func paperChanged()
  /// The cursor went elsewhere, or something about its place is different.
  func paperMoved()
  /// Enter takes the first thing in the menu, when it is open.
  func chooseFirst() -> Bool
  func open(_ ref: Ref)
  func card(_ ref: Ref, _ name: String, takeOut: @escaping () -> Void) -> UIView
  func name(of ref: Ref) -> String?
  func addPictures(_ images: [Data])
}

/// The sheet that someone writes on. The page is a row of lines, and the text view shows them. Whatever is no
/// words lies on it as a view of its own, above room that the text leaves for it.
final class Paper: UITextView, UITextViewDelegate, UIGestureRecognizerDelegate {
  weak var owner: (any PaperOwner)?
  /// Every line that is in sight, in the order of the text.
  private(set) var lines: [Line] = [Line()]
  /// Where each of them begins, and where the text ends.
  private var starts = [0, 1]
  /// What lies in folds that are closed, by the number of the fold.
  private var closed: [Int: [Line]] = [:]
  private var isBuilding = false
  private var isFollowing = false
  private let past = Past()
  /// What the next letter looks like, once someone chose it without selecting any words.
  private var nextStyle: Style?
  private var typed = ""
  /// Where the sign stands that opened the menu.
  private var menuStart: Spot?
  private var width: CGFloat = 0
  let titleBox = TitleBox()
  private let hint = UILabel()
  var footer: UIView? {
    didSet {
      oldValue?.removeFromSuperview()
      if let footer { addSubview(footer) }
    }
  }
  /// The bars above and below.
  var room = UIEdgeInsets.zero { didSet { if room != oldValue { setNeedsLayout() } } }

  private lazy var ink = Ink(
    chip: { [weak self] ref, name, font in
      Chip.attachment(
        ref, self?.owner?.name(of: ref) ?? name, font, self?.traitCollection ?? .current,
        longest: (self?.width ?? 320) - 60)
    }, height: { [weak self] in self?.height(of: $0) ?? 40 })

  init() {
    super.init(frame: .zero, textContainer: nil)
    delegate = self
    backgroundColor = .clear
    textContainer.lineFragmentPadding = 0
    contentInsetAdjustmentBehavior = .never
    alwaysBounceVertical = true
    keyboardDismissMode = .interactive
    showsVerticalScrollIndicator = false
    smartDashesType = .no
    tintColor = Ink.ink
    textDragInteraction?.isEnabled = false
    adjustsFontForContentSizeCategory = false
    accessibilityLabel = t("note.text")
    accessibilityIdentifier = "paper"
    topEdgeEffect.style = .soft
    hint.textColor = Ink.muted
    hint.isAccessibilityElement = false
    addSubview(titleBox)
    addSubview(hint)
    titleBox.onReturn = { [weak self] in
      self?.becomeFirstResponder()
      self?.select(Spot(0, 0))
    }
    titleBox.past = past
    titleBox.onType = { [weak self] isSpace in
      guard let self else { return }
      past.keep(moment, as: .typing(-1, isSpace: isSpace))
    }
    titleBox.onFocus = { [weak self] in self?.owner?.paperMoved() }
    titleBox.onHeight = { [weak self] in self?.setNeedsLayout() }
    past.onUndo = { [weak self] in self?.goBack(redo: $0) }
    let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
    tap.delegate = self
    addGestureRecognizer(tap)
    registerForTraitChanges([
      UITraitUserInterfaceStyle.self, UITraitPreferredContentSizeCategory.self,
    ]) { (paper: Paper, _) in paper.redraw() }
    build()
  }
  required init?(coder: NSCoder) { fatalError() }

  override var undoManager: UndoManager? { past }
  var canUndo: Bool { past.canUndo }

  // MARK: The page

  /// All lines, also those in closed folds.
  var whole: [Line] { lines.flatMap(whole(_:)) }
  private func whole(_ line: Line) -> [Line] {
    guard line.kind == .title, let id = line.boxes.last?.id, let inside = closed[id] else {
      return [line]
    }
    return [line] + inside.flatMap(whole(_:))
  }
  private var hiddenNumber: Int { closed.values.joined().flatMap(\.boxes).map(\.id).max() ?? 0 }

  /// Shows a page that was read. All folds are closed.
  func load(_ all: [Line]) {
    closed = [:]
    var shown = all
    // From the innermost to the outermost, so that a fold in a fold is closed too.
    for index in all.indices.reversed() where all[index].kind == .title {
      let inside = block(shown, at: index).dropFirst()
      if let id = all[index].boxes.last?.id, !inside.isEmpty {
        closed[id] = Array(shown[inside])
        shown.removeSubrange(inside)
      }
    }
    lines = shown.isEmpty ? [Line()] : shown
    menuStart = nil
    build()
    owner?.paperMoved()
  }
  func forgetPast() { past.clear() }

  private func build() {
    isBuilding = true
    let spot = selectedRange
    textStorage.setAttributedString(joinedText(lines[...]))
    count(from: 0)
    dress(lines.indices)
    isBuilding = false
    selectedRange = NSRange(location: min(spot.location, starts.last! - 1), length: 0)
    updateHint()
    setNeedsLayout()
  }
  private func joinedText(_ lines: ArraySlice<Line>) -> NSAttributedString {
    let text = NSMutableAttributedString()
    for line in lines { text.append(ink.text(line)) }
    return text
  }
  private func count(from index: Int) {
    starts.removeLast(max(0, starts.count - index - 1))
    for line in lines[index...] { starts.append(starts.last! + line.length + 1) }
  }
  /// Gives paragraphs their edges, which depend on their neighbors.
  private func dress(_ range: Range<Int>) {
    for index in range.clamped(to: lines.indices) {
      let style = Ink.paragraph(
        lines[index], before: index > 0 ? lines[index - 1] : nil,
        after: index + 1 < lines.count ? lines[index + 1] : nil)
      textStorage.addAttribute(
        .paragraphStyle, value: style,
        range: NSRange(location: starts[index], length: starts[index + 1] - starts[index]))
    }
  }

  private func index(at offset: Int) -> Int {
    var (low, high) = (0, lines.count - 1)
    while low < high {
      let middle = (low + high + 1) / 2
      if starts[middle] <= offset { low = middle } else { high = middle - 1 }
    }
    return low
  }
  private func spot(_ offset: Int) -> Spot {
    let index = index(at: offset)
    return Spot(index, min(offset - starts[index], lines[index].length))
  }
  private func offset(_ spot: Spot) -> Int {
    let index = min(max(0, spot.line), lines.count - 1)
    return starts[index] + min(spot.at, lines[index].length)
  }
  func select(_ start: Spot, _ end: Spot? = nil) {
    let from = offset(start)
    selectedRange = NSRange(location: from, length: offset(end ?? start) - from)
    follow()
  }

  var writing: Writing {
    var writing = Writing(
      lines, spot(selectedRange.location), spot(selectedRange.location + selectedRange.length))
    writing.hidden = hiddenNumber
    return writing
  }

  // MARK: Changes

  /// One thing that a person does to the page. Undo takes it back as a whole.
  func change(glides: Bool = true, _ act: (inout Writing) -> Void) {
    // The keyboard may still hold letters that are no word yet.
    if markedTextRange != nil { unmarkText() }
    let before = moment
    var next = writing
    act(&next)
    // Whatever tears the title off a closed fold must not lose what is inside.
    let end = writing.end
    let torn = lines.indices.first { index in
      let line = lines[index]
      let stays = next.lines.contains { $0.kind == .title && $0.boxes.last?.id == line.boxes.last?.id }
      return isClosed(line) && !stays
        && (next.lines.count >= lines.count || index == end.line && end.at < line.length)
    }
    if let torn {
      open(torn)
      return change(glides: glides, act)
    }
    guard next.lines != lines || next.start != writing.start || next.end != writing.end else { return }
    if next.lines != lines { past.keep(before, as: .step) }
    show(next.lines, glides: glides)
    select(next.start, next.end)
    nextStyle = nil
    menuStart = nil
    if before.lines != lines { owner?.paperChanged() }
    owner?.paperMoved()
  }

  /// Makes something else of the chosen lines. Folds among them open first, so nothing in them is left out.
  func become(_ item: MenuItem) {
    settle()
    let now = writing
    guard now.canBecome, now.item != item else { return }
    for index in (now.start.line...now.end.line).reversed() where isClosed(lines[index]) {
      open(index)
    }
    change { $0.become(item) }
  }

  /// Opens a closed fold, and the same words stay chosen.
  private func open(_ index: Int) {
    let (start, end, count) = (writing.start, writing.end, lines.count)
    toggleFold(index)
    func moved(_ spot: Spot) -> Spot {
      Spot(spot.line > index ? spot.line + lines.count - count : spot.line, spot.at)
    }
    select(moved(start), moved(end))
  }

  /// Replaces only what is different, so the rest keeps its place.
  private func show(_ next: [Line], glides: Bool) {
    guard next != lines else { return }
    let shared = zip(lines, next).prefix { $0 == $1 }.count
    let below = min(
      zip(lines.reversed(), next.reversed()).prefix { $0 == $1 }.count,
      min(lines.count, next.count) - shared)
    let old = shared..<lines.count - below
    let range = NSRange(location: starts[shared], length: starts[old.upperBound] - starts[shared])
    let text = joinedText(next[shared..<next.count - below])
    isBuilding = true
    inputDelegate?.textWillChange(self)
    textStorage.beginEditing()
    textStorage.replaceCharacters(in: range, with: text)
    lines = next
    count(from: shared)
    dress(shared - 1..<next.count - below + 1)
    textStorage.endEditing()
    inputDelegate?.textDidChange(self)
    isBuilding = false
    updateHint()
    setNeedsLayout()
    if glides { dissolve() }
  }

  private var moment: Past.Moment {
    Past.Moment(
      title: titleBox.text, lines: lines, closed: closed, start: spot(selectedRange.location))
  }
  private func goBack(redo: Bool) {
    if markedTextRange != nil { unmarkText() }
    titleBox.unmarkText()
    guard let next = past.step(redo: redo, now: moment) else { return }
    closed = next.closed
    titleBox.show(next.title)
    show(next.lines, glides: true)
    select(next.start)
    menuStart = nil
    owner?.paperChanged()
    owner?.paperMoved()
  }
  func undoLast() { goBack(redo: false) }

  /// Enter and backspace open a fold when they would tear it apart.
  private func isClosed(_ line: Line) -> Bool {
    line.kind == .title && closed[line.boxes.last?.id ?? 0] != nil
  }

  // MARK: Typing

  func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String)
    -> Bool
  {
    if isBuilding { return true }
    let end = min(range.location + range.length, starts.last! - 1)
    let (from, to) = (spot(min(range.location, end)), spot(end))
    typed = text
    if text == "\n", markedTextRange == nil {
      if query == nil || owner?.chooseFirst() != true { enter() }
      return false
    }
    let line = lines[from.line]
    if from.line == to.line, !line.isBlock, !text.contains(where: \.isNewline),
      end == range.location + range.length
    {
      if text == " ", range.length == 0, markedTextRange == nil {
        var next = writing
        if next.typedSpace() {
          change { $0 = next }
          return false
        }
      }
      // Letters that wait to become a word go back together with it.
      if markedTextRange == nil { past.keep(moment, as: .typing(from.line, isSpace: text == " ")) }
      typingAttributes = letters(at: from)
      return true
    }
    let new = text.isEmpty
      ? []
      : text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline)
        .map { Line(.text, $0.isEmpty ? [] : [Run(String($0))]) }
    change {
      ($0.start, $0.end) = (from, to)
      $0.replace(with: new)
    }
    return false
  }

  private func enter() {
    var next = writing
    if next.isCursor, next.typedLine() { return change { $0 = next } }
    let isClosed = isClosed(writing.line)
    change { $0.enter(isClosed: isClosed) }
  }

  override func deleteBackward() {
    let now = writing
    guard markedTextRange == nil, now.isCursor else { return super.deleteBackward() }
    if now.line.isBlock, now.start.at == 1 {
      change { $0.remove(now.start.line) }
    } else if now.start.at == 0 {
      if isClosed(now.line) { toggleFold(now.start.line) }
      change { $0.stepBack() }
    } else {
      super.deleteBackward()
    }
  }

  func textViewDidChange(_ view: UITextView) {
    guard !isBuilding else { return }
    let delta = textStorage.length - starts.last!
    // The starts are still those from before, so behind a new letter the cursor would count for the next line.
    let place = selectedRange.location - max(0, delta)
    let index = index(at: min(max(0, place), starts.last! - 1))
    let range = NSRange(
      location: starts[index], length: starts[index + 1] - starts[index] + delta)
    if range.length > 0, range.location + range.length <= textStorage.length,
      textStorage.mutableString.paragraphRange(for: NSRange(location: range.location, length: 0))
        == range
    {
      lines[index].runs = Ink.runs(
        textStorage, NSRange(location: range.location, length: range.length - 1))
      for next in (index + 1)..<starts.count { starts[next] += delta }
    } else {
      readAll()
    }
    updateHint()
    owner?.paperChanged()
    if markedTextRange == nil {
      var next = writing
      if typed.count == 1, "*~`".contains(typed), next.typedSign() {
        change(glides: false) { $0 = next }
      } else if typed == "-", next.line.words == "---", next.typedLine() {
        change { $0 = next }
      } else {
        lookForMenu()
      }
    }
    owner?.paperMoved()
    follow()
  }
  /// Something changed the text in a way that this does not know. The marks of the paragraphs tell the rest.
  private func readAll() {
    var all: [Line] = []
    let text = textStorage.mutableString
    var place = 0
    while place < text.length {
      let range = text.paragraphRange(for: NSRange(location: place, length: 0))
      let last = range.location + range.length - 1
      let hasEnd = text.character(at: last) == 10
      var line = (textStorage.attribute(.mark, at: last, effectiveRange: nil) as? Mark)?.line ?? Line()
      let words = NSRange(location: range.location, length: range.length - (hasEnd ? 1 : 0))
      if case .card = line.kind, words.length != 1 { line.kind = .text }
      if !line.isBlock { line.runs = Ink.runs(textStorage, words) }
      if case .card(let ref) = line.kind {
        line.runs = lines.first { $0.kind == .card(ref) }?.runs ?? []
      }
      all.append(line)
      place = range.location + range.length
    }
    let spot = selectedRange.location
    lines = all.isEmpty ? [Line()] : all
    build()
    selectedRange = NSRange(location: min(spot, starts.last! - 1), length: 0)
  }

  /// What a letter that is typed here looks like.
  private func letters(at spot: Spot) -> [NSAttributedString.Key: Any] {
    let line = lines[spot.line]
    let before = spot.at > 0 ? line.runs.part(spot.at - 1..<spot.at).last : line.runs.first
    // Behind a link or a piece of code nobody wants to go on with it.
    let goesOn = spot.at < line.length
    var run = Run("", before?.record == nil ? before?.style ?? [] : [])
    if goesOn, let after = line.runs.part(spot.at..<spot.at + 1).first, after.link == before?.link {
      run.link = before?.link
    } else if line.isProse {
      run.style.remove(.code)
    }
    if let nextStyle { run.style = nextStyle }
    var attributes = ink.attributes(line, Look(run))
    attributes[.paragraphStyle] = Ink.paragraph(
      line, before: spot.line > 0 ? lines[spot.line - 1] : nil,
      after: spot.line + 1 < lines.count ? lines[spot.line + 1] : nil)
    return attributes
  }

  func textViewDidChangeSelection(_ view: UITextView) {
    guard !isBuilding, markedTextRange == nil else { return }
    let last = starts.last! - 1
    // The very last sign only ends the last line.
    if textStorage.length == starts.last!, selectedRange.location + selectedRange.length > last {
      let from = min(selectedRange.location, last)
      selectedRange = NSRange(location: from, length: last - from)
      return
    }
    if textStorage.length == starts.last!, selectedRange.length == 0 {
      typingAttributes = letters(at: spot(selectedRange.location))
    }
    if let start = menuStart {
      let now = writing.start
      if now.line != start.line || now.at <= start.at { menuStart = nil }
    }
    owner?.paperMoved()
    setNeedsLayout()
  }

  func textViewDidBeginEditing(_ view: UITextView) { owner?.paperMoved() }
  func textViewDidEndEditing(_ view: UITextView) {
    menuStart = nil
    owner?.paperMoved()
  }

  func toggle(_ style: Style) {
    if writing.isCursor {
      var now = nextStyle ?? (typingAttributes[.look] as? Look)?.style ?? []
      if now.contains(style) { now.remove(style) } else { now.insert(style) }
      nextStyle = now
      typingAttributes = letters(at: writing.start)
      owner?.paperMoved()
    } else {
      change(glides: false) { $0.toggle(style) }
    }
  }
  /// The look of the words under the cursor.
  var style: Style {
    writing.isCursor
      ? nextStyle ?? (typingAttributes[.look] as? Look)?.style ?? [] : writing.style
  }

  // MARK: The menu behind a slash

  private func lookForMenu() {
    let now = writing
    guard now.isCursor, now.line.isProse, now.start.at > 0 else { return menuStart = nil }
    if let sign = typed.first, typed.count == 1 {
      // Behind the name of a record a slash is no part of a word.
      let before = now.line.runs.part(0..<now.start.at - 1)
        .map { $0.record == nil ? $0.text : $0.text + " " }.joined()
      if MenuQuery.sign(sign, after: before) != nil {
        menuStart = Spot(now.start.line, now.start.at - 1)
      }
    }
  }
  var query: MenuQuery? {
    guard let menuStart, isFirstResponder else { return nil }
    let now = writing
    guard now.start.line == menuStart.line, now.start.at > menuStart.at else { return nil }
    let words = now.line.runs.part(menuStart.at..<now.start.at).map(\.text).joined()
    return MenuQuery(typed: words)
  }
  /// What of it is written for good, while a keyboard for Chinese or Japanese still waits for a choice.
  var settledQuery: MenuQuery? {
    guard let query, let marked = markedTextRange else { return nil }
    let count = offset(from: marked.start, to: marked.end)
    return MenuQuery(sign: query.sign, words: String(query.words.dropLast(count)))
  }
  func settle() { if markedTextRange != nil { unmarkText() } }
  func closeMenu() {
    menuStart = nil
    owner?.paperMoved()
  }

  // MARK: Folds

  func toggleFold(_ index: Int) {
    guard lines.indices.contains(index), let id = lines[index].boxes.last?.id else { return }
    var next = lines
    var spot = writing.start
    if let inside = closed.removeValue(forKey: id) {
      next.insert(contentsOf: inside, at: index + 1)
      if spot.line > index { spot.line += inside.count }
    } else {
      let inside = block(lines, at: index).dropFirst()
      if inside.isEmpty {
        next.insert(Line(boxes: lines[index].boxes), at: index + 1)
        if spot.line > index { spot.line += 1 }
      } else {
        closed[id] = Array(lines[inside])
        next.removeSubrange(inside)
        if inside.contains(spot.line) {
          spot = Spot(index, lines[index].length)
        } else if spot.line > index {
          spot.line -= inside.count
        }
      }
    }
    show(next, glides: true)
    selectedRange = NSRange(location: offset(spot), length: 0)
  }

  // MARK: Copy and paste

  static let markdown = "one.tupa.markdown"
  private var chosen: [Line] {
    let part = writing.part
    // A closed fold goes as a whole.
    return part.count > 1 ? part.flatMap(whole(_:)) : part
  }
  override func copy(_ sender: Any?) {
    let part = chosen
    let markdown = Page("").write(part)
    let words = message(Draft(content: markdown)) { [weak self] ref, name in
      self?.owner?.name(of: ref) ?? name
    }
    UIPasteboard.general.setItems([
      ["public.utf8-plain-text": part.count == 1 ? part[0].plain : words, Self.markdown: Data(markdown.utf8)]
    ])
  }
  override func cut(_ sender: Any?) {
    copy(sender)
    change { $0.replace() }
  }
  override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
    if action == #selector(paste(_:)), UIPasteboard.general.hasImages { return true }
    return super.canPerformAction(action, withSender: sender)
  }
  override func paste(_ sender: Any?) {
    let board = UIPasteboard.general
    if let data = board.data(forPasteboardType: Self.markdown) {
      return put(String(decoding: data, as: UTF8.self))
    }
    if board.hasImages, !board.hasStrings {
      let images = board.itemProviders.isEmpty ? [] : (board.images ?? []).compactMap { $0.jpegData(compressionQuality: 0.95) }
      owner?.addPictures(images)
      return
    }
    guard let text = board.string else { return }
    if !writing.isCursor, let url = URL(string: text.trimmingCharacters(in: .whitespaces)),
      ["http", "https"].contains(url.scheme), url.host() != nil
    {
      return change(glides: false) { $0.link(url.absoluteString) }
    }
    // What an assistant or another app wrote comes with the signs of Markdown.
    put(text)
  }
  private func put(_ markdown: String) {
    let new = Page(markdown).lines
    if writing.line.isSource {
      return change { $0.replace(with: [Line(.text, [Run(markdown)])]) }
    }
    change { $0.replace(with: new) }
  }

  // MARK: Touch

  /// The record or the link under a finger.
  private func target(at point: CGPoint) -> Look? {
    guard let place = closestPosition(to: point) else { return nil }
    let offset = offset(from: beginningOfDocument, to: place)
    for one in [offset, offset - 1] where one >= 0 && one < textStorage.length {
      guard let look = textStorage.attribute(.look, at: one, effectiveRange: nil) as? Look,
        look.record != nil || look.link != nil && !isFirstResponder,
        let from = position(from: beginningOfDocument, offset: one),
        let to = position(from: from, offset: 1), let range = textRange(from: from, to: to),
        firstRect(for: range).insetBy(dx: -2, dy: -6).contains(point)
      else { continue }
      return look
    }
    return nil
  }
  override func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
    guard let tap = gesture as? UITapGestureRecognizer, tap.delegate === self else {
      return super.gestureRecognizerShouldBegin(gesture)
    }
    let point = tap.location(in: self)
    return target(at: point) != nil || isBelow(point) || isBeside(point)
  }
  func gestureRecognizer(
    _ gesture: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer
  ) -> Bool { other is UITapGestureRecognizer }
  /// The rest of the sheet is paper too.
  private func isBelow(_ point: CGPoint) -> Bool {
    footer.map { point.y < $0.frame.minY } != false && point.y > endOfText
  }
  /// Right of the last words. The system does not begin to write there in a note that was just opened.
  private func isBeside(_ point: CGPoint) -> Bool {
    guard !isFirstResponder, let last = lines.last, !last.isBlock else { return false }
    // Every line ends with a break, also the last one.
    guard let spot = position(from: beginningOfDocument, offset: max(0, starts.last! - 1)) else { return false }
    let end = caretRect(for: spot)
    return point.x > end.maxX && point.y >= end.minY && point.y <= endOfText
  }
  private var endOfText: CGFloat { contentSize.height - textContainerInset.bottom }

  @objc private func tapped(_ tap: UITapGestureRecognizer) {
    let point = tap.location(in: self)
    if let look = target(at: point) {
      if let record = look.record { return owner?.open(record) ?? () }
      if let link = look.link.flatMap(URL.init(string:)), ["http", "https", "mailto", "tel"].contains(link.scheme) {
        UIApplication.shared.open(link)
      }
      return
    }
    if isBeside(point) {
      select(Spot(lines.count - 1, lines[lines.count - 1].length))
    } else {
      goToEnd()
    }
    becomeFirstResponder()
  }
  /// Goes to an empty line at the end, or makes one.
  func goToEnd() {
    let last = lines.count - 1
    if lines[last].isBlock || lines[last].isSource || !lines[last].boxes.isEmpty {
      var next = lines
      next.append(Line())
      show(next, glides: false)
      select(Spot(last + 1, 0))
    } else {
      select(Spot(last, lines[last].length))
    }
  }

  /// A card has no cursor. It gets a ring.
  override func caretRect(for position: UITextPosition) -> CGRect {
    let offset = offset(from: beginningOfDocument, to: position)
    if !isBuilding, starts.count == lines.count + 1, lines[index(at: offset)].isBlock { return .zero }
    var rect = super.caretRect(for: position)
    // The room between the lines does not belong to the cursor.
    let height = Ink.base(lines[index(at: min(offset, starts.last! - 1))].kind).lineHeight
    if rect.height > height + 1 { rect.size.height = height }
    return rect
  }

  // MARK: What lies on the paper

  private var ticks: [Int: Tick] = [:]
  private var signs: [Int: UILabel] = [:]
  private var arrows: [Int: FoldArrow] = [:]
  private var grounds: [Int: UIView] = [:]
  private var rules: [Int: UIView] = [:]
  private(set) var grids: [Int: Grid] = [:]
  private var cards: [CardKey: UIView] = [:]
  private var heights: [CardKey: CGFloat] = [:]
  private struct CardKey: Hashable {
    let ref: Ref
    /// The same record can be in a note twice.
    let copy: Int
  }
  private let ring = UIView()

  private func height(of line: Line) -> CGFloat {
    let (left, right) = Ink.sides(line)
    let wide = max(120, width - left - right)
    switch line.kind {
    case .rule: return 9
    case .table(let table): return Grid.height(table, width: wide)
    case .card(let ref):
      let view = cards[CardKey(ref: ref, copy: 0)] ?? makeCard(ref, line.words, 0)
      return Self.fit(view, wide)
    default: return 0
    }
  }
  private static func fit(_ view: UIView, _ width: CGFloat) -> CGFloat {
    view.systemLayoutSizeFitting(
      CGSize(width: width, height: 0), withHorizontalFittingPriority: .required,
      verticalFittingPriority: .fittingSizeLevel
    ).height.rounded(.up)
  }
  private func makeCard(_ ref: Ref, _ name: String, _ copy: Int) -> UIView {
    let key = CardKey(ref: ref, copy: copy)
    let view = owner?.card(ref, name) { [weak self] in self?.takeOut(key) } ?? UIView()
    cards[key] = view
    return view
  }
  private func takeOut(_ key: CardKey) {
    var copy = 0
    for index in lines.indices {
      guard lines[index].kind == .card(key.ref) else { continue }
      if copy == key.copy { return change { $0.remove(index) } }
      copy += 1
    }
  }

  /// Every card and every name is drawn again, because a record or the look of the system changed.
  func redraw() {
    for card in cards.values { card.removeFromSuperview() }
    cards = [:]
    for grid in grids.values where !grid.isWriting { grid.removeFromSuperview() }
    grids = grids.filter { $0.value.isWriting }
    guard markedTextRange == nil else { return }
    let selected = selectedRange
    build()
    selectedRange = selected
    titleBox.dress()
  }

  override func layoutSubviews() {
    let wide = bounds.width - 40
    if wide > 0, wide != width {
      width = wide
      // Cards and tables take their height from the width.
      build()
    }
    let head = titleBox.height(wide)
    let foot = footer.map { Self.fit($0, wide) } ?? 0
    let inset = UIEdgeInsets(top: head + 14, left: 20, bottom: foot + 90, right: 20)
    if textContainerInset != inset { textContainerInset = inset }
    let isCovered = contentInset.bottom < room.bottom
    let isFreed = contentInset.bottom > room.bottom
    if contentInset != room {
      let isAtTop = contentOffset.y <= -contentInset.top + 1
      contentInset = room
      if isAtTop { contentOffset.y = -room.top }
    }
    super.layoutSubviews()
    titleBox.frame = CGRect(x: 20, y: 0, width: wide, height: head)
    place()
    if isCovered || isFollowing {
      isFollowing = false
      showCursor()
    } else if isFreed, !isFirstResponder, !isTracking, !isDecelerating {
      // The keyboard is gone and left the words higher than they need to be.
      let lowest = max(-room.top, contentSize.height + room.bottom - bounds.height)
      if contentOffset.y > lowest + 1 {
        setContentOffset(
          CGPoint(x: 0, y: lowest), animated: window != nil && !UIAccessibility.isReduceMotionEnabled)
      }
    }
    let least = bounds.height - room.top - room.bottom - foot
    footer?.frame = CGRect(x: 20, y: max(endOfText + 64, least), width: wide, height: foot)
  }

  /// What is written in comes to lie between the bars with the next layout, with a little air.
  func follow() {
    isFollowing = true
    setNeedsLayout()
  }
  /// The system wants the margin below the text in sight too, and pushes the words under the bar for it.
  override func scrollRectToVisible(_ rect: CGRect, animated: Bool) { follow() }
  private func showCursor() {
    var place = CGRect.null
    if isFirstResponder, let end = selectedTextRange?.end {
      place = super.caretRect(for: end)
    } else if let cell = grids.values.lazy.compactMap(\.active).first {
      place = cell.convert(cell.bounds, to: self)
    }
    guard !place.isNull, !place.isInfinite else { return }
    var y = max(contentOffset.y, place.maxY + 14 - bounds.height + room.bottom)
    y = max(-room.top, min(y, place.minY - 8 - room.top))
    if abs(y - contentOffset.y) > 0.5 {
      setContentOffset(
        CGPoint(x: 0, y: y), animated: window != nil && !UIAccessibility.isReduceMotionEnabled)
    }
  }

  /// Where the words of each line are that is in sight or close to it.
  private func inSight() -> [(index: Int, rect: CGRect, first: CGRect)] {
    guard let layout = textLayoutManager, let content = layout.textContentManager,
      starts.last == textStorage.length
    else { return [] }
    let bottom = bounds.maxY + 200
    let top = bounds.minY - 200
    var result: [(Int, CGRect, CGRect)] = []
    let start = layout.textLayoutFragment(
      for: CGPoint(x: 0, y: max(0, top - textContainerInset.top)))?.rangeInElement.location
    layout.enumerateTextLayoutFragments(
      from: start ?? layout.documentRange.location, options: [.ensuresLayout]
    ) { fragment in
      let offset = content.offset(from: layout.documentRange.location, to: fragment.rangeInElement.location)
      let index = index(at: offset)
      guard offset < starts.last!, starts[index] == offset else { return true }
      let origin = CGPoint(
        x: fragment.layoutFragmentFrame.minX + textContainerInset.left,
        y: fragment.layoutFragmentFrame.minY + textContainerInset.top)
      let parts = fragment.textLineFragments.filter { $0.characterRange.length > 0 }
        .map { $0.typographicBounds.offsetBy(dx: origin.x, dy: origin.y) }
      guard let first = parts.first else { return true }
      let whole = parts.dropFirst().reduce(first) { $0.union($1) }
      result.append((index, whole, first))
      return whole.minY < bottom
    }
    return result
  }

  private func place() {
    let seen = inSight()
    let left = textContainerInset.left
    var (usedTicks, usedSigns, usedArrows, usedRules, usedGrids) = (
      Set<Int>(), Set<Int>(), Set<Int>(), Set<Int>(), Set<Int>()
    )
    var usedCards = Set<CardKey>()
    var copies: [Ref: Int] = [:]
    // Records above what is in sight count too, or a second card would take the first one's place.
    for line in lines[..<(seen.first?.index ?? 0)] {
      if case .card(let ref) = line.kind { copies[ref, default: 0] += 1 }
    }
    var spans: [Int: (box: Box, depth: CGFloat, rect: CGRect)] = [:]
    var ringed: CGRect?
    let now = isFirstResponder ? writing : nil
    UIView.performWithoutAnimation {
      for (index, rect, first) in seen {
        let line = lines[index]
        let (inner, outer) = Ink.sides(line)
        let start = left + inner
        let room = CGRect(
          x: start, y: rect.minY, width: max(0, width - inner - outer), height: rect.height)
        var depth = left
        for box in line.boxes {
          let area = CGRect(x: depth, y: rect.minY, width: left + width - depth, height: rect.height)
          spans[box.id] = (box, depth, spans[box.id].map { $0.rect.union(area) } ?? area)
          depth += box.isFold ? Ink.step : Ink.padding
        }
        switch line.kind {
        case .task(let done):
          usedTicks.insert(index)
          let tick = ticks[index] ?? put(Tick(), into: &ticks, at: index)
          tick.place = { [weak self] in self?.change(glides: false) { $0.tick(index) } }
          tick.show(done, line.words.isEmpty ? t("note.box") : line.words)
          tick.frame = CGRect(
            x: start - Ink.tick - 10, y: first.midY - 22 - Ink.lead(first, line), width: 44, height: 44)
        case .point, .number:
          usedSigns.insert(index)
          let sign = signs[index] ?? put(UILabel(), into: &signs, at: index)
          if case .number(let number) = line.kind {
            sign.text = "\(number)."
          } else {
            sign.text = line.level % 2 == 0 ? "•" : "◦"
          }
          sign.font = Ink.base(line.kind)
          sign.textColor = Ink.muted
          sign.isAccessibilityElement = false
          sign.sizeToFit()
          sign.frame.origin = CGPoint(x: start - 8 - sign.bounds.width, y: first.minY)
        case .title:
          usedArrows.insert(index)
          let arrow = arrows[index] ?? put(FoldArrow(), into: &arrows, at: index)
          arrow.place = { [weak self] in self?.toggleFold(index) }
          arrow.show(isOpen: !isClosed(line), line.words)
          arrow.frame = CGRect(
            x: start - Ink.step - 14, y: first.midY - 22 - Ink.lead(first, line), width: 44, height: 44)
        case .rule:
          usedRules.insert(index)
          let rule = rules[index] ?? put(UIView(), into: &rules, at: index)
          rule.backgroundColor = UIColor(Color.line)
          rule.isUserInteractionEnabled = false
          rule.frame = CGRect(x: room.minX, y: room.midY, width: room.width, height: 1)
          if now?.start.line == index { ringed = room.insetBy(dx: 0, dy: -4) }
        case .table(let table):
          usedGrids.insert(index)
          let grid = grids[index] ?? put(Grid(paper: self), into: &grids, at: index)
          grid.show(table, at: index, ink: ink)
          // The line below the letters would make its last row higher than the others.
          grid.frame = room
          grid.frame.size.height = Grid.height(table, width: room.width)
        case .card(let ref):
          let copy = copies[ref, default: 0]
          copies[ref] = copy + 1
          let key = CardKey(ref: ref, copy: copy)
          usedCards.insert(key)
          let card = cards[key] ?? makeCard(ref, line.words, copy)
          if card.superview !== self { addSubview(card) }
          card.frame = room
          if now?.start.line == index, now?.isCursor == true { ringed = room }
        case .code, .raw:
          usedRules.insert(index)
          let ground = rules[index] ?? put(UIView(), into: &rules, at: index, below: true)
          ground.backgroundColor = UIColor(Color.field)
          ground.isUserInteractionEnabled = false
          ground.layer.cornerRadius = 20
          ground.layer.cornerCurve = .continuous
          ground.frame = CGRect(
            x: room.minX - Ink.padding, y: rect.minY - 14, width: room.width + 2 * Ink.padding,
            height: rect.height + 24)
        default: break
        }
      }
      for (id, span) in spans {
        let ground = grounds[id] ?? put(UIView(), into: &grounds, at: id, below: true)
        ground.isUserInteractionEnabled = false
        ground.layer.cornerCurve = .continuous
        switch span.box.kind {
        case .quote:
          ground.isHidden = false
          ground.layer.cornerRadius = 1.5
          ground.backgroundColor = UIColor(Color.line)
          ground.frame = CGRect(x: span.depth, y: span.rect.minY, width: 3, height: span.rect.height)
        case .callout:
          ground.isHidden = false
          ground.layer.cornerRadius = 20
          ground.backgroundColor = UIColor(Color.field)
          ground.frame = CGRect(
            x: span.depth, y: span.rect.minY - 13, width: span.rect.width, height: span.rect.height + 24)
        case .fold: ground.isHidden = true
        }
      }
      clear(&ticks, usedTicks)
      clear(&signs, usedSigns)
      clear(&arrows, usedArrows)
      clear(&rules, usedRules)
      clear(&grids, usedGrids)
      clear(&grounds, Set(spans.keys))
      for (key, card) in cards where !usedCards.contains(key) { card.removeFromSuperview() }
      ring.isHidden = ringed == nil
      if let ringed {
        if ring.superview == nil {
          ring.isUserInteractionEnabled = false
          ring.layer.borderWidth = 2.5
          ring.layer.cornerRadius = 29
          ring.layer.cornerCurve = .continuous
        }
        ring.layer.borderColor = Ink.ink.resolvedColor(with: traitCollection).cgColor
        ring.frame = ringed.insetBy(dx: -5, dy: -5)
        addSubview(ring)
      }
      placeHint(seen.first { $0.index == 0 }?.first)
    }
  }
  private func put<View: UIView>(
    _ view: View, into all: inout [Int: View], at index: Int, below: Bool = false
  ) -> View {
    all[index] = view
    if below { insertSubview(view, at: 0) } else { addSubview(view) }
    return view
  }
  private func clear<View: UIView>(_ all: inout [Int: View], _ used: Set<Int>) {
    for (index, view) in all where !used.contains(index) {
      view.removeFromSuperview()
      all[index] = nil
    }
  }

  private func updateHint() {
    hint.isHidden = !(lines.count == 1 && lines[0].isEmpty && lines[0].kind == .text)
  }
  private func placeHint(_ first: CGRect?) {
    guard !hint.isHidden, let first else { return }
    hint.font = Ink.base(.text)
    hint.text = t("note.slash")
    hint.numberOfLines = 0
    let size = hint.sizeThatFits(CGSize(width: width, height: .infinity))
    hint.frame = CGRect(origin: CGPoint(x: textContainerInset.left, y: first.minY), size: size)
  }

  /// The text view is one element for VoiceOver, so what lies on it is listed beside it, from top to bottom.
  var parts: [Any] {
    var some: [(y: CGFloat, view: UIView)] = ticks.values.map { ($0.frame.minY, $0) }
    some += arrows.values.map { ($0.frame.minY, $0) }
    some += cards.values.filter { $0.superview === self }.map { ($0.frame.minY, $0) }
    some += grids.values.flatMap { grid in grid.all.map { (grid.frame.minY + $0.frame.minY, $0) } }
    return [titleBox, self] + some.sorted { $0.y < $1.y }.map(\.view) + [footer].compactMap(\.self)
  }

  // MARK: Motion

  /// The text is one picture, so what changed dissolves into its new place.
  private func dissolve() {
    guard window != nil, !UIAccessibility.isReduceMotionEnabled else { return }
    let fade = CATransition()
    fade.type = .fade
    fade.duration = 0.18
    layer.add(fade, forKey: "words")
  }

  // MARK: Tables

  func take(_ table: Table, at index: Int, isTyping: Bool) {
    guard lines.indices.contains(index), case .table(let old) = lines[index].kind, old != table else {
      return
    }
    past.keep(moment, as: isTyping ? .typing(index, isSpace: false) : .step)
    var next = lines
    next[index].kind = .table(table)
    let wide = max(120, width - Ink.sides(next[index]).left - Ink.sides(next[index]).right)
    if Grid.height(old, width: wide) == Grid.height(table, width: wide) {
      lines = next
    } else {
      show(next, glides: false)
    }
    owner?.paperChanged()
    owner?.paperMoved()
    setNeedsLayout()
  }
  /// Goes to the line below a table, or makes one.
  func goBelow(_ index: Int) {
    var next = lines
    if index + 1 == lines.count { next.append(Line(boxes: lines[index].boxes)) }
    show(next, glides: false)
    becomeFirstResponder()
    select(Spot(index + 1, 0))
  }
  func write(in index: Int, row: Int, column: Int) {
    layoutIfNeeded()
    grids[index]?.write(row: row, column: column)
  }
  /// The cell that someone writes in.
  var cell: (index: Int, row: Int, column: Int)? {
    for (index, grid) in grids {
      if let cell = grid.cell { return (index, cell.row, cell.column) }
    }
    return nil
  }
}

extension Ink {
  /// A line of text has its room between the lines below the letters, so its middle is a little higher.
  static func lead(_ first: CGRect, _ line: Line) -> CGFloat {
    max(0, (first.height - base(line.kind).lineHeight) / 2)
  }
}

/// Everything that can be taken back. The system asks it too, when someone shakes the phone.
final class Past: UndoManager {
  struct Moment {
    let title: String
    let lines: [Line]
    let closed: [Int: [Line]]
    let start: Spot
  }
  enum Kind: Equatable {
    case step
    /// Letters in one line, one after the other, go back together, word by word. The title is line -1.
    case typing(Int, isSpace: Bool)
  }
  var onUndo: ((_ redo: Bool) -> Void)?
  private var back: [Moment] = []
  private var ahead: [Moment] = []
  private var last = Kind.step
  private var time = Date.distantPast

  override init() {
    super.init()
    // The text view would note its own steps, which know nothing of lines.
    disableUndoRegistration()
  }
  func keep(_ moment: Moment, as kind: Kind) {
    defer { (last, time) = (kind, .now) }
    ahead = []
    if case .typing(let line, let isSpace) = kind, case .typing(let before, let wasSpace) = last,
      line == before, isSpace || !wasSpace, Date.now.timeIntervalSince(time) < 2, !back.isEmpty
    { return }
    back.append(moment)
    if back.count > 300 { back.removeFirst() }
  }
  func step(redo: Bool, now: Moment) -> Moment? {
    last = .step
    if redo {
      guard let next = ahead.popLast() else { return nil }
      back.append(now)
      return next
    }
    guard let next = back.popLast() else { return nil }
    ahead.append(now)
    return next
  }
  func clear() { (back, ahead, last) = ([], [], .step) }
  override var canUndo: Bool { !back.isEmpty }
  override var canRedo: Bool { !ahead.isEmpty }
  override func undo() { onUndo?(false) }
  override func redo() { onUndo?(true) }
}
