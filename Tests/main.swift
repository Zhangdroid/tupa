import Foundation

let path = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
defer { try? FileManager.default.removeItem(at: path) }
let store = try LocalStore(url: path, device: "test")
let trip = Trip(title: "San Diego", city: "San Diego", start: Date(), end: Date())
let key = trip.id.uuidString
precondition(trip.id.uuid.6 >> 4 == 7)
try store.save([key: JSONEncoder().encode(trip)], removing: [])
let restored = try JSONDecoder().decode(
  Trip.self, from: LocalStore(url: path, device: "reader").load()[key]!)
precondition(restored == trip)
do {
  try store.save(["other": Data()], removing: [key])
  fatalError("Expected rollback")
} catch LocalStore.Failure.invalidRecord {}
let afterFailure = try store.load()
precondition(afterFailure[key] != nil)
try store.save([:], removing: [key])
let empty = try store.load()
precondition(empty.isEmpty)
print("SQLite round trip, UUIDv7, rollback and deletion passed")

let scenarios = Scenario.all
precondition(scenarios.count == 13)
for choice in scenarios {
  let snapshot = choice.snapshot(now: Date())
  if let offset = choice.offset, let clock = snapshot.clock {
    let trip = snapshot.trips[0]
    precondition(
      trip.calendar.dateComponents(
        [.day], from: trip.start, to: trip.calendar.startOfDay(for: clock)
      ).day == offset)
    precondition(trip.calendar.component(.hour, from: clock) == choice.hour)
    precondition(trip.items.count == 17)
  }
  if choice.id == "many" { precondition(snapshot.trips.count == 7) }
  if choice.id == "sample" { precondition(snapshot.trips.first?.expenses.count == 3) }
}
print("All 13 scenario choices passed")

var tilt = Parallax()
for step in 0...45 {
  tilt.update(time: Double(step) / 60, pitch: 1, yaw: 0, roll: 0)
}
precondition(tilt.point.y > 0.99 && tilt.point.x == 0)
for step in 46...65 {
  tilt.update(time: Double(step) / 60, pitch: -1, yaw: 1, roll: 0)
}
precondition(tilt.point.y < 0.1 && tilt.point.x > 0.9)
for step in 66...115 {
  tilt.update(time: Double(step) / 60, pitch: 0, yaw: -1, roll: 0)
}
precondition(tilt.point.x < -0.99 && tilt.point.y < 0)
print("Independent pitch, yaw and reversal at travel limits passed")
