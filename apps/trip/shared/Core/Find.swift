import Foundation

/// Something in a trip that has all the words. `why` is the line that has them, where the title has
/// not.
public struct Hit: Hashable, Sendable, Identifiable {
  public enum Thing: Hashable, Sendable {
    case plan(Stop)
    case idea(Idea)
    case expense(Expense)
    case task(TripTask)
  }
  public let thing: Thing
  public let why: String?
  public var id: String {
    switch thing {
    case .plan(let stop): stop.id
    case .idea(let idea): idea.id
    case .expense(let expense): expense.id
    case .task(let task): task.id
    }
  }
}

/// "cafe" finds "Café", and small letters find large ones.
/// "TU219" finds "TU 219", and "HG40291" finds "HG-40291". Words without a digit stay as they are.
private func has(_ all: String, _ word: String) -> Bool {
  if all.contains(word) { return true }
  guard word.contains(where: \.isNumber) else { return false }
  let tight = word.filter { $0 != "-" }
  return all.split(separator: "\n").contains { line in
    line.filter { !$0.isWhitespace && $0 != "-" }.contains(tight)
  }
}
private func plain(_ text: String) -> String {
  text.folding(
    options: [.diacriticInsensitive, .caseInsensitive, .widthInsensitive], locale: nil)
}

/// Whether the title and the lines have every word, and the line that says so where the title does
/// not.
private func look(
  for words: [String], _ title: String, _ others: [String?] = []
) -> (found: Bool, why: String?) {
  let lines = others.compactMap(\.self).flatMap { $0.components(separatedBy: .newlines) }
    .map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
  let all = plain(([title] + lines).joined(separator: "\n"))
  guard words.allSatisfy({ has(all, $0) }) else { return (false, nil) }
  let head = plain(title)
  guard let missing = words.first(where: { !has(head, $0) }) else { return (true, nil) }
  return (true, lines.first { has(plain($0), missing) })
}

private func split(_ text: String) -> [String] {
  plain(text).split(whereSeparator: \.isWhitespace).map(String.init)
}

extension TripPlan {
  /// The words that were meant, for when nothing has the typed ones: "koyto hotel" is "kyoto hotel".
  public func meantWords(_ text: String) -> String? {
    var texts: [String?] = []
    for stop in days.flatMap(\.stops) {
      let more = stop.details
      texts += [stop.title, stop.place, more.address, more.carrier, more.provider, stop.notes]
    }
    for idea in ideas { texts += [idea.name, idea.notes, idea.address] }
    texts += expenses.map(\.purchase.title)
    texts += tasks.map(\.title)
    return rightWords(texts.compactMap(\.self).map(plain), split(text))
  }

  /// Looks through everything in a trip: plans in the order of their days, then ideas, expenses and
  /// the list. Every word must be somewhere in it, also in its notes or in its booking number. The
  /// same as `src/core/find.ts`.
  public func find(_ text: String) -> [Hit] {
    let parts = split(text)
    guard !parts.isEmpty else { return [] }
    // 酒店 finds every place to stay, whatever its name is, and 确认号 whatever has a number.
    let said = parts.joined(separator: " ")
    let kind = words.looked.first { $0.value.contains { plain($0) == said } }?.key
    let numbered = words.code.contains { plain($0) == said }
    func suits(_ own: StopKind, _ code: String?) -> (found: Bool, why: String?) {
      if numbered, let code { return (true, code) }
      return (kind == own.rawValue, nil)
    }
    var hits: [Hit] = []
    for stop in days.flatMap(\.stops) {
      let more = stop.details
      let others: [String?] = [
        stop.place, more.address, more.confirmation, more.number, more.carrier, more.provider,
        more.seat, more.room, stop.notes,
      ]
      let tickets = papers(of: stop.id).map(\.title)
      var (found, why) = look(for: parts, stop.title, others + tickets)
      if !found { (found, why) = suits(stop.kind, more.confirmation) }
      if found { hits.append(Hit(thing: .plan(stop), why: why)) }
    }
    for idea in ideas {
      let others: [String?] = [idea.notes, idea.address, idea.planned?.details.confirmation]
      var (found, why) = look(for: parts, idea.name, others)
      if !found { (found, why) = suits(idea.kind, idea.planned?.details.confirmation) }
      if found { hits.append(Hit(thing: .idea(idea), why: why)) }
    }
    for expense in expenses where look(for: parts, expense.purchase.title ?? "").found {
      hits.append(Hit(thing: .expense(expense), why: nil))
    }
    for task in tasks where look(for: parts, task.title).found {
      hits.append(Hit(thing: .task(task), why: nil))
    }
    return hits
  }
}
