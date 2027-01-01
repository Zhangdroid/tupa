import Foundation

/// Whether one letter too many, missing or wrong, or two that changed places, make the second word of
/// the first. The same as `packages/typescript/schemas/src/similar.ts`.
func isSlip(_ typed: String, _ meant: String) -> Bool {
  let (a, b) = (Array(typed), Array(meant))
  guard a != b, abs(a.count - b.count) <= 1 else { return false }
  let from = zip(a, b).prefix { $0 == $1 }.count
  func same(_ i: Int, _ j: Int) -> Bool { a.dropFirst(i).elementsEqual(b.dropFirst(j)) }
  if same(from + 1, from + 1) || same(from + 1, from) || same(from, from + 1) { return true }
  guard from + 1 < a.count, from + 1 < b.count else { return false }
  return a[from] == b[from + 1] && a[from + 1] == b[from] && same(from + 2, from + 2)
}

/// Scripts with letters. In the others a slip gives another word, not a misspelled one.
private func maySlip(_ word: String) -> Bool {
  word.wholeMatch(of: /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]{4,40}/) != nil
}

/// What the words were meant to be, where these texts are everything there is. A word that is in one
/// of them stays. Nothing when no word changes, or when one of them is nowhere and like nothing.
func rightWords(_ texts: [String], _ words: [String]) -> String? {
  var right: [String] = []
  for typed in words {
    if texts.contains(where: { $0.contains(typed) }) {
      right.append(typed)
      continue
    }
    guard maySlip(typed) else { return nil }
    var counts: [String: Int] = [:]
    for text in texts {
      for word in Set(text.split { !$0.isLetter }.map(String.init)) where isSlip(typed, word) {
        counts[word, default: 0] += 1
      }
    }
    let best = counts.min { ($1.value, $0.key) < ($0.value, $1.key) }
    guard let best else { return nil }
    right.append(best.key)
  }
  return right == words ? nil : right.joined(separator: " ")
}
