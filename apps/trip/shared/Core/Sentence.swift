import Foundation
import Synchronization
import TupaTime

// One line that a person wrote or said becomes a filled form. It runs on the device, so nothing is
// sent anywhere. `src/core/sentence.ts` does the same, and both run `Tests/sentences.json`.

/// A plan, or an idea while it has no day.
public struct StopDraft: Hashable, Sendable {
  public var title: String
  public var kind: StopKind
  public var day: Day?
  public var time: String?
  public var endTime: String?
  public var nights: Int?
  public var place: String?
  public var number: String?
  /// The number of the booking.
  public var code: String?
  public var price: Price?
  public var people: [String]?
  public var status: StopStatus?
}
public struct ExpenseDraft: Hashable, Sendable {
  public var title: String
  public var price: Price
  public var day: Day?
  public var payer: String?
  public var sharedBy: [String]?
}
public enum Draft: Hashable, Sendable {
  case stop(StopDraft)
  case expense(ExpenseDraft)
  /// Something to do without a day.
  case idea(StopDraft)
  /// Something for the list, such as what to buy.
  case task(String)
}

public struct SentenceContext: Sendable {
  public struct Person: Sendable {
    let id: String
    let name: String
    public init(id: String, name: String) { (self.id, self.name) = (id, name) }
  }
  public let today: Day
  let startDay: Day?
  let endDay: Day?
  let currency: String
  let people: [Person]
  let monthFirst: Bool
  /// What time it is there, where no day means today. At one in the afternoon 凌晨1点 is still to come.
  let clock: String?
  /// Someone said already that this is an expense, so a number needs no currency to be its price.
  let spends: Bool
  /// The person who uses the app comes first in `people`. The days are those of the trip, when it
  /// has any. `monthFirst` says whether 4/5 is the fifth of April.
  public init(
    today: Day, startDay: Day? = nil, endDay: Day? = nil, currency: String, people: [Person],
    monthFirst: Bool, spends: Bool = false, clock: String? = nil
  ) {
    self.today = today
    self.startDay = startDay
    self.endDay = endDay ?? startDay
    self.currency = currency
    self.people = people
    self.monthFirst = monthFirst
    self.spends = spends
    self.clock = clock
  }
}

/// Says in other words what the rest would not understand: 大后天 is in three days, 半夜12点 is 0:00,
/// AA splits a bill, and a taxi for 1200 has a price.
private func rewrite(_ text: String) -> String {
  words.rewrites.reduce(text) { line, pair in
    Pattern(pair[0]).replace(in: line) { groups in
      // The last one first, so that no group is looked for in what another one brought.
      groups.indices.dropFirst().reversed().reduce(pair[1]) { line, index in
        line.replacingOccurrences(of: "$\(index)", with: groups[index] ?? "")
      }
    }
  }
}

/// Reads one line. Everything it finds can still be changed in the form.
public func readSentence(_ text: String, _ context: SentenceContext) -> Draft? {
  let short = Pattern("([今明后後昨])([早晚])(?!上|餐|饭|飯)")
  // 明晚 is short for 明天晚上, and 今早 for 今天早上.
  let whole = short.replace(in: text.precomposedStringWithCanonicalMapping) {
    $0[0] == "今晚" ? "今晚" : "\($0[1]!)天\($0[2]!)上"
  }
  // 周五晚 is not five nights.
  let everything = Pattern("(?:[周週]|星期|[礼禮]拜)[一二三四五六日天][早晚](?!上|餐|饭|飯)").replace(in: whole) {
    $0[0]! + "上"
  }
  .split(whereSeparator: \.isWhitespace).joined(separator: " ")
  // 小米付 is short for 小米付的.
  let paying = Pattern("(?<![已支豆])付(?=$|[\\s，。,.])").replace(in: everything) { _ in "付的" }
  let told = rewrite(paying)
  // "Remind me to" is no part of what there is to do.
  let written = Pattern("^\(anyOf(words.task))[\\s:：,，]*(?=.)").replace(in: told) { _ in "" }
  guard !written.isEmpty else { return nil }
  let line = writeDates(writeAmounts(written))
  let reader = Reader(line)
  let paid = reader.has(words.paid)
  var kind = readKind(line)
  // What was paid already is an expense, and that has no place for a code.
  let code = paid ? nil : readCode(reader)
  let number: (kind: StopKind, text: String)? =
    // Chinese leaves no space around it.
    reader.take(
      "(?<![\\p{Script=Latin}\\p{N}])(?![GDCZTK]\\d{1,4}(?:次|高铁|高鐵|动车|動車|火车|火車))([A-Z][A-Z\\d]|\\d[A-Z])(\\s?)(\\d{1,4})(?![\\p{Script=Latin}\\p{N}:次])"
    ) {
      let (carrier, digits) = ($0[1]!, $0[3]!)
      let name = carrier.uppercased()
      // The search ignores case. Small letters are only a flight when nothing else looks like it.
      let small = $0[2]!.isEmpty && digits.count > 2 && carrier.allSatisfy(\.isLowercase)
      return (name == carrier || small)
        && !["AM", "PM", "ON", "AT", "IN", "TO", "NO", "US", "RM", "HK", "NT"].contains(name)
        ? (.flight, "\(name) \(digits)") : nil
    }
    ?? reader.take("(?<![\\p{Script=Latin}\\p{N}])([GDCZTK]\\d{1,4})(?=次|高铁|高鐵|动车|動車|火车|火車|[^\\p{L}\\p{N}]|$)次?") {
      $0[1]!.first!.isUppercase ? (.train, $0[1]!) : nil
    }
  if let number, kind != .train { kind = number.kind }
  let total = reader.has(words.total)
  var price = readPrice(reader, context, paid)
  let who = readPeople(reader, context, priced: price != nil)
  if let one = price, reader.drop(anyOf(words.each)) {
    let people = who.people?.count ?? context.people.count
    price = Price(minor: one.minor * people, currency: one.currency)
  }
  let perNight = anyOf(words.perNight)
  let nightly = price != nil && reader.drop("\(perNight)\\s*\(gap)|\(gap)\\s*\(perNight)")
  var nights: Int? = reader.take(
    "住?(\(anyOf(Array(words.numbers.keys)))|[\(han)\\d]{1,3})\\s*(?:个|個)?\(anyOf(words.nights))(?!上)"
  ) { count($0[1]!).flatMap { (1..<100).contains($0) ? $0 : nil } }
  if nights != nil, kind != .flight { kind = .stay }
  let moves = kind == .flight || kind == .train || kind == .transport
  let ending =
    kind == .stay
    ? readEnding(reader, context, words.checkOut, stays: true)
    : moves ? readEnding(reader, context, words.arrive, stays: false) : nil
  let tripDay = readTripDay(reader, context)
  let holiday = readHoliday(reader, context)
  let (time, until) = readTime(
    reader, late: reader.has(words.late) || holiday?.night == true, early: moves)
  // Where clocks count to 24, an earlier arrival is on the next day.
  let whole24 = Pattern("(?<!\\d)(?:1[3-9]|2[0-3])[:：]").matches(line)
  var ended = ending?.time
  if let time, let end = ended, moves, !whole24 { ended = afterNoon(time, end) }
  let endTime = until ?? ended
  if time != nil, moves {
    let leaves = anyOf(words.depart)
    reader.drop("\(leaves)(?=\\s*(?:at\\s+)?\(gap))|(?<=\(gap)\\s{0,2})\(leaves)")
  }
  let tonight = reader.take(anyOf(words.tonight)) { _ in context.today }
  let isOver = if let time, let clock = context.clock { time < "05:00" && time < clock } else { false }
  let soon = isOver ? context.today.adding(1) : nil
  let day = tripDay ?? readDay(reader, context) ?? tonight ?? holiday?.day ?? soon
  let stayed = day.flatMap { nightsTo($0, ending?.day) ?? readNights(reader, context, $0) }
  if kind == .stay {
    nights = nights ?? stayed
    if time == nil { reader.drop(anyOf(words.evening)) }
  }
  if let one = price, let nights, nightly {
    price = Price(minor: one.minor * nights, currency: one.currency)
  }
  let booked = reader.drop(anyOf(words.booked)) || code != nil
  // 去 stays, because it says where.
  let wish = (reader.drop("想(?=去)") || reader.drop(anyOf(words.wish))) && day == nil
  let maybe = !booked && (reader.drop(anyOf(words.maybe)) || wish)
  if maybe { while reader.drop(anyOf(words.maybe)) {} }

  let asked = written != told
  let errand = Pattern("^\(anyOf(words.errand)).").matches(written)
  let plain = price == nil && day == nil && nights == nil && number == nil && !booked && !maybe
  if time == nil, asked || (errand && plain) {
    return .task(written.prefix(1).uppercased() + written.dropFirst())
  }

  let planned = time != nil || nights != nil || number != nil || booked || maybe
  if let price, paid || (!planned && (day ?? context.today) <= context.today) {
    while reader.drop(anyOf(words.paid + (total ? words.total : []))) {}
    // 三个人 and "for the three of us" mean everyone.
    _ = reader.take(
      "(?:for\\s+)?(?:all\\s+|the\\s+)?(\(anyOf(Array(words.numbers.keys)))|[\(han)\\d]{1,3})\\s*(?:of us|people|[个個]?人)"
    ) { count($0[1]!) == context.people.count ? true : nil }
    return .expense(
      ExpenseDraft(
        title: clean(reader.rest), price: price, day: day, payer: who.payer, sharedBy: who.people))
  }
  // The nights say that it is a stay, so its name is enough.
  if nights != nil,
    let found = Pattern("\(anyOf(words.checkIn))\\s*").first(in: reader.rest)
  {
    let named = (reader.rest as NSString).replacingCharacters(in: found.range, with: gap)
    if !clean(named).isEmpty { reader.rest = named }
  }
  let said = clean(reader.rest)
  // 住大阪 stands under a night, where 住在 is written already.
  let lodging =
    kind == .stay ? Pattern("^入?住在?(\\p{Script=Han}{2,}.*)$").first(in: said)?.groups[1] : nil
  let title = lodging ?? said
  var draft = StopDraft(title: title, kind: kind ?? .activity)
  (draft.day, draft.time, draft.endTime, draft.nights) = (day, time, endTime, nights)
  (draft.place, draft.number, draft.price) = (
    place(in: said, draft.kind) ?? (moves ? nil : goal(in: reader.rest)), number?.text, price
  )
  if let people = who.people, people.count < context.people.count { draft.people = people }
  draft.code = code
  draft.status = booked ? .booked : maybe ? .maybe : nil
  let isPlan = day != nil || time != nil || nights != nil || number != nil
  return isPlan ? .stop(draft) : .idea(draft)
}

// MARK: - Words

struct Words: Decodable {
  /// What some words mean in others that are understood, as patterns.
  let rewrites: [[String]]
  /// What someone looks for who wants everything of one kind.
  let looked: [String: [String]]
  let today, tonight, tomorrow, dayAfter, yesterday: [String]
  let weekdays, months: [[String]]
  let morning, afternoon, evening, noon, midnight, nights: [String]
  let numbers, minutes: [String: Int]
  let kinds: [String: [String]]
  let late, paid, maybe, booked, code, each, perNight, with, and, at, filler, loose, leading: [String]
  let wish, midday, around, total, nearStay, firstDay, lastDay, notHoliday: [String]
  let ordinals, spoken: [String: Int]
  let holidays: [String: [String]]
  let currencies: [String: [String]]
  let refund, journey, journeyOf, days: [String]
  let task, errand, treat, mine, paidBy, me, checkIn, checkOut, depart, arrive: [String]
  /// With # for the number of days.
  let soon, soonWeeks: [String]
  let shortDays: [[String]]
}
let words: Words = decodeResource("words")

/// Stands where something was understood and taken out.
private let gap = "\u{1}"
private let han = "〇一二两兩三四五六七八九十"

private func isLatin(_ character: Character) -> Bool {
  Pattern("[\\p{Script=Latin}\\p{N}]").matches(String(character))
}
private func escape(_ text: String) -> String { NSRegularExpression.escapedPattern(for: text) }
private func longestFirst(_ list: [String]) -> [String] {
  list.sorted { ($0.utf16.count, $1) > ($1.utf16.count, $0) }
}
/// Any of these words. A word in Latin letters stands alone, others can touch their neighbors.
func anyOf(_ list: [String]) -> String {
  let found = longestFirst(list).map { word in
    (isLatin(word.first!) ? "(?<!\\p{L})" : "") + escape(word)
      + (isLatin(word.last!) ? "(?!\\p{L})" : "")
  }
  return "(?:" + found.joined(separator: "|") + ")"
}

/// 7, 七 or 二十三, also `three`.
private func count(_ text: String) -> Int? {
  if let number = Int(text) { return number }
  if let named = words.numbers[text.lowercased()] { return named }
  func digit(_ one: Substring) -> Int? {
    let digits = Array("〇一二三四五六七八九")
    guard one.count == 1, let first = one.first else { return nil }
    return digits.firstIndex(of: "两兩".contains(first) ? "二" : first)
  }
  let parts = text.split(separator: "十", omittingEmptySubsequences: false)
  if parts.count == 1 { return digit(parts[0]) }
  guard parts.count == 2 else { return nil }
  return (parts[0].isEmpty ? 1 : digit(parts[0]) ?? 0) * 10 + (digit(parts[1]) ?? 0)
}

private let cjkAmount = "〇零一二两兩三四五六七八九十百千万萬"
/// 八十五, 二百一十六 or 一百五, which is 150.
private func amountOf(_ text: String) -> Int {
  var (total, digit, unit) = (0, 0, 1)
  for one in text {
    switch one {
    case "万", "萬": (total, digit, unit) = (max(total + digit, 1) * 10_000, 0, 10_000)
    case "十", "百", "千":
      unit = one == "十" ? 10 : one == "百" ? 100 : 1000
      (total, digit) = (total + max(digit, 1) * unit, 0)
    default:
      digit = one == "零" ? 0 : count(String(one)) ?? 0
      if digit == 0 { unit = 1 }
    }
  }
  return total + (unit >= 100 ? digit * unit / 10 : digit)
}
/// Amounts that were spoken become digits: 三十二块五, eighty five dollars.
private func writeAmounts(_ line: String) -> String {
  let names = words.currencies.values.flatMap(\.self)
  let others = names.filter { !isLatin($0.last!) && $0.last!.isLetter }
  let yuan = Pattern(
    "(?<![\\d.,])([\(cjkAmount)]{1,9})\\s*(\(anyOf(others)))(?:(半|[一二三四五六七八九])[毛角]?(?!\\p{Script=Han}))?(\\p{Script=Han})?"
  )
  .replace(in: line) {
    let (value, name, tenth, next) = (amountOf($0[1]!), $0[2]!, $0[3], $0[4])
    // 一块 also means together, and 三块 counts pieces.
    let pieces = (name == "块" || name == "塊") && value < 10 && tenth == nil
    if value == 0 || (pieces && next != nil) { return $0[0]! }
    let cents = tenth.map { $0 == "半" ? ".5" : ".\(count($0)!)" } ?? ""
    return "\(value)\(cents)\(name)\(next ?? "")"
  }
  let paid = Pattern(
    "(\(anyOf(words.paid + words.total)))\\s*([\(cjkAmount)]{2,9})(?=$|[\\s，。,.])"
  )
  .replace(in: yuan) { "\($0[1]!)\(amountOf($0[2]!))" }
  let parts = anyOf(Array(words.spoken.keys) + ["hundred", "thousand", "and", "a"])
  let latin = names.filter { $0 != "won" && Pattern("^[a-z]{3,}$", exact: true).matches($0) }
  return Pattern("((?:\(parts)[\\s-]+)+)(\(anyOf(latin)))").replace(in: paid) {
    var (total, value) = (0, 0)
    for word in $0[1]!.lowercased().split(whereSeparator: { $0.isWhitespace || $0 == "-" }) {
      switch word {
      case "hundred": value = max(value, 1) * 100
      case "thousand": (total, value) = (total + max(value, 1) * 1000, 0)
      default: value += words.spoken[String(word)] ?? 0
      }
    }
    return total + value > 0 ? "\(total + value) \($0[2]!)" : $0[0]!
  }
}

/// "27-30 Dec" says the month once. Each day gets it, so that both can be read.
private func writeDates(_ line: String) -> String {
  let month = "(\(words.months.map(anyOf).joined(separator: "|")))\\.?"
  let date = "(\\d{1,2}(?:st|nd|rd|th|\\.)?)"
  let digits = "([\(han)\\d]{1,3})"
  let before = Pattern("(?<![\\d:./-])\(date)\(to)\(date)\\s+(?:of\\s+|de\\s+)?\(month)")
    .replace(in: line) { "\($0[1]!) \($0[3]!) - \($0[2]!) \($0[3]!)" }
  let after = Pattern(
    "\(month)\\s+\(date)\(to)\(date)(?![\\d:]|\\s*[ap]\\.?m|\\s+\(month))"
  )
  .replace(in: before) { "\($0[1]!) \($0[2]!) - \($0[1]!) \($0[3]!)" }
  return Pattern(
    "(\(digits)\\s*月\\s*)?(?<!第|\\d)\(digits)\(to)\(digits)\\s*([日号號])(?!元|円)"
  )
  .replace(in: after) {
    let (month, day) = ($0[1] ?? "", $0[5]!)
    return "\(month)\($0[3]!)\(day) - \(month)\($0[4]!)\(day)"
  }
}

struct Pattern {
  typealias Groups = [String?]
  private static let made = Mutex<[String: NSRegularExpression]>([:])
  private let expression: NSRegularExpression

  /// Making one takes longer than using it, and a sentence is read again with every letter.
  init(_ source: String, exact: Bool = false) {
    expression = Self.made.withLock { made in
      let key = (exact ? "=" : "") + source
      if let known = made[key] { return known }
      let new = try! NSRegularExpression(pattern: source, options: exact ? [] : .caseInsensitive)
      made[key] = new
      return new
    }
  }
  func all(in text: String) -> [(range: NSRange, groups: Groups)] {
    let whole = text as NSString
    return expression.matches(in: text, range: NSRange(location: 0, length: whole.length)).map {
      match in
      let groups = (0..<match.numberOfRanges).map { index -> String? in
        let range = match.range(at: index)
        return range.location == NSNotFound ? nil : whole.substring(with: range)
      }
      return (match.range, groups)
    }
  }
  func first(in text: String) -> (range: NSRange, groups: Groups)? { all(in: text).first }
  func matches(_ text: String) -> Bool { first(in: text) != nil }
  func replace(in text: String, _ make: (Groups) -> String) -> String {
    all(in: text).reversed().reduce(text) { text, match in
      (text as NSString).replacingCharacters(in: match.range, with: make(match.groups))
    }
  }
}

private final class Reader {
  var rest: String
  init(_ text: String) { rest = text }

  /// Takes the first match out, if `use` can make sense of it.
  func take<Value>(_ pattern: String, _ use: (Pattern.Groups) -> Value?) -> Value? {
    for match in Pattern(pattern).all(in: rest) {
      guard let value = use(match.groups) else { continue }
      rest = (rest as NSString).replacingCharacters(in: match.range, with: gap)
      return value
    }
    return nil
  }
  @discardableResult func drop(_ pattern: String) -> Bool { take(pattern) { _ in true } ?? false }
  func has(_ list: [String]) -> Bool { Pattern(anyOf(list)).matches(rest) }
}

// MARK: - Days and times

private func pad(_ value: Int) -> String { value < 10 ? "0\(value)" : String(value) }

/// The date of a day and month nearest to the trip, or the next one.
private func dated(_ month: Int?, _ date: Int?, _ context: SentenceContext) -> Day? {
  guard let month, let date, (1...12).contains(month), (1...31).contains(date) else { return nil }
  let from = context.startDay ?? context.today
  let year = Int(from.prefix(4))!
  return [year, year + 1].map { "\($0)-\(pad(month))-\(pad(date))" }
    .first { isDay($0) && $0 >= from.adding(-31) }
}
private func isDay(_ day: Day) -> Bool { day.date.day(in: .gmt) == day }

/// A day of the trip that fits, or else the next one from today.
private func nextDay(_ context: SentenceContext, _ fits: (Day) -> Bool) -> Day? {
  let from = max(context.startDay ?? context.today, context.today)
  if let day = (0..<366).lazy.map(from.adding).first(where: fits) { return day }
  // The trip is on, and the day is over.
  guard let start = context.startDay, let end = context.endDay else { return nil }
  return (0...max(0, start.days(until: end))).lazy.map(start.adding).first(where: fits)
}

/// The second day, our last evening, the day we arrive.
private func readTripDay(_ reader: Reader, _ context: SentenceContext) -> Day? {
  func nth(_ count: Int) -> Day? {
    count == 0 ? context.endDay : context.startDay?.adding(count - 1)
  }
  let trip =
    "(?:\\s+(?:of|der|du|del)\\s+(?:(?:the|our|my|this)\\s+)?(?:trip|vacation|holiday|reise|voyage|viaje))?"
  let names = "(?<!\\p{L})(?:day|tag|jour|día|날)"
  let part = "(?:morning|afternoon|evening|night|abend|morgen|soir|matin|noche|tarde)(?!\\p{L})"
  if let day: Day = reader.take(
    "(?<!\\p{L})(?:(on|am)\\s+)?((?:the|our|my|le|el)\\s+)?(\(anyOf(Array(words.ordinals.keys))))\\s+(?:(\(names))(?!\\p{L})\(trip)|(?=\(part)))",
    {
      guard let value = words.ordinals[$0[3]!.lowercased()] else { return nil }
      // "Last night" is over.
      let sure = value > 0 || $0[4] != nil || $0[2] != nil || $0[1]?.lowercased() == "am"
      return sure ? nth(value) : nil
    })
  {
    return day
  }
  if let day: Day = reader.take(
    "\(names)\\s*(\\d{1,2}(?![\\d:])|\(anyOf(Array(words.numbers.keys))))\(trip)|(?:[这這]次)?(?:(?:旅行|旅程|行程)[中的]*)?第\\s*([\(han)\\d]{1,3})\\s*[天日]|([\(han)\\d]{1,3})日目|(\\d{1,2})일차",
    {
      guard let count = ($0[1] ?? $0[2] ?? $0[3] ?? $0[4]).flatMap(count), count > 0 else {
        return nil
      }
      return nth(count)
    })
  {
    return day
  }
  return reader.take(anyOf(words.firstDay)) { _ in context.startDay }
    ?? reader.take(anyOf(words.lastDay)) { _ in context.endDay }
}

/// Christmas Eve. "Christmas dinner" keeps its name, and a Christmas market can be any day.
private func readHoliday(_ reader: Reader, _ context: SentenceContext) -> (day: Day, night: Bool)? {
  let names = words.holidays.values.flatMap(\.self)
  let name = "(\(anyOf(names)))(?!\\s*\(anyOf(words.notHoliday)))"
  func read(_ text: String) -> (day: Day, night: Bool)? {
    guard let date = words.holidays.first(where: { $0.value.contains(text.lowercased()) })?.key,
      let day = dated(Int(date.prefix(2)), Int(date.suffix(2)), context)
    else { return nil }
    return (day, text.contains("夜"))
  }
  return reader.take(
    "(?<!\\p{L})(?:on|an|at|zu|à|en|for)\\s+\(name)|\(name)(?=\\s*(?:$|[\(gap),.;]))"
  ) { read(($0[1] ?? $0[2])!) }
    ?? reader.take(name) { isLatin($0[1]!.last!) ? nil : read($0[1]!) }
    ?? Pattern(name).first(in: reader.rest).flatMap { read($0.groups[1]!) }
}

/// "From the 24th to the 28th" and "Saturday and Sunday night" say how many nights.
private func readNights(_ reader: Reader, _ context: SentenceContext, _ day: Day) -> Int? {
  guard
    let found = Pattern("\(gap)(?:\\s*(\(anyOf(words.and)))\\s*|\(to))").first(in: reader.rest)
  else { return nil }
  let rest = reader.rest as NSString
  let after = Reader(
    Pattern("^the\\s+").replace(in: rest.substring(from: NSMaxRange(found.range))) { _ in "" })
  guard let end = readDay(after, context), end > day, after.rest.hasPrefix(gap) else { return nil }
  let both = found.groups[1] != nil
  let edge = Pattern(both ? "^\(gap)\\s*\(anyOf(words.nights + words.evening))" : "^\(gap)")
  guard edge.matches(after.rest) else { return nil }
  reader.rest =
    rest.substring(to: found.range.location) + edge.replace(in: after.rest) { _ in gap }
  return day.days(until: end) + (both ? 1 : 0)
}

/// "Sat 8pm" and "Fri dinner". The sun can shine on any day, so it needs a word beside it.
private func readShortDay(_ reader: Reader, _ context: SentenceContext) -> Day? {
  let any = anyOf(words.shortDays.flatMap(\.self))
  let clear = anyOf(words.shortDays.dropFirst(2).flatMap(\.self))
  return reader.take(
    "(?<!\\p{L})(?:on|this|next)\\s+(\(any))\\.?|(?<!(?:the|my)\\s)(\(any))\\.?(?=\\s*(?:at\\s+)?\(gap))"
      + "|^(\(clear))\\.?(?=\\s)|(\(clear))(?=\\s*(?:$|[,.;]))"
  ) {
    let name = ($0[1] ?? $0[2] ?? $0[3] ?? $0[4])!.lowercased()
    guard let weekday = words.shortDays.firstIndex(where: { $0.contains(name) }) else { return nil }
    return nextDay(context, on: weekday)
  }
}

/// The list of weekdays begins with Sunday.
private func nextDay(_ context: SentenceContext, on weekday: Int) -> Day? {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = .gmt
  return nextDay(context) { calendar.component(.weekday, from: $0.date) == weekday + 1 }
}

/// In two days, 三天后
private func readSoon(_ reader: Reader, _ today: Day) -> Day? {
  let many = "(\(anyOf(Array(words.numbers.keys)))|[\(han)\\d]{1,3})"
  for (said, unit) in words.soon.map({ ($0, 1) }) + words.soonWeeks.map({ ($0, 7) }) {
    let parts = said.split(separator: "#", omittingEmptySubsequences: false)
      .map { escape(String($0)) }
    let start = parts[0].isEmpty ? "" : "(?<!\\p{L})\(parts[0])"
    let day: Day? = reader.take("\(start)\(many)\\s*\(parts[1])(?!\\p{Script=Latin})") {
      guard let many = count($0[1]!), many > 0, many * unit < (unit > 1 ? 57 : 32) else {
        return nil
      }
      return today.adding(many * unit)
    }
    if let day { return day }
  }
  return nil
}

/// How many nights lie before the day of leaving. "Friday to Monday" goes into the next week.
private func nightsTo(_ day: Day, _ end: Day?) -> Int? {
  guard let end else { return nil }
  let nights = day.days(until: end)
  return nights > 0 ? nights : (-6 ... -1).contains(nights) ? nights + 7 : nil
}

private func readDay(_ reader: Reader, _ context: SentenceContext) -> Day? {
  let month = "(" + words.months.map(anyOf).joined(separator: "|") + ")\\.?"
  func position(_ text: String, in lists: [[String]]) -> Int? {
    lists.firstIndex { Pattern(anyOf($0)).matches(text) }
  }
  func monthOf(_ text: String) -> Int? { position(text, in: words.months).map { $0 + 1 } }
  let ending = "(?:st|nd|rd|th|\\.|er)?"
  let today = context.today
  if let day: Day = reader.take(
    "(\\d{4})-(\\d{1,2})-(\\d{1,2})",
    {
      let day = "\($0[1]!)-\(pad(Int($0[2]!)!))-\(pad(Int($0[3]!)!))"
      return isDay(day) ? day : nil
    })
  {
    return day
  }
  if let day = reader.take(
    "([\(han)\\d]{1,3})\\s*[月월]\\s*([\(han)\\d]{1,3})\\s*[日号號일]?",
    { dated(count($0[1]!), count($0[2]!), context) })
  {
    return day
  }
  if let day = reader.take(
    "\(month)\\s+(\\d{1,2})\(ending)(?![\\d:])", { dated(monthOf($0[1]!), Int($0[2]!), context) })
  {
    return day
  }
  if let day = reader.take(
    "(\\d{1,2})\(ending)\\s+(?:of\\s+|de\\s+)?\(month)",
    { dated(monthOf($0[2]!), Int($0[1]!), context) })
  {
    return day
  }
  if let day = reader.take(
    "(?<![\\d/])(\\d{1,2})/(\\d{1,2})(?![\\d/])",
    {
      let (a, b) = (Int($0[1]!), Int($0[2]!))
      // There is no month 29.
      let (usual, other) = (dated(a, b, context), dated(b, a, context))
      return context.monthFirst ? usual ?? other : other ?? usual
    })
  {
    return day
  }
  for (names, days) in [
    (words.dayAfter, 2), (words.tomorrow, 1), (words.today, 0), (words.yesterday, -1),
  ] where reader.drop(anyOf(names)) { return today.adding(days) }
  let weekdays = words.weekdays.map(anyOf).joined(separator: "|")
  if let day: Day = reader.take(
    "(?:(?<!\\p{L})(?:this|next)\\s+|这|這|下)?(\(weekdays))",
    {
      position($0[1]!, in: words.weekdays).flatMap { nextDay(context, on: $0) }
    })
  {
    return day
  }
  if let day = readShortDay(reader, context) ?? readSoon(reader, context.today) { return day }
  return reader.take(
    "([\(han)\\d]{1,3})\\s*[日号號](?!元|円)|(?:(?<!\\p{L})the\\s+)?(\\d{1,2})(?:st|nd|rd|th)(?!\\p{L})"
  ) {
    guard let date = ($0[1] ?? $0[2]).flatMap(count), (1...31).contains(date) else { return nil }
    return nextDay(context) { Int($0.suffix(2)) == date }
  }
}

private let to = "\\s*(?:-|–|—|~|～|to|until|till|到|至|から|bis|à|a|부터)\\s*"

private func readTime(
  _ reader: Reader, late: Bool, early: Bool
) -> (time: String?, endTime: String?) {
  // "tonight" says the part of the day, and its day was not read yet.
  let morning = reader.has(words.morning)
  let past = !morning && reader.has(words.afternoon + words.evening + words.tonight)
  let midday = reader.has(words.midday)
  let written = Pattern("(?<!\\d)0\\d[:：]").matches(reader.rest)
  func at(_ hours: Int?, _ minutes: Int? = 0, _ half: String? = nil) -> String? {
    guard let hours, let minutes, hours <= 24, minutes <= 59 else { return nil }
    var hour = hours == 24 ? 0 : hours
    let mark = half?.lowercased().first
    if mark == "p", hour < 12 { hour += 12 }
    if mark == "a", hour == 12 { hour = 0 }
    // Nobody has dinner at seven in the morning.
    if mark == nil, hour < 12, past || (!morning && late && hour > 0) {
      hour += 12
    } else if mark == nil, !morning, !written, (1..<6).contains(hour), midday || !early {
      // Few plans begin before six in the morning, except for a flight or a train.
      hour += 12
    }
    return pad(hour) + ":" + pad(minutes)
  }
  func number(_ text: String?) -> Int? { text.flatMap { Int($0) } }
  let mark = "(a\\.?m\\.?|p\\.?m\\.?)"
  let half = mark + "(?!\\p{L})"
  let clock = "(\\d{1,2})[:：](\\d{2})"
  let range: (String, String)? =
    reader.take("(?<!\\d)\(clock)\\s*\(mark)?\(to)\(clock)(?:\\s*\(half))?") {
      guard let start = at(number($0[1]), number($0[2]), $0[3] ?? $0[6]),
        let end = at(number($0[4]), number($0[5]), $0[6])
      else { return nil }
      return (start, end)
    }
    ?? reader.take("(?<!\\d)(\\d{1,2})\(to)(\\d{1,2})\\s*\(half)") {
      // From 11 to 1 PM begins before noon.
      let (from, until) = (Int($0[1]!)!, Int($0[2]!)!)
      guard let start = at(from, 0, from > until && from != 12 ? "a" : $0[3]),
        let end = at(until, 0, $0[3])
      else { return nil }
      return (start, end)
    }
  let named = anyOf(Array(words.numbers.keys))
  let hour = "(\\d{1,2}|\(named))"
  // What may follow an hour in words. "Dinner at Four Seasons" names no time.
  let days = words.today + words.tomorrow + words.dayAfter + words.tonight
  let parts = words.morning + words.afternoon + words.evening
  let next = ["on", "for", "am", "le", "el", "al"] + days + parts + words.with
  let after = "(?=\\s*(?:$|[\(gap),.;]|\(anyOf(next + words.weekdays.flatMap(\.self)))))"
  /// Minutes before or after a full hour.
  func around(_ hours: String, _ minutes: Int, _ half: String? = nil) -> String? {
    guard let hours = count(hours) else { return nil }
    let total = hours * 60 + minutes
    return at(total / 60 == 0 ? 12 : total / 60, (total + 60) % 60, half)
  }
  func single() -> String? {
    // Half past seven, viertel nach acht
    if let time: String = reader.take(
      "(\(anyOf(Array(words.minutes.keys))))\\s+\(hour)(?:\\s*\(half))?",
      { found in
        words.minutes[found[1]!.lowercased()].flatMap { around(found[2]!, $0, found[3]) }
      })
    {
      return time
    }
    // Sept heures et demie, las siete y media
    if let time: String = reader.take(
      "(?:\(hour)\\s*heures?|(?<!\\p{L})(?:a\\s+las?|las)\\s+\(hour))"
        + "(?:\\s+(et demie|y media)|\\s+(et quart|y cuarto)|\\s+(moins le quart|menos cuarto)|\\s*(\\d{2})(?!\\d))?\(after)",
      {
        around(
          ($0[1] ?? $0[2])!,
          $0[3] != nil ? 30 : $0[4] != nil ? 15 : $0[5] != nil ? -15 : Int($0[6] ?? "0")!)
      })
    {
      return time
    }
    // Ten o'clock, neun Uhr
    if let time: String = reader.take(
      "\(hour)\\s*(?:o['’]clock(?:\\s*\(half))?|uhr(?!\\p{L})(?:\\s*(\\d{2})(?![\\d.,%]|\\s*[$€£¥\\p{L}]))?)",
      { around($0[1]!, Int($0[3] ?? "0")!, $0[2]) })
    {
      return time
    }
    if let time: String = reader.take(
      "(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\s+\(half)",
      { around($0[1]!, 0, $0[2]) })
    {
      return time
    }
    if let time: String = reader.take(
      "(?:(?<!\\p{L})(?:at|um)|\(anyOf(words.around)))\\s+(?!once?\\b)(\(named))\(after)", { around($0[1]!, 0) })
    {
      return time
    }
    if let time = reader.take(
      "(?<!\\d)\(clock)(?:\\s*\(half)|\\s*uhr(?!\\p{L}))?(?!\\d)",
      { at(number($0[1]), number($0[2]), $0[3]) })
    {
      return time
    }
    if let time = reader.take("(?<!\\d)(\\d{1,2})\\s*\(half)", { at(number($0[1]), 0, $0[2]) }) {
      return time
    }
    if let time = reader.take(
      "([\(han)\\d]{1,3})\\s*[点點時时시](?:\\s*(半|반|一刻|三刻|[\(han)\\d]{1,3})\\s*[分분]?)?(?:钟|鐘)?",
      {
        let minutes: Int? =
          switch $0[2] {
          case nil: 0
          case "半", "반": 30
          case "一刻": 15
          case "三刻": 45
          case let some?: count(some)
          }
        return at(count($0[1]!), minutes)
      })
    {
      return time
    }
    // 19h30 and 19 Uhr
    if let time = reader.take(
      "(?<!\\d)(\\d{1,2})\\s*(?:h\\s*(\\d{2})?|uhr)(?!\\p{L})",
      { at(number($0[1]), number($0[2] ?? "0")) })
    {
      return time
    }
    if reader.drop(anyOf(words.noon)) { return "12:00" }
    if reader.drop(anyOf(words.midnight)) { return "00:00" }
    return reader.take(
      "(?<!\\p{L})(?:at|um|à|a las?|around|gegen|vers)\\s+(\\d{1,2})(?![\\d\\p{L}.,%]|\\s*[$€£¥])"
    ) { at(number($0[1])) }
  }
  guard let time = range?.0 ?? single() else { return (nil, nil) }
  var until =
    range == nil && reader.drop("\(gap)\(to)(?=[\(han)\\d])") ? single() : nil
  // From 11 to 1 goes on after noon.
  if let end = until { until = afterNoon(time, end) }
  reader.drop(anyOf(words.midday))
  // A bare "evening" belongs to the name of the plan when no time goes with it.
  for names in [words.morning, words.afternoon, words.evening] { reader.drop(anyOf(names)) }
  return (time, range?.1 ?? until)
}

/// An end before the start is meant after noon, if that comes later.
private func afterNoon(_ start: String, _ end: String) -> String {
  guard end < start, end < "12" else { return end }
  let later = "\(Int(end.prefix(2))! + 12)\(end.dropFirst(2))"
  return later > start ? later : end
}

private struct Ending {
  let time: String?
  let day: Day?
  let rest: String
}

/// "Check out Thursday at 11" and "arrives 9:15" say how it ends. In Chinese the word can come last:
/// 周四退房, 9点15到达. It counts only when the rest says how it begins, or else leaving is the plan.
private func readEnding(
  _ reader: Reader, _ context: SentenceContext, _ names: [String], stays: Bool
) -> Ending? {
  let name = anyOf(names)
  func read(_ rest: String) -> Ending? {
    let own = Reader(rest)
    let (time, _) = readTime(own, late: false, early: true)
    let day = stays ? readTripDay(own, context) ?? readDay(own, context) : nil
    return time == nil && day == nil ? nil : Ending(time: time, day: day, rest: own.rest)
  }
  let last =
    stays
    ? "(?:^|[\\s,;，、]|\(anyOf(words.checkIn)))([^\\s,;，、\(gap)]+?)"
    : "(\\d{1,2}[:：]\\d{2}|[\(han)\\d]{1,3}\\s*[点點時时시][\(han)\\d半반刻]{0,3}[分분]?)\\s*"
  let others = Reader(reader.rest)
  let first = "[\\s,;，、]*(?:\(anyOf(words.and))\\s*)?\(name)\\s*[:：]?\\s*([^,;，、]+)"
  let clause: Ending? =
    others.take(first) { read($0[1]!) } ?? others.take(last + name) { read($0[1]!) }
  guard let found = clause, read(others.rest) != nil else { return nil }
  reader.rest = clean(found.rest).isEmpty ? others.rest : "\(others.rest) \(found.rest)"
  return found
}

// MARK: - Money, people and the rest

private func currencyOf(_ mark: String, own: String) -> String {
  let text = mark.lowercased()
  switch text {
  case "$":
    let dollars = ["USD", "AUD", "CAD", "NZD", "SGD", "HKD", "TWD", "MXN"]
    return dollars.contains(own) ? own : "USD"
  case "¥", "￥": return own == "JPY" ? "JPY" : "CNY"
  // Chinese speakers say 块 for the money of wherever they are.
  case "块", "塊", "块钱", "塊錢": return own
  case "元":
    if own == "TWD" || own == "HKD" { return own }
  default: break
  }
  return words.currencies.first { $0.value.contains { $0.lowercased() == text } }?.key ?? own
}

private func readPrice(_ reader: Reader, _ context: SentenceContext, _ paid: Bool) -> Price? {
  let names = words.currencies.values.flatMap(\.self)
  let amount = "(\\d[\\d.,’']*)\\s*(万|萬|千|만|천|k(?!\\p{L}))?"
  let signs = names.filter { !isLatin($0.last!) && !$0.last!.isLetter } + ["$", "¥", "￥"]
  let front = "(" + longestFirst(signs).map(escape).joined(separator: "|") + ")"
  func read(_ number: String, _ scale: String?, _ currency: String, _ mark: String? = nil) -> Price? {
    let text = ".,’'".contains(number.last!) ? String(number.dropLast()) : number
    let times = scale == nil ? 1 : "万萬만".contains(scale!) ? 10_000 : 1000
    if let minor = parseAmount(text, currency) {
      return Price(minor: minor * times, currency: currency)
    }
    // ¥58.5 is no yen.
    if let mark, "¥￥".contains(mark), scale == nil, currency != "CNY" {
      return read(number, scale, "CNY")
    }
    // 1.5万円 has decimals that the currency itself does not have.
    guard scale != nil, let value = Double(text.replacing(",", with: ".")), value > 0,
      value < 1_000_000_000
    else { return nil }
    let digits = pow(10, Double(fractionDigits(currency)))
    return Price(minor: Int((value * Double(times) * digits).rounded()), currency: currency)
  }
  return reader.take("\(front)\\s*\(amount)") {
    read($0[2]!, $0[3], currencyOf($0[1]!, own: context.currency), $0[1]!)
  }
    ?? reader.take("(?<![\\d:])\(amount)\\s*(\(anyOf(names + ["$", "¥"])))") {
      read($0[1]!, $0[2], currencyOf($0[3]!, own: context.currency))
    }
    // Taxi was 32.50
    ?? reader.take(
      "\(anyOf(words.total))\\s*\(amount)(?=\\s*(?:$|[\(gap),.;，。]|\(anyOf(["for"] + words.each + words.with))))"
    ) { read($0[1]!, $0[2], context.currency) }
    ?? (paid
      ? reader.take("(?<![\\d:])\(amount)(?![\\d:]|\\s*[张張份个個杯瓶件位人晚天])") { read($0[1]!, $0[2], context.currency) }
      : nil)
    // 4.50 coffee, taxi 32. "Dinner for 3" and "3/5" are something else.
    ?? (context.spends
      ? reader.take(
        "(?<![\\d:/.,千仟万萬百-])(?:(\\d+[.,]\\d{2})(?![\\d:/.,-])|(?<!(?:for|für|pour|para) )\(amount)\\s*(?=$|\(anyOf(words.with + words.today + words.yesterday))))"
      ) { read($0[1] ?? $0[2]!, $0[3], context.currency) } : nil)
}

/// "Code 88123" and "ref KX-88" name a booking. The code for a door is something else.
private func readCode(_ reader: Reader) -> String? {
  reader.take(
    "(?<!(?:door|gate|entry|access|area|zip|postal|qr|pin|dress|promo|wifi|wi-fi)\\s)\(anyOf(words.code))"
      + "\\s*(?:(?:number|no|nr|is|ist|est|es)(?!\\p{L})|是|为|為|は)?[\\s.:：#]*"
      + "([A-Z\\d][A-Z\\d-]{3,15})(?![A-Z\\d:-]|[.,]\\d)"
  ) {
    let code = $0[1]!
    let isWord = !Pattern("\\d|^[A-Z]{5,}$", exact: true).matches(code)
    return isWord || Pattern("^\\d{4}-\\d+-\\d+$").matches(code) ? nil : code
  }
}

private func readKind(_ line: String) -> StopKind? {
  let text = Pattern(anyOf(words.nearStay)).replace(in: line) { _ in "" }
  return words.kinds.compactMap { name, list in
    Pattern(anyOf(list)).first(in: text).map {
      (at: $0.range.location, kind: StopKind(rawValue: name))
    }
  }
  .min { $0.at < $1.at }?.kind
}

/// Whom the sentence names, and who paid.
private func readPeople(
  _ reader: Reader, _ context: SentenceContext, priced: Bool
) -> (payer: String?, people: [String]?) {
  let by = "\(anyOf(words.paid))\\s+\(anyOf(words.paidBy))\\s+"
  // The person who writes paid, unless someone else is named.
  reader.drop(by + anyOf(words.me))
  let named = context.people.dropFirst().filter { !$0.name.isEmpty && reader.has([$0.name]) }
  guard let me = context.people.first else { return (nil, nil) }
  // Whoever treats the others gets nothing back. The words stay, because they say what it was.
  if priced, reader.has(words.mine) { return (me.id, [me.id]) }
  if named.isEmpty { return (nil, nil) }
  let all = anyOf(named.map(\.name))
  let treats = named.first {
    priced && reader.drop("\(anyOf([$0.name]))(?:['’]s)?\\s*(?:a\\s+)?\(anyOf(words.treat))")
  }
  if let treats { return (treats.id, [treats.id]) }
  let host = named.first { priced && reader.drop("\(by)\(anyOf([$0.name]))") }
  let before = named.first {
    Pattern("\(anyOf([$0.name]))\\s*(?:has\\s+|hat\\s+|a\\s+)?\(anyOf(words.paid))")
      .matches(reader.rest)
  }
  if let before { reader.drop(anyOf([before.name])) }
  let payer = host ?? before
  let together = reader.drop(
    "(?:\(anyOf(words.with))\\s*)\(all)(?:\\s*\(anyOf(words.and))\\s*\(all))*(?:\\s*(?:一起|と一緒に))?"
      + "|\(all)(?:と一緒に|と|랑|하고|와|과)")
  let going = named.filter { $0.id != payer?.id || named.count == 1 }
  return (payer?.id, together && !going.isEmpty ? [me.id] + going.map(\.id) : nil)
}

private func clean(_ text: String) -> String {
  let loose = anyOf(words.loose)
  let cjk = "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}]"
  var title = text.trimmingCharacters(in: .whitespacesAndNewlines)
  var before: String
  repeat {
    before = title
    for (pattern, with) in [
      ("^[\\s\(gap)]*(?:\(anyOf(words.filler)))(?!街)", ""),
      ("^[\\s\(gap)]*\(gap)\\s*\(anyOf(words.leading))\\s*", ""),
      // A word such as "at" or "on" that led to something that is gone.
      ("(?<!check)(?:^|[\\s\(gap)])\(loose)\\s*(?=\(gap)|$)", gap),
      ("(?<=\(cjk))\(loose)(?=\(gap))", ""),
      ("\(gap)\\s*(?:的|に|で|の|に|へ|에|을|를|，|,|、)\\s*", gap),
    ] {
      title = Pattern(pattern).replace(in: title) {
        // LA is a city.
        with == gap && $0[0]!.contains("LA") ? $0[0]! : with
      }
    }
    title = Pattern("^[\\s\(gap)\\p{P}]+|[\\s\(gap)\\p{P}]+$").replace(in: title) {
      // Brackets and quotes belong to the name.
      let edge = $0[0]!
      guard edge.contains(where: { ")）」』”\"!?！？".contains($0) }) else { return "" }
      return edge.replacing(gap, with: "").trimmingCharacters(in: .whitespacesAndNewlines)
    }
  } while before != title
  title = Pattern("(\(cjk))\\s*\(gap)\\s*(?=\(cjk))").replace(in: title) { $0[1]! }
    .replacing(gap, with: " ")
    .split(whereSeparator: \.isWhitespace).joined(separator: " ")
  return title.prefix(1).uppercased() + title.dropFirst()
}

private let doing = "喂|吃|喝|看|逛|玩|见|走|住|买|找|接|拍照|散步|集合"

/// "Dinner at Nishiki" names its place. The words after "at" begin with a capital letter.
private func place(in title: String, _ kind: StopKind) -> String? {
  func find(_ pattern: String) -> String? {
    Pattern(pattern, exact: true).first(in: title)?.groups[1]
  }
  return find("\(anyOf(words.at))\\s+(?:the\\s+)?(\\p{Lu}.*)$")
    ?? find("在(.{2,}?)(?:\(doing)|$)")
    ?? (kind == .stay ? find("住(?:在)?(\\p{Script=Han}{2,})$") : nil)
}
/// Where a sentence goes to: 去奈良喂鹿, "go to the Kyoto Zoo".
private func goal(in rest: String) -> String? {
  Pattern(
    "去(?!\(doing)|[爬滑游潜购拍健泡骑打跑])([^\(gap)\\s\\p{P}]{2,}?)(?:\(doing)|[\(gap)\\s\\p{P}]|$)",
    exact: true
  ).first(in: rest)?.groups[1]
    ?? Pattern("(?:[Gg]o to|around)\\s+(?:the\\s+)?(\\p{Lu}[^\(gap),.]*)", exact: true)
    .first(in: rest)?.groups[1]?.trimmingCharacters(in: .whitespaces)
}

/// A pasted plan for a day holds several things: 早9点西湖，下午3点灵隐寺. The first one comes back by
/// itself, and the rest waits for its own form. Words that only add to what stands before them stay.
public func firstOf(_ text: String, _ context: SentenceContext) -> (first: String, rest: String) {
  let own = Pattern("^(?:\(anyOf(words.checkOut + words.arrive + words.depart))|[-–—~～])")
  /// A line of its own needs less to be a plan than what stands behind a comma.
  func stands(_ part: String, _ isLine: Bool) -> Bool {
    if part.isEmpty || own.matches(part) { return false }
    switch readSentence(part, context) {
    case .stop(let stop):
      return !stop.title.isEmpty
        && (stop.time != nil || stop.nights != nil || stop.number != nil
          || (isLine && stop.code == nil && stop.day != nil))
    case .expense(let expense): return !expense.title.isEmpty
    default: return false
    }
  }
  // A comma inside a number is no gap.
  let between = Pattern("(?<!\\d)[,，、]\\s*|[,，、](?!\\d)\\s*|[;；。\\n]\\s*")
  // "Tickets are booked:" only leads to the lines below it.
  let text = Pattern("^(?:[^\\d,，;；\\n]*[:：!！]\\s*[;；\\n]\\s*)+(?=\\S)").replace(in: text) { _ in "" }
  let whole = text as NSString
  for (range, _) in between.all(in: text) {
    if range.location > longest { break }
    let first = whole.substring(to: range.location).trimmingCharacters(in: .whitespacesAndNewlines)
    let rest = whole.substring(from: range.location + range.length)
      .trimmingCharacters(in: .whitespacesAndNewlines)
    let end = between.first(in: rest)?.range.location ?? (rest as NSString).length
    let next = (rest as NSString).substring(to: end)
      .trimmingCharacters(in: .whitespacesAndNewlines)
    let isLine = whole.substring(with: range).contains { ";；\n".contains($0) }
    if stands(next, isLine), stands(first, isLine) { return (first, rest) }
  }
  if whole.length <= longest { return (text, "") }
  let start = whole.substring(to: longest)
  let found = Pattern(
    "^[\\s\\S]*(?:[;；。\\n]|[.!?！？]\\s)|^[\\s\\S]*[,，、]|^[\\s\\S]*\\s"
  ).first(in: start)
  let end = found?.range.length ?? longest
  let first = Pattern("[\\s,，、;；]+$").replace(in: whole.substring(to: end)) { _ in "" }
  return (first, whole.substring(from: end).trimmingCharacters(in: .whitespacesAndNewlines))
}

/// What one form takes. A longer text goes on in the next one, so that nothing is cut off.
private let longest = 300

/// Money that came back. It is no expense, it makes the one it belongs to smaller.
public func isRefund(_ line: String) -> Bool { Pattern(anyOf(words.refund)).matches(line) }

/// A sentence that begins a trip of its own.
public struct SaidTrip: Hashable, Sendable {
  public let place: String
  public let startDay: Day
  public let endDay: Day
  /// The line calls it a trip. Without that it only may be one.
  public let isNamed: Bool
}

/// "Trip to Rome Jan 11 to Feb 4" is a trip of its own, when its days are not those of the trip that
/// is open.
public func readTrip(_ text: String, _ context: SentenceContext) -> SaidTrip? {
  let spaced = text.precomposedStringWithCanonicalMapping
    .split(whereSeparator: \.isWhitespace).joined(separator: " ")
  let line = writeDates(rewrite(spaced))
  if readKind(line) != nil { return nil }
  let open = SentenceContext(
    today: context.today, currency: context.currency, people: context.people,
    monthFirst: context.monthFirst)
  let reader = Reader(line)
  let isNamed = reader.drop("(?:\(anyOf(words.journeyOf))\\s+)*\(anyOf(words.journey))")
  guard let first = readDay(reader, open) else { return nil }
  let many = "(\(anyOf(Array(words.numbers.keys)))|[\(han)\\d]{1,3})\\s*"
  let nights =
    readNights(reader, open, first)
    ?? reader.take("\(many)(?:个|個)?\(anyOf(words.nights))(?!上)") { count($0[1]!) }
    ?? reader.take("\(many)\(anyOf(words.days))") { count($0[1]!).map { $0 - 1 } }
  guard let nights, (1...365).contains(nights) else { return nil }
  let last = first.adding(nights)
  if let from = context.startDay, let to = context.endDay, first <= to, last >= from { return nil }
  let place = clean(reader.rest)
  return place.isEmpty
    ? nil : SaidTrip(place: place, startDay: first, endDay: last, isNamed: isNamed)
}
