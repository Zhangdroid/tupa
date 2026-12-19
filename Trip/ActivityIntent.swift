import Foundation

struct ActivityIntent {
  let query: String
  let generic: Bool
  let tomorrow: Bool
  let hour: Int?
  let minute: Int

  init(_ text: String) {
    let raw = text.lowercased().trimmingCharacters(
      in: .whitespacesAndNewlines.union(.punctuationCharacters))
    tomorrow = raw.contains("明天") || raw.contains("tomorrow")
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
    let stripped = raw.replacingOccurrences(of: clockPattern, with: "", options: .regularExpression)
      .replacingOccurrences(
        of: #"^(?:我想|我要|我们|今天|明天|上午|下午|晚上|早上|去|逛|参观|\s)+"#, with: "", options: .regularExpression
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
  func name(near city: String) -> String {
    let name = city.components(separatedBy: ",").first ?? city
    return generic && !name.isEmpty ? "\(name) \(query)" : query
  }
}
