import Foundation

/// A place between two signs of a line. A record, and a line that is no words, count as one sign.
public struct Spot: Hashable, Comparable, Sendable {
  public var line: Int
  /// Counted in UTF-16, as the text views of the system do.
  public var at: Int
  public init(_ line: Int, _ at: Int) { (self.line, self.at) = (line, at) }
  public static func < (a: Spot, b: Spot) -> Bool { a.line == b.line ? a.at < b.at : a.line < b.line }
}

extension Run {
  public var length: Int { record == nil ? text.utf16.count : 1 }
  /// Records are never cut.
  fileprivate func part(_ range: Range<Int>) -> Run {
    var part = self
    if record == nil { part.text = String(decoding: Array(text.utf16)[range], as: UTF16.self) }
    return part
  }
}
extension [Run] {
  public var length: Int { reduce(0) { $0 + $1.length } }
  public func part(_ range: Range<Int>) -> [Run] {
    var start = 0
    var result: [Run] = []
    for run in self {
      let own = start..<start + run.length
      start = own.upperBound
      let some = own.clamped(to: range)
      if !some.isEmpty {
        result.append(run.part(some.lowerBound - own.lowerBound..<some.upperBound - own.lowerBound))
      }
    }
    return NoteCore.joined(result)
  }
}
extension Line {
  /// It stands for something that is no words, such as a card.
  public var isBlock: Bool {
    switch kind {
    case .rule, .card, .table: true
    default: false
    }
  }
  /// Signs of code, which have no look.
  public var isSource: Bool {
    switch kind {
    case .code, .raw: true
    default: false
    }
  }
  public var length: Int { isBlock ? 1 : runs.length }
  public var isEmpty: Bool { !isBlock && runs.length == 0 }
  fileprivate func with(_ runs: [Run]) -> Line {
    var line = self
    line.runs = runs
    return line
  }
}

/// A page while someone writes on it, and what is selected. Each function is one thing that a person does.
public struct Writing: Hashable, Sendable {
  public private(set) var lines: [Line]
  public var start: Spot
  public var end: Spot
  /// The highest number of a box that is out of sight, inside of a fold that is closed.
  public var hidden = 0

  public init(_ lines: [Line], _ start: Spot = Spot(0, 0), _ end: Spot? = nil) {
    self.lines = lines.isEmpty ? [Line()] : lines
    (self.start, self.end) = (start, end ?? start)
  }
  public var isCursor: Bool { start == end }
  /// The line with the beginning of the selection.
  public var line: Line { lines[start.line] }

  private mutating func set(_ spot: Spot) { (start, end) = (spot, spot) }
  private mutating func settle() { lines = numbered(tidy(lines)) }
  private var free: Int { max(hidden, lines.flatMap(\.boxes).map(\.id).max() ?? 0) + 1 }
  /// Whether the line at `index` is the last one of its innermost box.
  private func isLast(_ index: Int) -> Bool {
    guard let box = lines[index].boxes.last, index + 1 < lines.count else { return true }
    return !lines[index + 1].boxes.contains { $0.id == box.id }
  }

  // MARK: Words

  /// Puts lines in place of what is selected. The first and the last grow together with what stands there.
  public mutating func replace(with new: [Line] = []) {
    let (first, last) = (lines[start.line], lines[end.line])
    func half(_ line: Line, _ range: Range<Int>) -> Line? {
      if line.isBlock { return range.isEmpty ? nil : line }
      return line.with(line.runs.part(range))
    }
    var head = half(first, 0..<start.at)
    var tail = half(last, min(end.at, last.length)..<last.length)
    // The words of a point that follow a heading are no point any more, and so on.
    var free = free
    var known: [Int: Int] = [:]
    var middle = new.map { line in
      var line = line
      line.boxes = first.boxes + line.boxes.map { box in
        let id = known[box.id] ?? free
        if known[box.id] == nil { (known[box.id], free) = (id, free + 1) }
        return Box(id: id, box.kind)
      }
      if line.boxes.count == first.boxes.count { line.level += first.isItem ? first.level : 0 }
      return line
    }
    func grown(_ a: Line, _ b: Line) -> Line? {
      if a.isBlock || b.isBlock { return nil }
      if a.isSource { return a.with(joined(a.runs + [Run(b.words)])) }
      return a.with(joined(a.runs + (b.isSource ? [Run(b.words)] : b.runs)))
    }
    if let one = middle.first, let own = head {
      if own.isEmpty, one.kind != .text || first.kind == .text {
        head = nil
      } else if one.kind == .text || middle.count == 1 && one.isProse, one.boxes == own.boxes,
        let both = grown(own, one)
      {
        (middle[0], head) = (both, nil)
      }
    }
    if head == nil, middle.isEmpty, tail == nil { tail = Line(boxes: first.boxes) }
    var result = (head.map { [$0] } ?? []) + middle
    var spot = Spot(start.line + max(0, result.count - 1), result.last?.length ?? 0)
    if let rest = tail {
      if let before = result.last, let both = grown(before, rest) {
        result[result.count - 1] = both
      } else if !(rest.isEmpty && result.last?.isBlock == true && middle.isEmpty) || last == first {
        if result.isEmpty { spot = Spot(start.line, 0) }
        result.append(rest)
      }
    }
    lines.replaceSubrange(start.line...end.line, with: result)
    set(spot)
    settle()
  }

  /// Enter.
  public mutating func enter(isClosed: Bool = false) {
    if !isCursor { replace() }
    let (index, line) = (start.line, line)
    if line.isBlock {
      lines.insert(Line(boxes: line.boxes), at: start.at == 0 ? index : index + 1)
      set(Spot(start.at == 0 ? index : index + 1, 0))
    } else if line.isSource {
      if start.at == line.length, line.words.hasSuffix("\n") {
        lines[index].runs = joined([Run(String(line.words.dropLast()))])
        lines.insert(Line(level: line.level, boxes: line.boxes), at: index + 1)
        set(Spot(index + 1, 0))
      } else {
        lines[index].runs = joined(
          line.runs.part(0..<start.at) + [Run("\n")] + line.runs.part(start.at..<line.length))
        set(Spot(index, start.at + 1))
      }
    } else if line.isEmpty, line.kind != .title, line.next() == nil || line.kind != .text,
      line.kind != .text || line.level > 0 || isLast(index), leave(index)
    {
      set(Spot(index, 0))
    } else if start.at == 0, !line.isEmpty, line.kind != .title {
      // Room above it. The line itself stays what it is.
      var above = line.next() ?? Line(boxes: line.boxes)
      if case .number(let number) = line.kind { above.kind = .number(number) }
      lines.insert(above, at: index)
      set(Spot(index + 1, 0))
    } else {
      var next = line.next() ?? Line(level: line.level, boxes: line.boxes)
      next.runs = line.runs.part(start.at..<line.length)
      // A new fold already has an empty line inside.
      if line.kind == .title, !isClosed, next.isEmpty, index + 1 < lines.count, lines[index + 1] == next {
        return set(Spot(index + 1, 0))
      }
      lines[index].runs = line.runs.part(0..<start.at)
      var place = index + 1
      if line.kind == .title, isClosed {
        // What is inside is out of sight, so this goes below the whole fold.
        next.boxes.removeLast()
        place = block(lines, at: index).upperBound
      }
      lines.insert(next, at: place)
      set(Spot(place, 0))
    }
    settle()
  }

  /// Takes one step back towards plain words. Says whether there was one.
  private mutating func leave(_ index: Int) -> Bool {
    let own = block(lines, at: index)
    guard let less = lines[index].less() else { return false }
    if lines[index].kind == .title, let box = lines[index].boxes.last {
      for one in own { lines[one].boxes.removeAll { $0.id == box.id } }
    } else if less.level < lines[index].level {
      for one in own.dropFirst() { lines[one].level -= 1 }
    }
    lines[index] = less
    return true
  }

  /// Backspace at the beginning of a line.
  public mutating func stepBack() {
    let index = start.line
    let line = lines[index]
    let isInside = line.kind == .text && line.level == 0 && !line.boxes.isEmpty
    let isFirst = index == 0 || !lines[index - 1].boxes.contains { $0.id == line.boxes.last?.id }
    if line.isBlock || !isInside || isLast(index) || isFirst, !line.isBlock, leave(index) {
      set(Spot(index, 0))
      return settle()
    }
    guard index > 0 else { return }
    let before = lines[index - 1]
    if before.isBlock || line.isBlock {
      // It is marked first, so that nobody loses a card by mistake.
      if line.isEmpty { lines.remove(at: index) }
      if before.isEmpty, line.isBlock {
        lines.remove(at: index - 1)
        set(Spot(index - 1, 0))
      } else {
        set(Spot(index - 1, before.length))
      }
      return settle()
    }
    (start, end) = (Spot(index - 1, before.length), Spot(index, 0))
    replace()
  }

  // MARK: What a line is

  /// The lines that are touched, without those that hold no words.
  private var touched: [Int] {
    (start.line...end.line).filter { index in
      // A selection that ends before the first word of a line does not mean that line.
      lines[index].isProse && (index == start.line || index < end.line || end.at > 0)
    }
  }
  public func isAll(_ test: (Line) -> Bool) -> Bool {
    let some = touched
    return !some.isEmpty && some.allSatisfy { test(lines[$0]) }
  }
  /// Makes the lines something, or plain words again if all of them are it already.
  public mutating func turn(into kind: Line.Kind) {
    if case .code = kind { return turnToCode() }
    if line.isSource, start.line == end.line {
      let words = line.words.split(separator: "\n", omittingEmptySubsequences: false)
      let new = words.map { Line(kind, boxes: line.boxes, $0.isEmpty ? [] : [Run(String($0))]) }
      lines.replaceSubrange(start.line...start.line, with: new)
      set(Spot(start.line + new.count - 1, new.last!.length))
      return settle()
    }
    func isSame(_ one: Line) -> Bool {
      switch (one.kind, kind) {
      case (.number, .number), (.task, .task): true
      default: one.kind == kind
      }
    }
    let isOn = isAll(isSame)
    for index in touched where lines[index].kind != .title {
      if !isSame(lines[index]) { lines[index].kind = kind }
      if isOn { lines[index].kind = .text }
      if case .heading = kind { lines[index].level = 0 }
    }
    settle()
  }
  private mutating func turnToCode() {
    let some = touched.filter { lines[$0].kind != .title }
    if line.isSource { return turn(into: .text) }
    guard let first = some.first, let last = some.last else { return }
    let words = lines[first...last].map(\.words).joined(separator: "\n")
    let code = Line(.code(nil), boxes: lines[first].boxes, words.isEmpty ? [] : [Run(words)])
    lines.replaceSubrange(first...last, with: [code])
    if last == lines.count + (last - first) - 1 { lines.append(Line(boxes: code.boxes)) }
    set(Spot(first, code.length))
    settle()
  }

  /// Puts the lines into a quote, a callout or a fold, or takes them out of it.
  public mutating func wrap(_ kind: Box.Kind) {
    func isSame(_ box: Box?) -> Bool {
      switch (box?.kind, kind) {
      case (.quote, .quote), (.callout, .callout), (.fold, .fold): true
      default: false
      }
    }
    if let box = line.boxes.last, isSame(box) {
      for index in lines.indices where lines[index].boxes.contains(where: { $0.id == box.id }) {
        lines[index].boxes.removeAll { $0.id == box.id }
        if lines[index].kind == .title, lines[index].boxes.last?.isFold != true || box.isFold {
          lines[index].kind = .text
        }
      }
      return settle()
    }
    let range = start.line...max(start.line, touched.last ?? start.line)
    let shared = lines[range].reduce(line.boxes) { boxes, line in
      Array(zip(boxes, line.boxes).prefix { $0 == $1 }.map(\.0))
    }
    let box = Box(id: free, kind)
    for index in range {
      lines[index].boxes.insert(box, at: shared.count)
      // Markdown apps don't agree on a quote inside a list.
      lines[index].level = max(0, lines[index].level - line.level)
    }
    if box.isFold {
      let first = range.lowerBound
      if lines[first].isProse, lines[first].kind != .title {
        lines[first].kind = .title
      } else {
        lines.insert(Line(.title, boxes: shared + [box]), at: first)
        set(Spot(first, 0))
      }
      if range.count == 1, lines[first].kind == .title, first + 1 == lines.count || lines[first + 1].boxes.last != box {
        lines.insert(Line(boxes: shared + [box]), at: first + 1)
      }
    }
    settle()
  }

  /// Moves lines of a list deeper or back.
  public mutating func indent(by step: Int) {
    var seen = -1
    for index in touched where index > seen && lines[index].isItem {
      let own = block(lines, at: index)
      if lines[index].level + step < 0 { continue }
      for one in own { lines[one].level += step }
      seen = own.upperBound - 1
    }
    settle()
  }
  public func canIndent(by step: Int) -> Bool {
    var copy = self
    copy.indent(by: step)
    return copy.lines != lines
  }

  public func moved(by step: Int) -> Writing? {
    guard let next = NoteCore.moved(lines, at: start.line, by: step) else { return nil }
    return Writing(next.lines, Spot(next.index, start.at))
  }

  /// Ticks a box or empties it.
  public mutating func tick(_ index: Int) {
    if case .task(let done) = lines[index].kind { lines[index].kind = .task(!done) }
  }
  public mutating func set(_ table: Table, at index: Int) { lines[index].kind = .table(table) }
  public mutating func remove(_ index: Int) {
    set(Spot(index, 0))
    end.at = 1
    replace()
  }

  // MARK: Looks

  /// The styles that all selected words have.
  public var style: Style {
    let runs = selected
    return runs.isEmpty ? [] : runs.reduce([.bold, .italic, .strike, .code]) { $0.intersection($1.style) }
  }
  private var selected: [Run] {
    (start.line...end.line).flatMap { index -> [Run] in
      let line = lines[index]
      guard line.isProse else { return [] }
      let from = index == start.line ? start.at : 0
      return line.runs.part(from..<max(from, index == end.line ? end.at : line.length))
    }
  }
  /// What is selected, as lines of their own.
  public var part: [Line] {
    (start.line...end.line).compactMap { index in
      let line = lines[index]
      let from = index == start.line ? start.at : 0
      let to = max(from, index == end.line ? end.at : line.length)
      if line.isBlock { return from < to ? line : nil }
      return line.with(line.runs.part(from..<to))
    }
  }
  public mutating func toggle(_ one: Style) {
    let isOn = style.contains(one)
    change { run in if isOn { run.style.remove(one) } else { run.style.insert(one) } }
  }
  public mutating func link(_ address: String) { change { $0.link = address } }
  private mutating func change(_ change: (inout Run) -> Void) {
    for index in start.line...end.line where lines[index].isProse {
      let runs = lines[index].runs
      let from = index == start.line ? start.at : 0
      let to = max(from, index == end.line ? end.at : runs.length)
      var part = runs.part(from..<to)
      for at in part.indices { change(&part[at]) }
      lines[index].runs = joined(runs.part(0..<from) + part + runs.part(to..<runs.length))
    }
  }

  // MARK: Putting things in

  /// A record in an empty line is a card. In a sentence it is a word.
  public mutating func put(_ ref: Ref, _ title: String) {
    if !isCursor { replace() }
    if line.isBlock || line.isSource || line.kind == .text && line.level == 0 && line.isEmpty {
      put(Line(.card(ref), [Run(title)]))
      return
    }
    let runs = line.runs
    let next = runs.part(start.at..<runs.length)
    let before = runs.part(0..<start.at)
    // Two words need a space between them, but Chinese ones don't.
    let gap = next.first?.text.first?.isWhitespace == true ? [] : [Run(" ")]
    lines[start.line].runs = joined(before + [Run(title, record: ref)] + gap + next)
    set(Spot(start.line, start.at + 2))
  }
  /// Puts in something that takes a line of its own, and goes on below it. Returns its line.
  @discardableResult
  public mutating func put(_ one: Line) -> Int {
    if !isCursor { replace() }
    var one = one
    one.boxes = line.boxes
    let isRoom = !line.isBlock && line.isEmpty && line.kind != .title
    let place = isRoom ? start.line : start.at == 0 && line.isBlock ? start.line : start.line + 1
    if isRoom { lines[place] = one } else { lines.insert(one, at: place) }
    if place + 1 == lines.count || !lines[place + 1].isEmpty || lines[place + 1].kind != .text {
      lines.insert(Line(boxes: one.boxes), at: place + 1)
    }
    set(Spot(place + 1, 0))
    settle()
    return place
  }

  /// Takes away the signs before the cursor, such as `/tab` once the table was chosen.
  public mutating func take(back count: Int) {
    start.at = max(0, start.at - count)
    replace()
  }

  /// A space after `-`, `1.` or `[]` at the beginning makes a form. Says whether it did.
  public mutating func typedSpace() -> Bool {
    guard isCursor, line.isProse, line.kind != .title else { return false }
    let typed = line.runs.part(0..<start.at)
    guard typed.allSatisfy({ $0.record == nil }) else { return false }
    let words = typed.map(\.text).joined()
    if words == ">", line.kind == .text {
      take(back: 1)
      wrap(.quote)
      return true
    }
    guard let kind = form(for: words, before: line.kind) else { return false }
    take(back: words.utf16.count)
    lines[start.line].kind = kind
    if case .heading = kind { lines[start.line].level = 0 }
    settle()
    return true
  }
  /// Three signs in a line make code or a line across.
  public mutating func typedLine() -> Bool {
    guard isCursor, line.kind == .text, start.at == line.length else { return false }
    if line.words == "---" {
      take(back: 3)
      put(Line(.rule))
      return true
    }
    guard line.words.hasPrefix("```"), !line.words.dropFirst(3).contains("`") else { return false }
    let language = line.words.dropFirst(3).trimmingCharacters(in: .whitespaces)
    lines[start.line].runs = []
    lines[start.line].kind = .code(language.isEmpty ? nil : language)
    lines[start.line].level = 0
    set(Spot(start.line, 0))
    settle()
    return true
  }
  /// `**bold**` becomes bold with its last sign.
  public mutating func typedSign() -> Bool {
    guard isCursor, line.isProse else { return false }
    let before = line.runs.part(0..<start.at)
    // Signs that lie in one look, so nothing in between is lost.
    guard let last = before.last, last.record == nil, last.link == nil, !last.style.contains(.code)
    else { return false }
    for (sign, style) in [("**", Style.bold), ("~~", .strike), ("`", .code), ("*", .italic)] {
      guard last.text.hasSuffix(sign) else { continue }
      let inside = last.text.dropLast(sign.count)
      guard let open = inside.range(of: sign, options: .backwards) else { continue }
      let words = inside[open.upperBound...]
      let earlier = inside[..<open.lowerBound]
      guard let first = words.first, let end = words.last, !first.isWhitespace, !end.isWhitespace,
        !words.hasPrefix("*"), !(sign == "*" && earlier.hasSuffix("*")),
        earlier.last.map({ !$0.isLetter && !$0.isNumber || !$0.isASCII }) ?? true
      else { continue }
      let rest = line.runs.part(start.at..<line.length)
      let new = [Run(String(earlier), last.style), Run(String(words), last.style.union(style))]
      lines[start.line].runs = joined(Array(before.dropLast()) + new + rest)
      set(Spot(start.line, start.at - 2 * sign.count))
      return true
    }
    return false
  }
}

/// Nothing stands deeper than one step below the line above it.
func tidy(_ lines: [Line]) -> [Line] {
  var lines = lines
  for index in lines.indices {
    let before = index > 0 ? lines[index - 1] : nil
    let deepest =
      before.map { $0.boxes == lines[index].boxes ? $0.isItem ? $0.level + 1 : $0.level : 0 } ?? 0
    lines[index].level = lines[index].isBlock || lines[index].kind == .title ? 0 : min(deepest, lines[index].level)
  }
  return lines
}

extension Table {
  public mutating func addRow(below row: Int) {
    rows.insert(Array(repeating: [], count: width), at: min(rows.count, row + 1))
  }
  /// The last one goes with the whole table.
  public mutating func removeRow(_ row: Int) { rows.remove(at: row) }
  public mutating func addColumn(after column: Int) {
    for row in rows.indices { rows[row].insert([], at: column + 1) }
    sides.insert(nil, at: column + 1)
  }
  public mutating func removeColumn(_ column: Int) {
    for row in rows.indices { rows[row].remove(at: column) }
    sides.remove(at: column)
  }
}

// MARK: Something else out of a line

extension Writing {
  /// What a line can become, in the order of the menu.
  public static let kinds: [MenuItem] = [
    .text, .heading1, .heading2, .heading3, .list, .numbers, .tasks, .fold, .quote, .callout, .code,
  ]
  /// What the line with the cursor is.
  public var item: MenuItem {
    switch line.kind {
    case .heading(1): .heading1
    case .heading(2): .heading2
    case .heading: .heading3
    case .point: .list
    case .number: .numbers
    case .task: .tasks
    case .title: .fold
    case .code: .code
    default:
      switch line.boxes.last?.kind {
      case .quote: .quote
      case .callout: .callout
      default: .text
      }
    }
  }
  /// A table and a card hold no line of words, and a fold stays whole.
  public var canBecome: Bool {
    let last = lines[end.line]
    for one in [line, last] where one.isBlock || one.kind == .raw { return false }
    return line.boxes == last.boxes && (line.kind != .title || start.line == end.line)
  }
  /// Makes something else of the lines that are chosen, or of the one with the cursor.
  public mutating func become(_ next: MenuItem) {
    let before = item
    guard canBecome, next != before else { return }
    if line.kind == .title, let box = line.boxes.last {
      // A fold without words holds an empty line to write in, which nobody needs without the fold.
      let inside = block(lines, at: start.line).dropFirst()
      let isSpare = inside.count == 1 && inside.allSatisfy { lines[$0].isEmpty }
      wrap(box.kind)
      if isSpare { lines.remove(at: start.line + 1) }
    }
    if line.isSource {
      let first = start.line
      turn(into: .text)
      start = Spot(first, 0)
    }
    if let box = line.boxes.last, !box.isFold {
      let kind: Box.Kind? =
        switch next {
        case .quote: .quote
        case .callout: .callout("NOTE")
        default: nil
        }
      if let kind {
        for index in lines.indices {
          for at in lines[index].boxes.indices where lines[index].boxes[at].id == box.id {
            lines[index].boxes[at].kind = kind
          }
        }
        return settle()
      }
      let leaves = [.text, .list, .numbers, .tasks, .fold].contains(next)
      if leaves, before == .quote || before == .callout { leave(box) }
    }
    let kind: Line.Kind? =
      switch next {
      case .heading1: .heading(1)
      case .heading2: .heading(2)
      case .heading3: .heading(3)
      case .list: .point
      case .numbers: .number(1)
      case .tasks: .task(false)
      default: .text
      }
    for index in touched where lines[index].kind != .title {
      if let kind, !(isList(next) && lines[index].isItem && isSame(lines[index].kind, kind)) {
        lines[index].kind = kind
      }
      // Whatever hangs on a line of a list follows it out.
      if !isList(next) { lines[index].level = 0 }
    }
    switch next {
    case .quote: wrap(.quote)
    case .callout: wrap(.callout("NOTE"))
    case .fold: wrap(.fold("FOLD"))
    case .code: turnToCode()
    default: settle()
    }
  }
  private func isList(_ item: MenuItem) -> Bool { [.list, .numbers, .tasks].contains(item) }
  private func isSame(_ one: Line.Kind, _ other: Line.Kind) -> Bool {
    switch (one, other) {
    case (.number, .number), (.task, .task), (.point, .point): true
    default: false
    }
  }
  /// Takes the lines out of a box. What stands below them in it gets a box of its own.
  private mutating func leave(_ box: Box) {
    let below = Box(id: free, box.kind)
    for index in start.line..<lines.count {
      guard let at = lines[index].boxes.firstIndex(where: { $0.id == box.id }) else { continue }
      if index <= end.line {
        lines[index].boxes.remove(at: at)
      } else {
        lines[index].boxes[at] = below
      }
    }
  }
}

// MARK: Links

/// The words of a line that lead somewhere.
public struct WebLink: Hashable, Sendable {
  public var start: Spot
  public var end: Spot
  public var address: String
  public init(start: Spot, end: Spot, address: String) {
    (self.start, self.end, self.address) = (start, end, address)
  }
}
extension Writing {
  /// The link that the cursor stands in, or that all of the chosen words belong to.
  public var linkHere: WebLink? {
    guard start.line == end.line, line.isProse else { return nil }
    var at = 0
    var found: WebLink?
    for run in line.runs {
      let own = at..<at + run.length
      at = own.upperBound
      guard let address = run.link else { continue }
      if let last = found, last.address == address, last.end.at == own.lowerBound {
        found?.end.at = own.upperBound
      } else if found == nil || found!.end.at < start.at {
        found = WebLink(
          start: Spot(start.line, own.lowerBound), end: Spot(start.line, own.upperBound),
          address: address)
      }
    }
    guard let found, found.start.at <= start.at, end.at <= found.end.at else { return nil }
    return found
  }
  /// Without an address the words are only words again.
  public mutating func link(_ address: String?, from: Spot, to: Spot) {
    (start, end) = (from, to)
    change { $0.link = $0.record == nil ? address : nil }
    start = end
  }
}

/// What people type, as an address. Nothing but what a browser, a mail or a call can open.
public func address(from text: String) -> String? {
  let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
  if words.isEmpty || words.contains(where: \.isWhitespace) { return nil }
  if words.wholeMatch(of: /[\w.+\-]+@[\w\-]+\.[\w.\-]+/) != nil { return "mailto:" + words }
  let hasScheme =
    words.prefixMatch(of: /[A-Za-z][A-Za-z\d+.\-]*:/) != nil && words.prefixMatch(of: /[\w.\-]+:\d/) == nil
  let full = hasScheme ? words : "https://" + words
  guard let parts = URLComponents(string: full), let scheme = parts.scheme?.lowercased() else {
    return nil
  }
  if scheme == "mailto" || scheme == "tel" { return full }
  let host = parts.host ?? ""
  return ["http", "https"].contains(scheme) && (host.contains(".") || host == "localhost") ? full : nil
}
/// Without what everybody knows.
public func short(_ address: String) -> String {
  var words = address
  for start in ["https://", "http://", "mailto:", "tel:"] where words.hasPrefix(start) {
    words.removeFirst(start.count)
    break
  }
  if words.hasPrefix("www."), address.hasPrefix("http") { words.removeFirst(4) }
  return words.hasSuffix("/") ? String(words.dropLast()) : words
}
