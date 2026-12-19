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

var itinerary = trip
itinerary.destinations = [Destination(name: "San Diego"), Destination(name: "Tokyo")]
precondition(itinerary.routeName == "San Diego → Tokyo")
precondition(trip.places.first?.name == "San Diego")
let a = UUID.v7()
let b = UUID.v7()
let c = UUID.v7()
itinerary.expenses = [
  Expense(title: "Dinner", amount: 12, payer: a, participants: [a, b], currency: "USD"),
  Expense(
    title: "Tickets", amount: 1000, payer: b, participants: [a, b], currency: "JPY",
    shares: [a.uuidString: 200, b.uuidString: 800]),
]
var profile = Profile()
let original = Ledger(itinerary, profile)
precondition(original.totals == ["USD": 12, "JPY": 1000] && original.transfers.count == 2)
profile.settleCurrency = "USD"
let pendingRates = Ledger(itinerary, profile)
precondition(
  pendingRates.missing.count == 1 && pendingRates.transfers.isEmpty
    && pendingRates.totals == original.totals)
let request = pendingRates.missing[0]
itinerary.rates = [request.id: RateQuote(rate: 0.01, date: request.day, source: "Manual")]
let converted = Ledger(itinerary, profile)
precondition(converted.totals == ["USD": 22])
precondition(converted.transfers == [Transfer(from: b, to: a, amount: 4, currency: "USD")])
itinerary.expenses.append(
  Expense(title: "Settlement", amount: 4, payer: b, participants: [a], settlement: true))
let paid = Ledger(itinerary, profile)
precondition(paid.transfers.isEmpty && paid.totals == converted.totals)
let decoded = try JSONDecoder().decode(Trip.self, from: JSONEncoder().encode(itinerary))
precondition(decoded.destinations == itinerary.destinations && decoded.rates == itinerary.rates)
itinerary.settleCurrency = ""
itinerary.expenses = [
  Expense(title: "Test", amount: 100, payer: a, participants: [a, b, c], currency: "JPY")
]
let thirds = Ledger(itinerary, profile)
precondition(thirds.balances["JPY"]!.values.reduce(0, +) == 0)
precondition(thirds.transfers.allSatisfy { $0.amount == 33 || $0.amount == 34 })
print("Destination compatibility, FX, custom splits, missing rates, settlement and rounding passed")
precondition(Destination.compact("San Diego, CA, United States", home: "US") == "San Diego, CA")
precondition(
  Destination.compact("San Diego, CA, United States", home: "JP") == "San Diego, CA, United States")
precondition(Destination.compact("United States", home: "US") == "United States")
print("Local addresses and international country visibility passed")
let zoo = ActivityIntent("明天上午十点去动物园。")
precondition(zoo.name(near: "San Diego, CA") == "San Diego zoo" && zoo.tomorrow && zoo.hour == 10)
precondition(ActivityIntent("动物园").name(near: "San Diego") == "San Diego zoo")
precondition(ActivityIntent("zoo").name(near: "San Diego") == "San Diego zoo")
precondition(ActivityIntent("下午三点半去水族馆").hour == 15 && ActivityIntent("下午三点半去水族馆").minute == 30)
precondition(ActivityIntent("Balboa Park").name(near: "San Diego") == "balboa park")
precondition(ActivityIntent("paid $40").query.isEmpty)
print("Bilingual activity intent, destination context and time parsing passed")

do {
  let cal = trip.calendar
  func at(_ month: Int, _ day: Int, _ hour: Int = 10, _ minute: Int = 0) -> Date {
    cal.date(
      from: DateComponents(
        year: month == 1 ? 2027 : 2026, month: month, day: day, hour: hour, minute: minute))!
  }
  var visit = trip
  visit.start = at(12, 18)
  visit.end = at(1, 3)
  func parse(_ phrase: String) -> Date {
    ActivityIntent(phrase).resolvedDate(defaultDate: visit.start, trip: visit, now: visit.start)
  }
  let phrase = "我二十一号去动物园"
  precondition(parse(phrase) == at(12, 21))
  precondition(ActivityIntent(phrase).name(near: "San Diego") == "San Diego zoo")
  precondition(parse("21号下午三点半去动物园") == at(12, 21, 15, 30))
  precondition(parse("十二月二十一日去动物园") == at(12, 21))
  precondition(parse("go to the zoo on the 21st") == at(12, 21))
  precondition(parse("一號去動物園") == at(1, 1))
  precondition(parse("明天上午九点去动物园") == at(12, 19, 9))
  precondition(parse("动物园") == visit.start && parse("2月31日") == visit.start)
  print("Spoken calendar dates and place extraction passed")
}

precondition(
  Destination.cardAddress("2920 Zoo Dr, San Diego, CA 92101, United States") == "2920 Zoo Dr")
precondition(
  Destination.cardAddress("Hotel, 12 Market St, Suite 4, San Francisco, CA 94103")
    == "12 Market St, Suite 4")
precondition(Destination.cardAddress("100 Main Ave\nSan Diego, CA 92101") == "100 Main Ave")
precondition(Destination.cardAddress("東京都新宿区歌舞伎町1-19-1") == "東京都新宿区歌舞伎町1-19-1")
precondition(Destination.cardAddress("SFO → SAN") == "SFO → SAN")
print("Street-only itinerary labels, units and routes passed")

let zooPhoto = LandmarkQuery(title: "San Diego Zoo", latitude: 32.7353, longitude: -117.149)
precondition(zooPhoto?.area == "32.74|-117.15")
precondition(zooPhoto?.name == LandmarkQuery.key("San Diego Zoo"))
precondition(zooPhoto?.name != LandmarkQuery.key("San Diego Zoo Safari Park"))
precondition(LandmarkQuery(title: "Zoo", latitude: nil, longitude: nil) == nil)
precondition(LandmarkQuery.key("Musée d’Orsay") == LandmarkQuery.key("Musee d'Orsay"))
print("Landmark matching and coordinate rounding passed")

do {
  var local = Calendar(identifier: .gregorian)
  local.timeZone = TimeZone(identifier: "America/Los_Angeles")!
  let late = local.date(from: DateComponents(year: 2026, month: 12, day: 18, hour: 23, minute: 59))!
  precondition(GreetingSchedule.shouldPlay(last: nil, now: late, calendar: local))
  precondition(
    !GreetingSchedule.shouldPlay(last: local.startOfDay(for: late), now: late, calendar: local))
  precondition(
    GreetingSchedule.shouldPlay(last: late, now: late.addingTimeInterval(60), calendar: local))
  print("Daily greeting across visits and local midnight passed")
}

do {
  let sanDiego = Destination(name: "San Diego")
  let tokyo = Destination(name: "Tokyo")
  let cal = Calendar(identifier: .gregorian)
  let depart = cal.date(from: DateComponents(year: 2027, month: 1, day: 1))!
  let now = cal.date(from: DateComponents(year: 2026, month: 12, day: 18))!
  func name(_ text: String, _ places: [Destination], flexible: Bool = false) -> String {
    Trip.editorTitle(text, destinations: places, start: depart, undated: flexible, now: now)
  }
  precondition(name("", [sanDiego]) == "San Diego 2027")
  precondition(name("  ", [tokyo, sanDiego]) == "Tokyo 2027")
  precondition(name("", [sanDiego, tokyo], flexible: true) == "San Diego 2026")
  precondition(name("  Winter break ", [tokyo]) == "Winter break")
  precondition(name("Weekend", []) == "Weekend" && name("", []).isEmpty)
  print("Trip title fallback, first destination, manual names and flexible dates passed")
}
