import Foundation
import TupaRecords

/// Everything that the person keeps, in numbers. See `docs/data/inventory.md`.
public struct Inventory: Codable, Hashable, Sendable {
  public struct TypeCount: Codable, Hashable, Sendable {
    public var type: String
    public var count: Int
  }
  /// Someone else who can open a zone, or an invitation that still works.
  public struct Person: Codable, Hashable, Sendable {
    public enum Way: String, Codable, Sendable { case guest, member, link }
    public enum State: String, Codable, Sendable { case invited, pending, active, link }
    public var id: String
    public var via: Way
    public var name: String
    public var role: JoinedZone.Role
    public var state: State
    public var expiresAt: Int?
  }
  public struct Zone: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    /// Holds single things. Every other zone is one thing, such as a trip.
    public var personal: Bool
    public var header: Record?
    /// A trip as one thing of the list, to open it from elsewhere.
    public var item: Item? {
      header.map { Item(record: $0, bytes: nil, thumbnail: false, occurred: $0.createdAt) }
    }
    public var types: [TypeCount]
    public var files: Int
    public var bytes: Int
    public var changedAt: Int?
    public var people: [Person]
  }
  public var zones: [Zone]
  public var quota: Int
}

/// One thing in a list.
public struct Item: Codable, Hashable, Sendable, Identifiable {
  public var record: Record
  public var bytes: Int?
  public var thumbnail: Bool
  public var occurred: String
  public var id: String { record.id }
  /// Record IDs are unique inside a zone.
  var location: String { record.zoneId + "." + record.id }
  public var assetId: String? { record.payload["assetId"]?.string }
  public var isPhoto: Bool { record.type == "tupa.photo" }
}

public struct Page: Codable, Hashable, Sendable {
  public struct Cursor: Codable, Hashable, Sendable {
    public var occurred: String
    public var id: String
    public var zoneId: String
    /// A size-ordered page must resume at the same byte count, including zero.
    public var bytes: Int? = nil
    /// Only in a list by name.
    public var named: Bool? = nil
  }
  public var items: [Item]
  public var next: Cursor?
  /// The words that were found instead of the typed ones.
  public var meant: String? = nil
}

/// What narrows a list. Everything that is left out does not.
public struct Query: Codable, Hashable, Sendable {
  public enum View: String, Codable, Sendable { case things, entries }
  public struct Scope: Codable, Hashable, Sendable {
    public var zoneId: String?
    public var types: [String]?
    public var ids: [String]?
    public init(zoneId: String? = nil, types: [String]? = nil, ids: [String]? = nil) {
      (self.zoneId, self.types, self.ids) = (zoneId, types, ids)
    }
  }
  /// A part of time, from its first moment until just before `to`.
  public struct Span: Codable, Hashable, Sendable {
    public var from: String
    public var to: String
    init(from: Date, to: Date) {
      (self.from, self.to) = (from.formatted(.iso8601), to.formatted(.iso8601))
    }
  }
  /// What the words may mean besides themselves. What fits this is found too.
  public struct Also: Codable, Hashable, Sendable {
    public var types: [String]?
    public var during: [Span]?
    public var q: String?
  }
  public var view: View
  public var types: [String]?
  public var within: [Scope]?
  public var shared: Bool?
  public enum Duplicates: String, Codable, Sendable { case records, zones }
  public var duplicates: Duplicates?
  public var q: String?
  public var also: Also?
  /// Looks for the word that was meant when nothing has the typed one.
  public var similar: Bool?
  /// `name` puts what has the words in its name before what only mentions them.
  public var by: String?
  public var after: Page.Cursor?
  public var limit: Int?
  public init(view: View = .things) { self.view = view }
}

extension Inventory.Zone {
  /// Everything in it, so that the kinds add up to it.
  public var things: Int {
    types.reduce(0) { $1.type == relation ? $0 : $0 + $1.count }
  }
  /// What it holds besides the record that stands for it.
  public var contents: [Inventory.TypeCount] {
    types.map { one in
      var one = one
      if one.type == header?.type { one.count -= 1 }
      return one
    }.filter { $0.count > 0 }
  }
}

/// Joins two records and is no thing of its own.
let relation = "tupa.relation"
