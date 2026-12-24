import Foundation
import TupaRecords
import TupaTime
import TupaUnderstanding

// `readSentence` fills the form at once, offline. A model then reads the same line and knows more
// ways to say things. This file asks it, and trusts only what the line really says.
// `src/core/understand.ts` does the same, and both use `understand.json`.

private struct Asking: Decodable {
  struct Days: Decodable {
    let yesterday, today, tomorrow, dayAfter, trip, first, last, beforeLast: String
  }
  struct Example: Decodable {
    let alone: String
    let together, other: String?
    let onFirstDay: Bool?
    let value: Payload
  }
  let days: Days
  let feasts: [String: String]
  let instructions: [String]
  let examples: [Example]
  let tens: [String]
}
private let asking: Asking = decodeResource("understand")

private let kinds = StopKind.allCases.map(\.rawValue) + ["expense"]
/// A model reads a longer list worse, and few trips are longer.
private let mostDays = 40

private struct NamedDay {
  let day: Day
  /// The model repeats this, so it says again what it means before it commits to a date.
  let label: String
  let names: String
}

/// Names every day that a line can mean, so the model picks one and never counts by itself.
private func calendar(_ context: SentenceContext) -> [NamedDay] {
  var names: [Day: [String]] = [:]
  func add(_ day: Day, _ more: String...) { names[day, default: []] += more }
  let called = asking.days
  let today = context.today
  add(today.adding(-1), called.yesterday)
  add(today, called.today)
  add(today.adding(1), called.tomorrow)
  add(today.adding(2), called.dayAfter)
  var trip: [Day] = []
  let end = context.endDay ?? context.startDay
  if let start = context.startDay, let end {
    if start <= end { trip = Array(start.through(min(end, start.adding(mostDays - 1)))) }
  } else {
    for after in 3..<14 { add(today.adding(after)) }
  }
  for (index, day) in trip.enumerated() {
    add(day, called.trip.replacing("{n}", with: String(index + 1)))
    if index == 0 { add(day, called.first) }
    if day == end { add(day, called.last) }
    if index > 0, day.adding(1) == end { add(day, called.beforeLast) }
  }
  func weekday(_ day: Day, _ language: String) -> String {
    day.date.formatted(
      Date.FormatStyle(locale: Locale(identifier: language), timeZone: .gmt)
        .weekday(.abbreviated))
  }
  return names.sorted { $0.key < $1.key }.map { day, names in
    let place = trip.firstIndex(of: day).map { "day \($0 + 1)" } ?? names.joined(separator: " ")
    let feast = asking.feasts[String(day.dropFirst(5))]
    return NamedDay(
      day: day, label: "\(weekday(day, "en")) \(weekday(day, "zh_CN")), \(place), \(day)",
      names: (names + [feast].compactMap(\.self)).joined(separator: ", "))
  }
}

private func quoted(_ value: some Encodable) -> String {
  let encoder = JSONEncoder()
  encoder.outputFormatting = .withoutEscapingSlashes
  return (try? encoder.encode(value)).map { String(decoding: $0, as: UTF8.self) } ?? ""
}

/// The question for the model.
public func question(_ line: String, _ context: SentenceContext) -> Question {
  let days = calendar(context)
  var names: [String] = []
  for person in context.people where !names.contains(person.name) { names.append(person.name) }
  let me = names.first ?? "Me"
  let other = names.dropFirst().first
  func or(_ type: String) -> JSON { ["type": [.string(type), "null"]] }
  func one(of list: [String]) -> JSON {
    ["type": "string", "enum": .array(list.map(JSON.string))]
  }
  let fields: [(name: String, schema: JSON, nothing: JSON)] = [
    ("kind", one(of: kinds), "activity"),
    ("day", one(of: ["none"] + days.map(\.label)), "none"),
    ("time", or("string"), .null),
    ("endTime", or("string"), .null),
    ("nights", or("integer"), .null),
    ("place", or("string"), .null),
    ("people", ["type": "array", "items": one(of: names.isEmpty ? [me] : names)], []),
    ("number", or("string"), .null),
    ("amount", or("number"), .null),
    ("payer", one(of: ["none"] + names), "none"),
    ("maybe", ["type": "boolean"], false),
    ("title", ["type": "string"], ""),
  ]
  let nothing = Dictionary(uniqueKeysWithValues: fields.map { ($0.name, $0.nothing) })
  let first = days.first { $0.day == context.startDay ?? context.today }!.label
  let instructions = asking.instructions.map {
    switch $0 {
    case "{days}": days.map { "\"\($0.label)\": \($0.names)" }.joined(separator: "\n")
    default: $0.replacing("{names}", with: quoted(names)).replacing("{me}", with: quoted(me))
    }
  }
  return Question(
    text: line, instructions: instructions.joined(separator: "\n"),
    schema: [
      "type": "object",
      "properties": .object(
        Dictionary(uniqueKeysWithValues: fields.map { ($0.name, $0.schema) })),
      "required": .array(fields.map { .string($0.name) }),
      "additionalProperties": false,
    ],
    examples: asking.examples.map { example in
      var value = nothing.merging(example.value) { $1 }
      if example.onFirstDay == true { value["day"] = .string(first) }
      guard let other, let field = example.other, let together = example.together else {
        return .init(text: example.alone, value: value)
      }
      value[field] = field == "people" ? [.string(other)] : .string(other)
      return .init(text: together.replacing("{other}", with: other), value: value)
    })
}

private func plain(_ text: String) -> String {
  Pattern("[\\s\\p{P}]").replace(in: text.precomposedStringWithCompatibilityMapping.lowercased()) {
    _ in ""
  }
}
/// Most of it stands in the line, so the model did not make it up or translate it.
private func isFrom(_ line: String, _ text: String) -> Bool {
  let all = Pattern(
    "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}]|[\\p{L}\\p{N}]+"
  ).all(in: text.precomposedStringWithCompatibilityMapping.lowercased()).map { $0.groups[0]! }
  let here = plain(line)
  return !all.isEmpty && all.filter(here.contains).count * 2 > all.count
}

/// With the rounder numbers, which the rules do not read.
private let numbers =
  "[\\d零〇一二两兩三四五六七八九十]|"
  + anyOf(Array(words.numbers.keys) + asking.tens + words.noon + words.midnight)
/// Numbers that count days, not hours: the third day, two nights, the 26th.
private let countedDays =
  "第?[\\d零〇一二两兩三四五六七八九十]+\\s*[个個]?\\s*(?:天|日目|日|晚|月|号|號)|第[\\d一二三四五六七八九十]+[个個]?"
private let partOfDay = anyOf(words.morning + words.afternoon + words.evening)
/// A date by its name. The rules look it up, and a model has to count.
private let exactDay =
  anyOf((words.weekdays + words.months).flatMap(\.self)) + "|[\\d一二三四五六七八九十][号號]"

private func clock(_ value: JSON?) -> String? {
  guard let text = value?.string,
    let found = Pattern("^(\\d{1,2}):([0-5]\\d)$").first(in: text)?.groups,
    let hour = Int(found[1]!), hour < 24
  else { return nil }
  return (hour < 10 ? "0" : "") + "\(hour):\(found[2]!)"
}
/// The time on a clock with twelve hours.
private func half(_ time: String) -> String { "\((Int(time.prefix(2)) ?? 0) % 12)\(time.dropFirst(2))" }

/// What the line says, from the model's answer and from what the rules read for certain.
public func combine(
  _ line: String, _ context: SentenceContext, answer: Payload, read: Draft?
) -> Draft? {
  // The list takes the words as they are.
  if case .task = read { return read }
  func text(_ key: String) -> String? {
    let value = answer[key]?.string?.trimmingCharacters(in: .whitespacesAndNewlines)
    // Some models write the word where the field should be empty.
    return ["", "none", "null"].contains(value) ? nil : value
  }
  let (rules, spending): (StopDraft?, ExpenseDraft?) =
    switch read {
    case .stop(let draft), .idea(let draft): (draft, nil)
    case .expense(let draft): (nil, draft)
    case .task, nil: (nil, nil)
    }
  func id(_ name: String?) -> String? { context.people.first { $0.name == name }?.id }

  // The rules know a booking by its code, and a model puts it anywhere.
  func isCode(_ words: String) -> Bool { rules?.code.map { words.contains($0) } ?? false }

  let known = rules?.title ?? spending?.title
  let name = text("title").flatMap { isFrom(line, $0) && !isCode($0) ? $0 : nil } ?? known ?? ""
  if name.isEmpty, rules?.number == nil { return read }

  let ruled = rules?.day ?? spending?.day
  let label = text("day")
  let picked = calendar(context).first { $0.label == label }?.day
  let day = (Pattern(exactDay).matches(line) ? ruled : nil) ?? picked ?? ruled

  // Some models turn "in the evening" or "after the zoo" into an hour that nobody said.
  let vague =
    !Pattern(numbers).matches(Pattern(countedDays).replace(in: line) { _ in " " })
    && Pattern(partOfDay + "|\\p{Script=Han}").matches(line)
  let said = vague ? nil : clock(answer["time"])
  // Both read half past two. The model knows better whether it is in the afternoon.
  let time = said.flatMap { said in
    rules?.time.map { half($0) == half(said) } ?? true ? said : nil
  } ?? rules?.time
  let endTime = clock(answer["endTime"]).flatMap { end in
    time.map { end > $0 && !vague } ?? false ? end : nil
  } ?? (time == rules?.time ? rules?.endTime : nil)

  let priced = rules?.price ?? spending?.price
  let currency = priced?.currency ?? context.currency
  let price =
    priced
    ?? answer["amount"]?.double.flatMap { amount in
      guard amount > 0, amount < 1e9, Pattern(numbers).matches(line),
        !isCode(String(Int(amount)))
      else { return nil }
      let scale = pow(10, Double(fractionDigits(currency)))
      return Price(minor: Int((amount * scale).rounded()), currency: currency)
    }
  let payer = spending?.payer ?? (price == nil ? nil : id(answer["payer"]?.string))

  let me = context.people.first
  var named: [String] = []
  for one in answer["people"]?.array?.compactMap(\.string) ?? []
  where plain(line).contains(plain(one)) {
    if let id = id(one), id != me?.id, !named.contains(id) { named.append(id) }
  }
  let people =
    spending?.sharedBy ?? rules?.people
    ?? (me != nil && !named.isEmpty && payer == nil ? [me!.id] + named : nil)

  let spoken = answer["kind"]?.string
  let isExpense = spoken == "expense"
  let kind = spoken.flatMap(StopKind.init(rawValue:)) ?? rules?.kind ?? .activity
  let booked = rules?.status == .booked
  // Money without a plan was spent already, whatever it was for.
  let spent =
    isExpense || spending != nil || payer != nil || (day == nil && time == nil && kind != .stay)
  if let price, spent, !booked {
    return .expense(
      ExpenseDraft(title: name, price: price, day: day, payer: payer, sharedBy: people))
  }

  var draft = StopDraft(title: name, kind: isExpense ? rules?.kind ?? .activity : kind)
  (draft.day, draft.time, draft.endTime, draft.price) = (day, time, endTime, price)
  draft.nights =
    rules?.nights
    ?? (!isExpense && kind == .stay
      ? answer["nights"]?.int.flatMap { $0 > 0 ? min($0, 99) : nil } : nil)
  draft.place = text("place").flatMap { isFrom(line, $0) && !isCode($0) ? $0 : nil } ?? rules?.place
  draft.number =
    rules?.number
    ?? text("number").flatMap {
      $0.contains(where: \.isNumber) && !isCode($0) && plain(line).contains(plain($0)) ? $0 : nil
    }
  if let people, people.count < context.people.count { draft.people = people }
  draft.code = rules?.code
  draft.status = booked ? .booked : answer["maybe"]?.bool == true || rules?.status == .maybe ? .maybe : nil
  let isPlan = day != nil || time != nil || draft.nights != nil || draft.number != nil
  return isPlan ? .stop(draft) : .idea(draft)
}

extension Understanding {
  /// Reads a line with whichever model there is. It takes a few seconds, so show what `readSentence`
  /// found first. Nil when no model could read it.
  public func draft(_ line: String, _ context: SentenceContext, read: Draft?) async -> Draft? {
    guard !line.allSatisfy(\.isWhitespace), let answer = await self.read(question(line, context))
    else { return nil }
    return combine(line, context, answer: answer, read: read)
  }
}
