import Foundation

/// What the lines of a page do while someone writes. The screen shows them, and these say what comes next.
extension Line {
  /// The line that Enter begins below this one. Nothing when Enter only takes the form away.
  public func next() -> Line? {
    let isEmpty = words.isEmpty
    switch kind {
    case .point, .task, .number:
      if isEmpty { return nil }
      let kind: Kind = switch kind {
      case .number(let number): .number(number + 1)
      case .task: .task(false)
      default: .point
      }
      return Line(kind, level: level, boxes: boxes)
    case .text where isEmpty && (!boxes.isEmpty || level > 0): return nil
    default: return Line(level: level, boxes: boxes)
    }
  }

  /// One step back towards plain words at the edge: out of the list, then out of what holds it.
  public func less() -> Line? {
    var line = self
    if case .title = kind {
      line.kind = .text
      line.boxes.removeLast()
    } else if isItem, level > 0 {
      line.level -= 1
    } else if kind != .text {
      line.kind = .text
    } else if level > 0 {
      line.level = 0
    } else if !boxes.isEmpty {
      line.boxes.removeLast()
    } else {
      return nil
    }
    return line
  }
}

/// What is typed at the beginning of a line and then a space, as in Markdown.
public func form(for typed: String, before kind: Line.Kind) -> Line.Kind? {
  switch typed {
  case "[]", "[ ]": return .task(false)
  case "[x]", "[X]": return .task(true)
  default: break
  }
  guard kind == .text else { return nil }
  switch typed {
  case "#": return .heading(1)
  case "##": return .heading(2)
  case "###": return .heading(3)
  case "-", "*", "+": return .point
  default:
    if let found = typed.wholeMatch(of: /(\d{1,9})[.)]/), let number = Int(found.1) {
      return .number(number)
    }
    return nil
  }
}

/// Numbers follow each other, whatever was moved or taken out between them.
public func numbered(_ lines: [Line]) -> [Line] {
  var lines = lines
  /// The last number at each depth.
  var last: [Int: Int] = [:]
  var boxes: [Box] = []
  for index in lines.indices {
    let line = lines[index]
    if line.boxes != boxes { last = [:] }
    boxes = line.boxes
    if case .number(let number) = line.kind {
      let next = last[line.level].map { $0 + 1 } ?? number
      lines[index].kind = .number(next)
      last = last.filter { $0.key < line.level }
      last[line.level] = next
    } else {
      last = last.filter { $0.key < line.level }
    }
  }
  return lines
}

/// The lines that hang on this one: what stands deeper below it, and what is in its fold.
public func block(_ lines: [Line], at index: Int) -> Range<Int> {
  let line = lines[index]
  var end = index + 1
  if line.kind == .title, let box = line.boxes.last {
    while end < lines.count, lines[end].boxes.contains(where: { $0.id == box.id }) { end += 1 }
  } else if line.isItem {
    while end < lines.count, lines[end].level > line.level, lines[end].boxes == line.boxes { end += 1 }
  }
  return index..<end
}

/// Where the lines at `index` go one step up or down, or nothing at the end of the way. They take along what
/// hangs on them, and a point stays inside its list.
public func moved(_ lines: [Line], at index: Int, by step: Int) -> (lines: [Line], index: Int)? {
  let own = block(lines, at: index)
  let line = lines[index]
  func isPeer(_ other: Line) -> Bool {
    line.isItem
      ? other.isItem && other.level == line.level && other.boxes == line.boxes
      : Array(other.boxes.prefix(line.boxes.count - (line.kind == .title ? 1 : 0)))
        == Array(line.boxes.dropLast(line.kind == .title ? 1 : 0))
  }
  var result = lines
  let part = Array(lines[own])
  if step > 0 {
    guard own.upperBound < lines.count, isPeer(lines[own.upperBound]) else { return nil }
    let other = block(lines, at: own.upperBound)
    result.removeSubrange(own)
    result.insert(contentsOf: part, at: own.lowerBound + other.count)
    return (numbered(first(result, lines, own.lowerBound)), own.lowerBound + other.count)
  }
  var start = own.lowerBound - 1
  while start >= 0, !isPeer(lines[start]) || !block(lines, at: start).contains(own.lowerBound - 1) {
    // What stands less deep, or elsewhere, is the end of the list.
    if line.isItem, lines[start].level < line.level || lines[start].boxes != line.boxes { return nil }
    start -= 1
  }
  guard start >= 0 else { return nil }
  result.removeSubrange(own)
  result.insert(contentsOf: part, at: start)
  return (numbered(first(result, lines, start)), start)
}
/// A list that began at 3 still does after its first line has moved.
private func first(_ lines: [Line], _ before: [Line], _ index: Int) -> [Line] {
  guard case .number(let number) = before[index].kind, case .number = lines[index].kind else {
    return lines
  }
  var lines = lines
  lines[index].kind = .number(number)
  return lines
}
