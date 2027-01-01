import Foundation
import Observation

/// What a person chose for all of their apps. A missing choice follows the device. This app keeps a
/// copy, so choices work offline and before signing in, and `sync` brings them to the person's other
/// apps and devices. `packages/web/account/src/preferences.ts` does the same on the web.
@MainActor @Observable public final class Preferences {
  /// Matches the names on the server.
  public enum Key: String, CaseIterable, Sendable {
    case language, colors, temperature, clock, weekStart, currency
    /// Photos and texts about sights, which the server looks up elsewhere. Shown while nothing is
    /// chosen.
    case sights
    /// Stands for the person, also in place of their photo.
    case face

    /// Nil where any value is fine.
    var options: [String]? {
      switch self {
      case .language: nil
      case .colors: ["light", "dark"]
      case .temperature: ["celsius", "fahrenheit"]
      case .clock: ["12", "24"]
      case .weekStart: ["monday", "saturday", "sunday"]
      case .currency: Preferences.currencies
      case .sights: ["hidden"]
      case .face: PersonFace.all
      }
    }
  }
  /// Sends a request as the signed-in person. `path` starts after `/v1/`.
  public typealias Send = @MainActor (_ path: String, _ method: String, _ body: Data?) async throws -> Data

  private struct Saved: Codable, Equatable {
    var values: [String: String] = [:]
    /// Not on the server yet. Nil inside means back to following the device.
    var pending: [String: String?] = [:]
    /// Whose choices these are.
    var owner: String?
  }
  private struct Settings: Codable { let settings: [String: String] }
  private struct Change: Encodable { let settings: [String: String?] }

  private static let place = "tupa.preferences"
  private var saved: Saved
  @ObservationIgnored private let defaults: UserDefaults
  @ObservationIgnored private var running: Task<Void, any Error>?

  public init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
    saved =
      defaults.data(forKey: Self.place).flatMap { try? JSONDecoder().decode(Saved.self, from: $0) }
      ?? Saved()
  }

  /// Nil follows the device.
  public subscript(key: Key) -> String? {
    get { saved.values[key.rawValue] }
    set {
      guard newValue != self[key] else { return }
      saved.values[key.rawValue] = newValue
      saved.pending.updateValue(newValue, forKey: key.rawValue)
      keep()
    }
  }

  /// Whether a choice made here has not reached the person's server.
  public var isWaiting: Bool { !saved.pending.isEmpty }

  /// Sends what changed here and takes over the rest. `person` tells apart the same account on two
  /// servers.
  public func sync(as person: String, send: @escaping Send) async throws {
    while let running { _ = try? await running.value }
    let task = Task { try await exchange(person, send) }
    running = task
    defer { running = nil }
    try await task.value
  }

  private func exchange(_ person: String, _ send: Send) async throws {
    func read() async throws -> [String: String] {
      try JSONDecoder().decode(Settings.self, from: try await send("me/settings", "GET", nil)).settings
    }
    func change(_ values: [String: String?]) async throws -> [String: String] {
      let body = try JSONEncoder().encode(Change(settings: values))
      return try JSONDecoder().decode(
        Settings.self, from: try await send("me/settings", "PATCH", body)
      ).settings
    }
    let isOwner = saved.owner == person
    var sent = saved.pending
    var remote: [String: String]
    if isOwner {
      remote = sent.isEmpty ? try await read() : try await change(sent)
    } else {
      remote = try await read()
      // Choices from before the first sign-in fill the gaps. Those of someone else stay out.
      sent = [:]
      if saved.owner == nil {
        for (key, value) in saved.values where remote[key] == nil { sent.updateValue(value, forKey: key) }
      }
      if !sent.isEmpty { remote = try await change(sent) }
    }
    // A choice made while this was on its way goes next, and is not replaced now.
    let later = isOwner ? saved.pending.filter { sent[$0.key] != .some($0.value) } : [:]
    var next = Saved(pending: later, owner: person)
    for key in Key.allCases.map(\.rawValue) {
      let value = later[key] == nil ? remote[key] : saved.values[key]
      // A newer app may have saved a value that this one does not know.
      if let value, Key(rawValue: key)?.options?.contains(value) ?? true { next.values[key] = value }
    }
    guard next != saved else { return }
    saved = next
    keep()
  }

  private func keep() {
    if let data = try? JSONEncoder().encode(saved) { defaults.set(data, forKey: Self.place) }
  }

  // MARK: What apps read

  /// The language of the app with the region of the device and what the person chose. Dates, times
  /// and calendars made with it follow their choices.
  public func locale(language: String, device: Locale = .autoupdatingCurrent) -> Locale {
    let own = Locale(identifier: language)
    let same = own.language.languageCode == device.language.languageCode
    var parts = Locale.Components(locale: same ? device : own)
    if !same { parts.region = own.region ?? device.region }
    switch self[.clock] {
    case "12": parts.hourCycle = .oneToTwelve
    case "24": parts.hourCycle = .zeroToTwentyThree
    default: if !same { parts.hourCycle = device.hourCycle }
    }
    switch self[.weekStart] {
    case "monday": parts.firstDayOfWeek = .monday
    case "saturday": parts.firstDayOfWeek = .saturday
    case "sunday": parts.firstDayOfWeek = .sunday
    default: if !same { parts.firstDayOfWeek = device.firstDayOfWeek }
    }
    return Locale(components: parts)
  }

  public var usesFahrenheit: Bool { usesFahrenheit(device: .autoupdatingCurrent) }
  func usesFahrenheit(device: Locale) -> Bool {
    if let chosen = self[.temperature] { return chosen == "fahrenheit" }
    return ["US", "LR", "KY", "BS", "PW", "FM", "MH"].contains(device.region?.identifier ?? "")
  }

  /// What amounts start in, such as `USD`.
  public var homeCurrency: String { homeCurrency(device: .autoupdatingCurrent) }
  func homeCurrency(device: Locale) -> String {
    let own = device.currency?.identifier.uppercased() ?? "USD"
    return self[.currency] ?? (Self.currencies.contains(own) ? own : "USD")
  }

  /// The currencies that every Tupa app offers.
  public nonisolated static let currencies = [
    "AUD", "BRL", "CAD", "CHF", "CNY", "EUR", "GBP", "HKD", "INR", "JPY", "KRW", "MXN", "NZD", "SEK",
    "SGD", "THB", "TWD", "USD",
  ]
}
