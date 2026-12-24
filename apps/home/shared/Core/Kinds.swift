import Foundation

/// A group of record types under one name. A type of an installed app belongs to its app.
public struct Kind: Hashable, Sendable, Identifiable {
  /// `photos`, or `app:` and the ID of an app, such as `app:app.herbs`.
  public var id: String
  /// The name of an icon of the design base.
  public var icon: String
  public var types: [String]
  public var count: Int
}

/// What someone puts here to find it again comes first: only the first few stand in plain sight.
private let builtin: [(id: String, icon: String, names: String)] = [
  ("photos", "photo", "photo"),
  ("trips", "suitcase", "trip"),
  ("notes", "notebook", "note bookmark collection tag"),
  ("documents", "receipt", "file document folder"),
  ("books", "books", "book highlight"),
  ("videos", "film", "video"),
  ("audio", "music", "audio"),
  ("plans", "calendar", "event booking task reminder visit"),
  ("money", "coin", "expense purchase repayment repaymentReversal"),
  ("people", "person", "person contact organization participant"),
  ("places", "pin", "place location"),
  ("letters", "letter", "email conversation message"),
  ("fitness", "kettlebell", "workout exercise"),
]
private let known: [String: (id: String, icon: String)] = Dictionary(
  uniqueKeysWithValues: builtin.flatMap { kind in
    kind.names.split(separator: " ").map { ("tupa." + $0, (kind.id, kind.icon)) }
  })

/// `app.herbs` for `app.herbs.item`, and nothing for a type of Tupa itself or of this app.
public func appOf(_ type: String) -> String? {
  type.hasPrefix("tupa.") || type.hasPrefix("app.home.")
    ? nil : type.split(separator: ".").prefix(2).joined(separator: ".")
}

public func describe(_ type: String) -> (id: String, icon: String) {
  if let app = appOf(type) {
    // The lists of the app Books are books too. Two buttons with one name would be a riddle.
    if let same = builtin.first(where: { "app." + $0.id == app }) { return (same.id, same.icon) }
    return ("app:" + app, "parcel")
  }
  return known[type] ?? ("other", "chip")
}

/// Every kind that has something in it. Nothing is left out: what no kind claims is `other`.
public func kinds(in counts: [Inventory.TypeCount]) -> [Kind] {
  var found: [String: Kind] = [:]
  for one in counts where one.type != relation {
    let (id, icon) = describe(one.type)
    var kind = found[id] ?? Kind(id: id, icon: icon, types: [], count: 0)
    if !kind.types.contains(one.type) { kind.types.append(one.type) }
    kind.count += one.count
    found[id] = kind
  }
  return inOrder(found.values)
}
private func inOrder(_ kinds: some Sequence<Kind>) -> [Kind] {
  func place(_ kind: Kind) -> Int {
    if kind.id == "other" { return builtin.count + 1 }
    return builtin.firstIndex { $0.id == kind.id } ?? builtin.count
  }
  return kinds.sorted { (place($0), $0.id) < (place($1), $1.id) }
}

/// A kind that ran out stays, so that the list of someone who deletes the last one stays too.
public func keep(_ before: [Kind], beside kinds: [Kind]) -> [Kind] {
  let gone = before.filter { old in !kinds.contains { $0.id == old.id } }
  if gone.isEmpty { return kinds }
  return inOrder(
    kinds
      + gone.map { old in
        var kind = old
        kind.count = 0
        return kind
      })
}
