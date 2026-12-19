import Foundation

struct ActivityIntent {
  let query: String
  let generic: Bool
  let tomorrow: Bool
  private let day: Int?
  private let month: Int?
  private static let datePattern =
    #"(?<![0-9一二三四五六七八九十])(?:([0-9一二三四五六七八九十]{1,3})\s*月\s*)?([0-9一二三四五六七八九十]{1,3})\s*[号號日]|\b(?:on\s+)?(?:the\s+)?([0-9]{1,2})(?:st|nd|rd|th)\b"#
  private static func number(_ value: String) -> Int? {
    if let n = Int(value) { return n }
    let parts = value.components(separatedBy: "十")
    func digit(_ s: String) -> Int? {
      guard s.count == 1 else { return nil }
      return s.first?.wholeNumberValue
    }
    if parts.count == 1 { return digit(value) }
    guard parts.count == 2, let tens = parts[0].isEmpty ? 1 : digit(parts[0]),
      let ones = parts[1].isEmpty ? 0 : digit(parts[1])
    else { return nil }
    return tens * 10 + ones
  }
  let hour: Int?
  let minute: Int

  init(_ text: String) {
    let raw = text.lowercased().trimmingCharacters(
      in: .whitespacesAndNewlines.union(.punctuationCharacters))
    tomorrow = raw.contains("明天") || raw.contains("tomorrow")
    let found = try? NSRegularExpression(pattern: Self.datePattern).firstMatch(
      in: raw, range: NSRange(raw.startIndex..., in: raw))
    func number(_ index: Int) -> Int? {
      guard let found, let range = Range(found.range(at: index), in: raw) else { return nil }
      return Self.number(String(raw[range]))
    }
    month = number(1)
    day = number(2) ?? number(3)
    let aliases = [
      ("野生动物园", "safari park"), ("动物园", "zoo"), ("動物園", "zoo"), ("水族馆", "aquarium"),
      ("水族館", "aquarium"), ("海洋世界", "SeaWorld"), ("美术馆", "art museum"), ("博物馆", "museum"),
      ("博物館", "museum"), ("植物园", "botanical garden"), ("游乐园", "amusement park"),
      ("游乐场", "amusement park"), ("海滩", "beach"), ("海边", "beach"), ("公园", "park"),
      ("机场", "airport"), ("火车站", "train station"), ("酒店", "hotel"), ("餐厅", "restaurant"),
      ("咖啡店", "coffee shop"), ("咖啡馆", "coffee shop"), ("zoo", "zoo"), ("aquarium", "aquarium"),
      ("museum", "museum"), ("airport", "airport"), ("beach", "beach"), ("park", "park"),
    ]
    let cleaned = raw.replacingOccurrences(of: " ", with: "")
    let clockPattern =
      #"([0-9]{1,2}|[一二两三四五六七八九十]{1,3})(?:点|點|:)([0-9]{1,2}|半)?|([0-9]{1,2})\s*(?:am|pm)"#
    let regex = try? NSRegularExpression(pattern: clockPattern)
    let match = regex?.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw))
    func group(_ i: Int) -> String {
      guard let match, let range = Range(match.range(at: i), in: raw) else { return "" }
      return String(raw[range])
    }
    let digits = [
      "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10,
      "十一": 11, "十二": 12,
    ]
    var hours = Int(group(1)) ?? digits[group(1)] ?? Int(group(3))
    if let h = hours, h < 12, raw.contains("下午") || raw.contains("晚上") || raw.contains("pm") {
      hours = h + 12
    }
    if hours == 12 && (raw.contains("am") || raw.contains("凌晨")) { hours = 0 }
    hour = hours.flatMap { (0...23).contains($0) ? $0 : nil }
    minute = group(2) == "半" ? 30 : min(59, Int(group(2)) ?? 0)
    let stripped = raw.replacingOccurrences(
      of: Self.datePattern, with: "", options: .regularExpression
    ).replacingOccurrences(of: clockPattern, with: "", options: .regularExpression)
      .replacingOccurrences(
        of: #"^(?:我想|我要|我们|我|今天|明天|上午|下午|晚上|早上|去|逛|参观|\s)+"#, with: "", options: .regularExpression
      )
      .trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
    if let pair = aliases.first(where: { key, _ in
      if key.first?.isASCII == true {
        return raw.split(whereSeparator: { !$0.isLetter }).contains(Substring(key))
      }
      return cleaned.contains(key)
    }) {
      // Send a place term, not free-form dictation, to the maps search service.
      generic =
        !stripped.hasSuffix(pair.0) || stripped == pair.0 || stripped == pair.1
        || raw.hasPrefix("go to ") || raw.hasPrefix("visit ") || stripped.count > 40
        || stripped.contains(where: { $0.isNumber || $0.isPunctuation || $0.isSymbol })
      query = generic ? pair.1 : stripped
    } else {
      query = ""
      generic = false
    }
  }
  func resolvedDate(defaultDate: Date, trip: Trip, now: Date) -> Date {
    let cal = trip.calendar
    var base = defaultDate
    if let day, (1...31).contains(day) {
      let first = cal.startOfDay(for: trip.start)
      let last = cal.startOfDay(for: trip.end)
      // Resolve relative to the selected trip day, including trips spanning New Year.
      let candidates = (-12...12).compactMap { delta -> Date? in
        guard let anchor = cal.date(byAdding: .month, value: delta, to: defaultDate),
          month == nil || month == cal.component(.month, from: anchor),
          let start = cal.dateInterval(of: .month, for: anchor)?.start,
          let date = cal.date(byAdding: .day, value: day - 1, to: start),
          cal.component(.day, from: date) == day
        else { return nil }
        return date
      }
      let within = candidates.filter { $0 >= first && $0 <= last }
      let pool =
        within.isEmpty
        ? candidates.filter {
          month != nil || cal.isDate($0, equalTo: defaultDate, toGranularity: .month)
        } : within
      base =
        pool.min { abs($0.timeIntervalSince(defaultDate)) < abs($1.timeIntervalSince(defaultDate)) }
        ?? defaultDate
    } else if tomorrow {
      base = cal.date(byAdding: .day, value: 1, to: now) ?? defaultDate
    }
    guard base != defaultDate || hour != nil else { return defaultDate }
    return cal.date(
      bySettingHour: hour ?? cal.component(.hour, from: defaultDate),
      minute: hour == nil ? cal.component(.minute, from: defaultDate) : minute, second: 0, of: base)
      ?? defaultDate
  }

  func name(near city: String) -> String {
    let name = city.components(separatedBy: ",").first ?? city
    return generic && !name.isEmpty ? "\(name) \(query)" : query
  }
}
