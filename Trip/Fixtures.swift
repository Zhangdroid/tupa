import Foundation

enum Sample {
  static func make(japan: Bool, shift: Int?, now: Date = Date()) -> Trip {
    let tz = japan ? "Asia/Tokyo" : "America/Los_Angeles"
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: tz)!
    let start =
      shift.map { cal.date(byAdding: .day, value: $0, to: cal.startOfDay(for: now))! }
      ?? cal.date(from: DateComponents(year: 2027, month: 3, day: 27))!
    func at(_ days: Int, _ hour: Int, _ minute: Int = 0) -> Date {
      cal.date(
        bySettingHour: hour, minute: minute, second: 0,
        of: cal.date(byAdding: .day, value: days, to: start)!)!
    }
    let names = japan ? ["Sam", "Alex", "小林 さくら"] : ["Sam", "Riley", "Noa"]
    let people = names.enumerated().map {
      Traveler(name: $0.element, emoji: ["🐧", "🦊", "🐳"][$0.offset])
    }
    var trip = Trip(
      title: japan ? "春の日本 🌸 Tokyo & Kyoto" : "San Diego with the kids",
      city: japan ? "東京と京都" : "San Diego", start: start, end: at(4, 23, 59), timeZone: tz,
      latitude: japan ? 35.68 : 32.7157, longitude: japan ? 139.69 : -117.1611, travelers: people,
      currency: japan ? "JPY" : "USD", scene: japan ? "city" : "coast")
    if japan {
      trip.items.append(
        Stop(
          title: "Shanghai to Tokyo", date: at(0, 9, 40), kind: "Flight", location: "PVG → HND",
          confirmation: "K7Q2XZ", status: "Booked", end: at(0, 13, 35), carrier: "ANA",
          number: "NH 920", seat: "23A", price: 2380, priceCurrency: "CNY", who: [people[0].id])
      )
      trip.items.append(
        Stop(
          title: "Keikyu to Shinagawa", date: at(0, 14, 30), kind: "Transport",
          location: "Haneda Airport Terminal 3 → Shinagawa", status: "Planned", end: at(0, 14, 50)))
      trip.items.append(
        Stop(
          title: "Hotel Gracery Shinjuku", date: at(0, 15, 0), kind: "Lodging",
          location: "東京都新宿区歌舞伎町1-19-1", confirmation: "4021 885 117",
          status: "Booked", end: at(2, 11, 0), latitude: 35.6948, longitude: 139.7016,
          room: "Standard Twin"))
      trip.items.append(
        Stop(
          title: "Dinner at Omoide Yokocho", date: at(0, 19, 0), kind: "Restaurant",
          location: "思い出横丁", notes: "Cash only at most stalls. 🍢", status: "Planned"))
      trip.items.append(
        Stop(
          title: "Meiji Jingu", date: at(1, 9, 0), kind: "Activity", location: "東京都渋谷区代々木神園町1-1",
          status: "Planned", end: at(1, 10, 30), latitude: 35.6764, longitude: 139.6993))
      trip.items.append(
        Stop(
          title: "Walk Takeshita Street and Omotesando", date: at(1, 10, 30), kind: "Activity",
          status: "Planned", end: at(1, 12, 30)))
      trip.items.append(
        Stop(
          title: "teamLab Planets", date: at(1, 15, 0), kind: "Activity",
          location: "東京都江東区豊洲6-1-16", notes: "Wear shorts: you walk through water. 裸足で歩きます。",
          confirmation: "TLP-88213", status: "Booked", end: at(1, 17, 0), latitude: 35.649,
          longitude: 139.789))
      trip.items.append(
        Stop(title: "Ichiran Shibuya", date: at(1, 19, 30), kind: "Restaurant", status: "Planned"))
      trip.items.append(
        Stop(
          title: "Nozomi to Kyoto", date: at(2, 11, 51), kind: "Transport",
          location: "Shinagawa → Kyoto", confirmation: "EX-55190", status: "Booked",
          end: at(2, 14, 6), carrier: "JR Central", number: "Nozomi 33", seat: "Car 7, 12E"))
      trip.items.append(
        Stop(
          title: "Ryokan Yachiyo", date: at(2, 15, 0), kind: "Lodging", location: "京都市左京区南禅寺福地町34",
          notes: "Kaiseki dinner included on the first night.", confirmation: "YCH-2027-0329",
          status: "Booked", end: at(4, 10, 0), latitude: 35.013, longitude: 135.788))
      trip.items.append(
        Stop(
          title: "Evening walk in Gion", date: at(2, 18, 30), kind: "Activity", location: "祇園 花見小路",
          status: "Planned"))
      trip.items.append(
        Stop(
          title: "Arashiyama Bamboo Grove", date: at(3, 7, 30), kind: "Activity",
          notes: "Go early to avoid the crowds.", status: "Planned", end: at(3, 9, 0),
          latitude: 35.017, longitude: 135.671))
      trip.items.append(
        Stop(
          title: "Tenryu-ji", date: at(3, 9, 0), kind: "Activity", status: "Planned",
          end: at(3, 10, 30)))
      trip.items.append(
        Stop(
          title: "Cherry blossoms peak around now 🌸", date: at(3, 9, 0), kind: "Note",
          notes: "桜の見頃です。", status: "Planned"))
      trip.items.append(
        Stop(
          title: "Fushimi Inari Taisha", date: at(3, 15, 0), kind: "Activity", location: "伏見稲荷大社",
          status: "Planned", end: at(3, 17, 30), latitude: 34.967, longitude: 135.772))
      trip.items.append(
        Stop(
          title: "Haruka to Kansai Airport", date: at(4, 11, 15), kind: "Transport",
          location: "Kyoto → KIX", notes: "JR West · Haruka 17", status: "Planned",
          end: at(4, 12, 33)))
      trip.items.append(
        Stop(
          title: "Osaka to Shanghai", date: at(4, 15, 5), kind: "Flight", location: "KIX → PVG",
          confirmation: "K7Q2XZ", status: "Booked", end: at(4, 16, 55), carrier: "China Eastern",
          number: "MU 516"))
      for (title, kind, notes, latitude, longitude) in [
        ("Kiyomizu-dera", "Activity", "Go at opening time for the view without the crowds.", 34.9949,
          135.785),
        ("Nishiki Market", "Restaurant", "", 35.005, 135.7649),
        ("Ghibli Museum", "Activity", "Book tickets two weeks ahead.", 35.6962, 139.5704),
        ("Shibuya Sky at sunset", "Activity", "", 35.6585, 139.7022),
      ] {
        trip.ideas.append(
          Stop(
            title: title, date: at(0, 9, 0), kind: kind, notes: notes, status: "Planned",
            latitude: latitude, longitude: longitude))
      }
      let ids = people.map(\.id)
      trip.expenses = [
        Expense(
          title: "Ichiran ramen", amount: 3960, payer: ids[0], participants: ids,
          date: at(1, 20, 40), currency: "JPY"),
        Expense(
          title: "teamLab Planets tickets", amount: 11400, payer: ids[1], participants: ids,
          date: at(1, 14, 50), currency: "JPY"),
        Expense(
          title: "Kaiseki dinner", amount: 54000, payer: ids[2], participants: ids,
          date: at(2, 19, 30), currency: "JPY"),
        Expense(
          title: "Matcha and wagashi", amount: 2640, payer: ids[0],
          participants: Array(ids.prefix(2)), date: at(3, 11, 10), currency: "JPY"),
      ]
    } else {
      trip.items.append(
        Stop(
          title: "Seattle to San Diego", date: at(0, 9, 15), kind: "Flight", location: "SEA → SAN",
          notes: "Alaska · AS 1290", confirmation: "HJQ8LM", status: "booked", end: at(0, 11, 59)))
      trip.items.append(
        Stop(
          title: "Hotel del Coronado", date: at(0, 16, 0), kind: "Lodging",
          location: "1500 Orange Ave, Coronado, CA 92118", confirmation: "88213-HDC",
          status: "booked", end: at(4, 11, 0), latitude: 32.6809, longitude: -117.1784))
      trip.items.append(
        Stop(
          title: "Coronado Beach", date: at(0, 18, 0), kind: "Activity", status: "planned",
          latitude: 32.681, longitude: -117.185))
      trip.items.append(
        Stop(
          title: "San Diego Zoo", date: at(2, 9, 0), kind: "Activity",
          location: "2920 Zoo Dr, San Diego, CA 92101", status: "maybe", latitude: 32.7353,
          longitude: -117.149))
      trip.ideas.append(
        Stop(
          title: "Whale watching 🐋", date: at(0, 9, 0), kind: "Activity",
          notes: "Gray whale season runs December to April. Book a morning boat; it is calmer.",
          status: "Planned"))
      trip.ideas.append(
        Stop(title: "Balboa Park museums", date: at(0, 9, 0), kind: "Activity", status: "Planned"))
      trip.ideas.append(
        Stop(
          title: "Fish tacos at Oscar’s Mexican Seafood", date: at(0, 9, 0), kind: "Restaurant",
          status: "Planned"))
      trip.ideas.append(
        Stop(
          title: "Tide pools at Cabrillo need a low tide; check the table.", date: at(0, 9, 0),
          kind: "Note", status: "Planned"))
      let ids = people.map(\.id)
      trip.expenses = [
        Expense(
          title: "Dinner at Hodad’s", amount: 86.40, payer: ids[0],
          participants: Array(ids.prefix(2)), date: at(0, 19, 42)),
        Expense(
          title: "Zoo tickets", amount: 207, payer: ids[1], participants: Array(ids.prefix(2)),
          date: at(1, 10), shares: [ids[0].uuidString: 69, ids[1].uuidString: 138]),
        Expense(
          title: "7-Eleven snacks", amount: 12.37, payer: ids[2], participants: ids, date: at(1, 13)
        ),
      ]
    }
    return trip
  }
}

#if DEBUG
  struct Scenario: Identifiable {
    let id: String
    let label: String
    var offset: Int? = nil
    var hour: Int = 0
    static let all: [Scenario] = [
      Scenario(id: "real", label: "My own data"),
      Scenario(id: "empty", label: "First launch, no trips"),
      Scenario(id: "sample", label: "Only the sample trip"),
      Scenario(id: "many", label: "Many trips: now, upcoming, past, undated"),
      Scenario(id: "before-30", label: "30 days before", offset: -30, hour: 10),
      Scenario(id: "before-1", label: "The day before", offset: -1, hour: 20),
      Scenario(id: "day1-morning", label: "Day 1, morning", offset: 0, hour: 8),
      Scenario(id: "day1-evening", label: "Day 1, evening", offset: 0, hour: 20),
      Scenario(id: "day2", label: "Day 2, midday", offset: 1, hour: 13),
      Scenario(id: "day3", label: "Day 3, afternoon", offset: 2, hour: 16),
      Scenario(id: "day4", label: "Day 4, morning", offset: 3, hour: 9),
      Scenario(id: "last", label: "Day 5, last day", offset: 4, hour: 11),
      Scenario(id: "after", label: "A week after", offset: 11, hour: 12),
    ]
    func snapshot(now: Date) -> (trips: [Trip], clock: Date?) {
      if let offset {
        let trip = Sample.make(japan: true, shift: nil)
        let day = trip.calendar.date(byAdding: .day, value: offset, to: trip.start)!
        return ([trip], trip.calendar.date(bySettingHour: hour, minute: 0, second: 0, of: day))
      }
      if id == "sample" { return ([Sample.make(japan: false, shift: -1, now: now)], nil) }
      guard id == "many" else { return ([], nil) }
      var trips = [
        Sample.make(japan: true, shift: -1, now: now),
        Sample.make(japan: false, shift: 24, now: now),
      ]
      for (title, city, shift, days, scene) in [
        ("Lisbon in autumn", "Lisbon", 70, 4, "tropics"),
        ("Porto weekend", "Porto", -40, 3, "countryside"),
        ("Madeira hiking", "Madeira", -160, 6, "mountains"),
        ("Seville with friends", "Seville", -400, 4, "desert"),
        ("Iceland someday", "Iceland", 999, 1, "snow"),
      ] {
        let start = now.addingTimeInterval(Double(shift) * 86400)
        trips.append(
          Trip(
            title: title, city: city, start: start,
            end: start.addingTimeInterval(Double(days - 1) * 86400),
            timeZone: shift == 999 ? "Atlantic/Reykjavik" : "Europe/Lisbon",
            travelers: [Traveler(name: "Sam")], currency: shift == 999 ? "ISK" : "EUR",
            scene: scene, undated: shift == 999))
      }
      return (trips, nil)
    }
  }
#endif
