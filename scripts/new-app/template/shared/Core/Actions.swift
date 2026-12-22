import Foundation
import TupaRecords
import TupaTime

public struct ItemInput {
  public var title = ""
  public var day = Day.today
  public var notes = ""
  public init() {}
  public init(_ item: Item) { (title, day, notes) = (item.title, item.day, item.notes) }
}

@MainActor extension RecordStore {
  public func saveItem(_ input: ItemInput, before: Item? = nil) throws {
    let payload: Payload = [
      "title": .string(input.title.trimmingCharacters(in: .whitespacesAndNewlines)),
      "day": .string(input.day),
      "notes": .string(input.notes.trimmingCharacters(in: .whitespacesAndNewlines)),
    ]
    if let before {
      try write(before.zoneId, [.update(id: before.id, payload)])
    } else {
      try write(homeZone(directory), [.create(type: itemType, payload)])
    }
  }
  public func removeItem(_ item: Item) throws { try write(item.zoneId, [.remove(id: item.id)]) }
  public func restoreItem(_ item: Item) throws { try write(item.zoneId, [.restore(id: item.id)]) }
}
