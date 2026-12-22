extension RecordStore {
  /// The zone for an app with one list for each person, such as books or habits. The first edit
  /// makes it. Two devices that start without a connection each make one, so read the records of all
  /// zones and write new ones here. Every device then picks the same zone.
  public func homeZone(_ directory: String) throws -> String {
    // Ids begin with the time, so this is the oldest.
    if let oldest = records.filter({ $0.type == directory }).map(\.zoneId).min() { return oldest }
    return try createZone(directory, header: NewRecord(type: directory, payload: [:])).zoneId
  }
}
