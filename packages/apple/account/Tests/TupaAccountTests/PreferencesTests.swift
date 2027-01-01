import Foundation
import Testing

@testable import TupaAccount

/// Keeps settings as `/v1/me/settings` does.
@MainActor private final class SettingsServer {
  var settings: [String: String]
  var connected = true
  var during: () -> Void = {}
  init(_ settings: [String: String] = [:]) { self.settings = settings }

  func answer(_ path: String, _ method: String, _ body: Data?) throws -> Data {
    guard connected else { throw URLError(.notConnectedToInternet) }
    #expect(path == "me/settings")
    if method == "PATCH" {
      let change = try JSONDecoder().decode([String: [String: String?]].self, from: body!)["settings"]!
      for (key, value) in change { settings[key] = value }
    }
    during()
    return try JSONEncoder().encode(["settings": settings])
  }
}

@MainActor @Suite struct PreferencesTests {
  private func device() -> (defaults: UserDefaults, open: () -> Preferences) {
    let defaults = UserDefaults(suiteName: "test-" + UUID().uuidString)!
    return (defaults, { Preferences(defaults: defaults) })
  }

  @Test func aChoiceReachesTheOtherDevices() async throws {
    let server = SettingsServer()
    let (phone, tablet) = (device().open(), device().open())
    try await phone.sync(as: "me", send: server.answer)
    phone[.colors] = "dark"
    phone[.clock] = "24"
    #expect(phone.isWaiting)
    try await phone.sync(as: "me", send: server.answer)
    #expect(!phone.isWaiting)
    try await tablet.sync(as: "me", send: server.answer)
    #expect(tablet[.colors] == "dark" && tablet[.clock] == "24")
    tablet[.colors] = nil
    try await tablet.sync(as: "me", send: server.answer)
    try await phone.sync(as: "me", send: server.answer)
    #expect(phone[.colors] == nil && phone[.clock] == "24")
    #expect(server.settings == ["clock": "24"])
  }

  @Test func aChoiceMadeOfflineSurvivesARestart() async throws {
    let server = SettingsServer()
    let (_, open) = device()
    let before = open()
    try await before.sync(as: "me", send: server.answer)
    before[.currency] = "JPY"
    server.connected = false
    await #expect(throws: URLError.self) { try await before.sync(as: "me", send: server.answer) }
    server.connected = true
    server.settings["colors"] = "light"
    let after = open()
    #expect(after[.currency] == "JPY" && after.isWaiting)
    try await after.sync(as: "me", send: server.answer)
    #expect(after[.currency] == "JPY" && after[.colors] == "light")
    #expect(server.settings == ["colors": "light", "currency": "JPY"])
  }

  @Test func aChoiceMadeWhileAnotherIsOnItsWayGoesNext() async throws {
    let server = SettingsServer()
    let phone = device().open()
    try await phone.sync(as: "me", send: server.answer)
    phone[.colors] = "dark"
    server.during = {
      phone[.colors] = "light"
      phone[.clock] = "12"
    }
    try await phone.sync(as: "me", send: server.answer)
    #expect(phone[.colors] == "light" && phone[.clock] == "12" && phone.isWaiting)
    server.during = {}
    try await phone.sync(as: "me", send: server.answer)
    #expect(server.settings == ["colors": "light", "clock": "12"])
  }

  @Test func choicesFillGapsButNeverMoveToSomeoneElse() async throws {
    let mine = SettingsServer(["colors": "light", "trip.map": "apple"])
    let phone = device().open()
    phone[.colors] = "dark"
    phone[.temperature] = "celsius"
    try await phone.sync(as: "me", send: mine.answer)
    #expect(phone[.colors] == "light" && phone[.temperature] == "celsius")
    let theirs = SettingsServer()
    phone[.clock] = "24"
    try await phone.sync(as: "someone else", send: theirs.answer)
    #expect(Preferences.Key.allCases.allSatisfy { phone[$0] == nil })
    #expect(theirs.settings.isEmpty)
    #expect(mine.settings == ["colors": "light", "temperature": "celsius", "trip.map": "apple"])
  }

  @Test func anUnknownValueIsLeftAlone() async throws {
    let server = SettingsServer(["colors": "sepia", "language": "zh-Hans"])
    let phone = device().open()
    try await phone.sync(as: "me", send: server.answer)
    #expect(phone[.colors] == nil && phone[.language] == "zh-Hans")
    #expect(server.settings["colors"] == "sepia")
  }

  @Test func datesAndNumbersFollowTheChoices() {
    let phone = device().open()
    let america = Locale(identifier: "en_US")
    #expect(phone.locale(language: "en", device: america).firstDayOfWeek == .sunday)
    #expect(phone.usesFahrenheit(device: america))
    #expect(phone.homeCurrency(device: america) == "USD")
    phone[.clock] = "24"
    phone[.weekStart] = "monday"
    phone[.temperature] = "celsius"
    phone[.currency] = "CNY"
    let own = phone.locale(language: "en", device: america)
    #expect(own.region == "US" && own.firstDayOfWeek == .monday && own.hourCycle == .zeroToTwentyThree)
    var style = Date.FormatStyle(date: .omitted, time: .shortened).locale(own)
    style.timeZone = .gmt
    #expect(Date(timeIntervalSince1970: 21 * 3600).formatted(style) == "21:00")
    #expect(!phone.usesFahrenheit(device: america) && phone.homeCurrency(device: america) == "CNY")
    // An app in Chinese on a phone set to English still shows Chinese dates.
    let chinese = phone.locale(language: "zh-Hans", device: america)
    #expect(chinese.language.languageCode == "zh" && chinese.firstDayOfWeek == .monday)
    #expect(device().open().homeCurrency(device: Locale(identifier: "en_ZA")) == "USD")
  }
}

@Suite struct CropTests {
  @Test func staysInsideThePicture() {
    let tall = CGSize(width: 300, height: 600)
    let first = Crop.first(in: tall)
    #expect(first.rect(in: tall) == CGRect(x: 0, y: 90, width: 300, height: 300))
    #expect(first.moved(right: 1, down: 5, in: tall).rect(in: tall).origin == .zero)
    let close = Crop(x: 0, y: 1, zoom: 9).inside(tall)
    #expect(close.zoom == Crop.maxZoom)
    #expect(close.rect(in: tall) == CGRect(x: 0, y: 525, width: 75, height: 75))
  }
}

extension PreferencesTests {
  /// `packages/web/account/src/preferences.test.ts` expects the same faces.
  @Test func everyoneHasTheSameFaceEverywhere() {
    #expect(PersonFace.first(for: "a") == PersonFace.all[97 % 12])
    #expect(PersonFace.first(for: "ab") == PersonFace.all[(97 + 98) % 12])
    #expect(PersonFace.tint("🐧") == .sky)
  }

  @Test func aFaceThisAppDoesNotKnowIsLeftOut() async throws {
    let server = SettingsServer(["face": "a word"])
    let phone = device().open()
    try await phone.sync(as: "me", send: server.answer)
    #expect(phone[.face] == nil)
    server.settings["face"] = "🦊"
    try await phone.sync(as: "me", send: server.answer)
    #expect(phone[.face] == "🦊")
  }
}
