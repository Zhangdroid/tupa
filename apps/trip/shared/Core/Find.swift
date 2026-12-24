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
  guard words.allSatisfy({ all.contains($0) }) else { return (false, nil) }
  let head = plain(title)
  guard let missing = words.first(where: { !head.contains($0) }) else { return (true, nil) }
  return (true, lines.first { plain($0).contains(missing) })
}

extension TripPlan {
  /// Looks through everything in a trip: plans in the order of their days, then ideas, expenses and
  /// the list. Every word must be somewhere in it, also in its notes or in its booking number. The
  /// same as `src/core/find.ts`.
  public func find(_ text: String) -> [Hit] {
    let words = plain(text).split(whereSeparator: \.isWhitespace).map(String.init)
    guard !words.isEmpty else { return [] }
    var hits: [Hit] = []
    for stop in days.flatMap(\.stops) {
      let more = stop.details
      let others: [String?] = [
        stop.place, more.address, more.confirmation, more.number, more.carrier, more.provider,
        more.seat, more.room, stop.notes,
      ]
      let tickets = papers(of: stop.id).map(\.title)
      let (found, why) = look(for: words, stop.title, others + tickets)
      if found { hits.append(Hit(thing: .plan(stop), why: why)) }
    }
    for idea in ideas {
      let others: [String?] = [idea.notes, idea.address, idea.planned?.details.confirmation]
      let (found, why) = look(for: words, idea.name, others)
      if found { hits.append(Hit(thing: .idea(idea), why: why)) }
    }
    for expense in expenses where look(for: words, expense.purchase.title ?? "").found {
      hits.append(Hit(thing: .expense(expense), why: nil))
    }
    for task in tasks where look(for: words, task.title).found {
      hits.append(Hit(thing: .task(task), why: nil))
    }
    return hits
  }
}
