import NoteCore
import SwiftUI
import TupaTokens
import UIKit

/// A table. Each cell holds a line of words. A wide one scrolls by itself, and the page stays where it is.
final class Grid: UIView, UIScrollViewDelegate {
  private weak var paper: Paper?
  private let scroll = UIScrollView()
  private var cells: [[Cell]] = []
  private var lines: [UIView] = []
  private var walls: [UIView] = []
  private(set) var table = Table(columns: 0, rows: 0)
  private(set) var index = 0
  private var ink: Ink?

  init(paper: Paper) {
    self.paper = paper
    super.init(frame: .zero)
    layer.cornerRadius = 20
    layer.cornerCurve = .continuous
    clipsToBounds = true
    backgroundColor = UIColor(Color.field)
    scroll.showsHorizontalScrollIndicator = false
    scroll.alwaysBounceHorizontal = false
    scroll.contentInsetAdjustmentBehavior = .never
    addSubview(scroll)
  }
  required init?(coder: NSCoder) { fatalError() }

  static let least: CGFloat = 96
  static let gap = CGSize(width: 14, height: 11)

  /// How wide each column is, and how high each row.
  static func measure(_ table: Table, width: CGFloat) -> (columns: [CGFloat], rows: [CGFloat]) {
    let count = max(1, table.width)
    func words(_ runs: [Run]) -> String { runs.map(\.text).joined() }
    func font(_ row: Int) -> UIFont { Ink.font(16, row == 0 ? 700 : 400) }
    var columns = (0..<count).map { column -> CGFloat in
      table.rows.enumerated().map { row, cells -> CGFloat in
        let size = (words(cells[column]) as NSString).size(withAttributes: [.font: font(row)])
        let chips = CGFloat(cells[column].count { $0.record != nil }) * 34
        return min(240, max(least, size.width + chips + 2 * gap.width + 4))
      }.max() ?? least
    }
    let sum = columns.reduce(0, +)
    if sum < width { columns = columns.map { $0 + (width - sum) / CGFloat(count) } }
    let rows = table.rows.enumerated().map { row, cells -> CGFloat in
      cells.enumerated().map { column, runs -> CGFloat in
        let box = CGSize(width: columns[column] - 2 * gap.width, height: .infinity)
        let chips = String(repeating: " ", count: runs.count { $0.record != nil } * 8)
        let high = ((words(runs) + chips) as NSString).boundingRect(
          with: box, options: [.usesLineFragmentOrigin, .usesFontLeading],
          attributes: [.font: font(row)], context: nil
        ).height
        return max(font(row).lineHeight, high).rounded(.up) + 2 * gap.height + 2
      }.max() ?? 44
    }
    return (columns, rows)
  }
  static func height(_ table: Table, width: CGFloat) -> CGFloat {
    measure(table, width: width).rows.reduce(0, +)
  }

  var cell: (row: Int, column: Int)? {
    for (row, some) in cells.enumerated() {
      if let column = some.firstIndex(where: \.isFirstResponder) { return (row, column) }
    }
    return nil
  }
  var isWriting: Bool { cell != nil }

  func show(_ next: Table, at index: Int, ink: Ink) {
    (self.index, self.ink) = (index, ink)
    let isNew = cells.count != next.rows.count || cells.first?.count != next.width
    guard next != table || isNew else { return }
    let active = cell
    table = next
    if isNew {
      for cell in cells.joined() { cell.removeFromSuperview() }
      for line in lines + walls { line.removeFromSuperview() }
      cells = next.rows.indices.map { row in
        (0..<next.width).map { column in
          let cell = Cell(grid: self, row: row, column: column)
          scroll.addSubview(cell)
          return cell
        }
      }
      func line() -> UIView {
        let line = UIView()
        line.backgroundColor = UIColor(Color.line)
        scroll.addSubview(line)
        return line
      }
      lines = next.rows.indices.dropFirst().map { _ in line() }
      walls = next.sides.indices.dropFirst().map { _ in line() }
    }
    for (row, runs) in next.rows.enumerated() {
      for column in runs.indices { cells[row][column].show(runs[column], next.sides[column], ink) }
    }
    let heads = next.rows[0].map { $0.map(\.text).joined() }
    for some in cells.dropFirst() {
      for (cell, head) in zip(some, heads) { cell.accessibilityLabel = head }
    }
    if isNew, let active {
      cells[min(active.row, cells.count - 1)][min(active.column, next.width - 1)].becomeFirstResponder()
    }
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    scroll.frame = bounds
    guard bounds.width > 0, table.width > 0 else { return }
    let (columns, rows) = Self.measure(table, width: bounds.width)
    var y: CGFloat = 0
    for (row, height) in rows.enumerated() {
      var x: CGFloat = 0
      for (column, width) in columns.enumerated() {
        cells[row][column].frame = CGRect(x: x, y: y, width: width, height: height)
        x += width
      }
      if row > 0 { lines[row - 1].frame = CGRect(x: 0, y: y, width: x, height: 1) }
      y += height
    }
    var x: CGFloat = 0
    for (wall, width) in zip(walls, columns) {
      x += width
      wall.frame = CGRect(x: x, y: 0, width: 1, height: bounds.height)
    }
    scroll.contentSize = CGSize(width: columns.reduce(0, +), height: bounds.height)
  }

  fileprivate func changed(_ row: Int, _ column: Int, _ runs: [Run]) {
    table.rows[row][column] = runs
    paper?.take(table, at: index, isTyping: true)
    setNeedsLayout()
  }
  fileprivate func moved() { paper?.owner?.paperMoved() }
  fileprivate func follow() { paper?.follow() }
  /// Enter goes down a row. Below the last one the note goes on.
  fileprivate func goDown(_ row: Int, _ column: Int) {
    if row + 1 < cells.count {
      cells[row + 1][column].becomeFirstResponder()
    } else {
      paper?.goBelow(index)
    }
  }
  func write(row: Int, column: Int) {
    guard cells.indices.contains(row), cells[row].indices.contains(column) else { return }
    cells[row][column].becomeFirstResponder()
    scroll.scrollRectToVisible(cells[row][column].frame, animated: true)
  }
  var all: [Cell] { Array(cells.joined()) }
  /// The cell that is written in, for the bar.
  var active: Cell? { cells.joined().first(where: \.isFirstResponder) }

  final class Cell: UITextView, UITextViewDelegate {
    private weak var grid: Grid?
    let (row, column): (Int, Int)
    private var runs: [Run] = []
    private var ink: Ink?
    private var line: Line { Line(.text) }

    init(grid: Grid, row: Int, column: Int) {
      self.grid = grid
      (self.row, self.column) = (row, column)
      super.init(frame: .zero, textContainer: nil)
      delegate = self
      backgroundColor = .clear
      isScrollEnabled = false
      textContainer.lineFragmentPadding = 0
      tintColor = Ink.ink
      textContainerInset = UIEdgeInsets(
        top: Grid.gap.height, left: Grid.gap.width, bottom: 0, right: Grid.gap.width)
    }
    required init?(coder: NSCoder) { fatalError() }

    private var font17: UIFont { Ink.font(16, row == 0 ? 700 : 400) }
    func show(_ next: [Run], _ side: Table.Side?, _ ink: Ink) {
      self.ink = ink
      textAlignment = side == .center ? .center : side == .right ? .right : .natural
      guard next != runs || text.isEmpty, markedTextRange == nil else { return }
      runs = next
      let place = selectedRange
      let words = ink.text(next, in: line)
      let style = NSMutableParagraphStyle()
      style.alignment = textAlignment
      let all = NSRange(location: 0, length: words.length)
      words.addAttribute(.paragraphStyle, value: style, range: all)
      words.enumerateAttribute(.look, in: all) { value, range, _ in
        let look = value as? Look
        if look?.style.contains(.code) == true || look?.record != nil { return }
        let isBold = row == 0 || look?.style.contains(.bold) == true
        words.addAttribute(.font, value: Ink.font(16, isBold ? 700 : 400), range: range)
      }
      textStorage.setAttributedString(words)
      selectedRange = NSRange(location: min(place.location, words.length), length: 0)
      rest()
    }
    private func rest() {
      let style = NSMutableParagraphStyle()
      style.alignment = textAlignment
      typingAttributes = [.font: font17, .foregroundColor: Ink.ink, .paragraphStyle: style]
    }
    func toggle(_ style: Style) {
      var writing = Writing(
        [Line(.text, runs)], Spot(0, selectedRange.location),
        Spot(0, selectedRange.location + selectedRange.length))
      guard !writing.isCursor, let ink else { return }
      writing.toggle(style)
      let place = selectedRange
      show(writing.lines[0].runs, grid?.table.sides[column], ink)
      selectedRange = place
      grid?.changed(row, column, runs)
    }
    var style: Style {
      Writing(
        [Line(.text, runs)], Spot(0, selectedRange.location),
        Spot(0, selectedRange.location + selectedRange.length)
      ).style
    }

    func textView(
      _ view: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String
    ) -> Bool {
      if text == "\n" {
        grid?.goDown(row, column)
        return false
      }
      if text.contains(where: \.isNewline) {
        insertText(text.split(whereSeparator: \.isNewline).joined(separator: " "))
        return false
      }
      return true
    }
    func textViewDidChange(_ view: UITextView) {
      runs = Ink.runs(textStorage, NSRange(location: 0, length: textStorage.length))
      if markedTextRange == nil { rest() }
      // Letters that are no word yet need their room too.
      grid?.changed(row, column, runs)
    }
    func textViewDidChangeSelection(_ view: UITextView) { grid?.moved() }
    func textViewDidBeginEditing(_ view: UITextView) {
      grid?.moved()
      grid?.follow()
    }
    func textViewDidEndEditing(_ view: UITextView) { grid?.moved() }
  }
}
