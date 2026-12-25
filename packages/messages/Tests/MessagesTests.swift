import Foundation
import Testing

@testable import TupaMessages

struct MessagesTests {
  private func messages(_ language: String, _ texts: [String: String]) throws -> Messages {
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try JSONEncoder().encode(["test": texts])
      .write(to: folder.appending(path: language + ".json"))
    return try Messages(language: language, app: folder)
  }

  @Test func readsTheSharedTexts() throws {
    #expect(try Messages(language: "en")("common.save") == "Save")
    #expect(try Messages(language: "zh-Hans")("common.save") == "保存")
    #expect(try Messages(language: "pt")("common.save") == "Save")
  }
  @Test(arguments: Messages.languages) func hasEveryLanguage(language: String) throws {
    let messages = try Messages(language: language)
    #expect(messages.language == language)
    #expect(messages("common.save") != "common.save")
  }

  @Test func fillsInValuesAndPlurals() throws {
    let days = "{days, plural, =0 {Today} =1 {Tomorrow} other {In # days}}"
    let en = try messages(
      "en",
      ["days": days, "of": "Day {day} of {of}", "one": "{n, plural, one {# item} other {# items}}"])
    #expect(en("test.days", ["days": 0]) == "Today")
    #expect(en("test.days", ["days": 1]) == "Tomorrow")
    #expect(en("test.days", ["days": 38]) == "In 38 days")
    #expect(en("test.of", ["day": 2, "of": 7]) == "Day 2 of 7")
    #expect(en("test.one", ["n": 1]) == "1 item")
    #expect(en("test.one", ["n": 1221]) == "1,221 items")
    #expect(en("test.missing") == "test.missing")
    let zh = try messages("zh-Hans", ["n": "{n, plural, one {wrong} other {# 项}}"])
    #expect(zh("test.n", ["n": 1]) == "1 项")
    let fr = try messages("fr", ["n": "{n, plural, one {# heure} other {# heures}}"])
    #expect(fr("test.n", ["n": 0]) == "0 heure")
    #expect(fr("test.n", ["n": 1.5]) == "1.5 heure")
    #expect(fr("test.n", ["n": 2]) == "2 heures")
  }

  @Test func readsTagsAndChoices() throws {
    let en = try messages(
      "en",
      [
        "sky": "It’s <b>{time}</b> with {sky, select, rain {rain} other {calm}} <sky></sky>",
        "ahead": "{hours, plural, one {# hour} other {# hours}} ahead",
        "count": "{n, plural, one {<b># item</b> today} other {<b># items</b> today}}",
      ])
    #expect(en.pieces("test.count", ["n": 2]) == [.tag("b", "2 items"), .text(" today")])
    #expect(
      en.pieces("test.sky", ["time": "<b>9</b>", "sky": "rain"]) == [
        .text("It’s "), .tag("b", "<b>9</b>"), .text(" with rain "), .tag("sky", ""),
      ])
    #expect(en.pieces("test.sky", ["sky": "?"])[2] == .text(" with calm "))
    #expect(en("test.ahead", ["hours": 5.5]) == "5.5 hours ahead")
    #expect(en("test.ahead", ["hours": 1.0]) == "1 hour ahead")
  }

  @Test func keepsMarksWithTheirWords() {
    let en = Messages.words([.text("At "), .tag("b", "2:00 PM"), .text(". "), .tag("sky", "")])
    #expect(en.map(\.text) == ["At", "2:00", "PM", ".", ""])
    #expect(en.map(\.space) == [true, true, false, true, false])
    let zh = Messages.words([.text("你好，"), .tag("b", "9:00"), .text("到")])
    #expect(zh.map(\.text) == ["你", "好", "，", "9:00", "到"])
    #expect(zh.map(\.breaks) == [true, false, true, true, false])
    let ja = Messages.words([.text("ホットだ。")])
    #expect(ja.map(\.text) == ["ホ", "ッ", "ト", "だ", "。"])
    #expect(ja.map(\.breaks) == [false, true, true, false, true])
    let held = Messages.words([.text("另外 2\u{a0}个")])
    #expect(held.map(\.text) == ["另", "外", "2\u{a0}个"])
    #expect(Messages.words([.text("교토 여행")]).map(\.text) == ["교토", "여행"])
  }
}

@Test(arguments: [
  ("en_GB", "en-GB"), ("en_CN", "en-US"), ("zh-Hans_US", "zh-CN"), ("zh-Hant_US", "zh-TW"),
  ("zh-Hant_HK", "zh-HK"), ("de_CH", "de-CH"), ("fr_US", "fr-FR"), ("ja", "ja-JP"),
])
func listensInTheClosestLocale(reads: String, speaks: String) {
  let known = [
    "de-AT", "de-CH", "de-DE", "en-AU", "en-GB", "en-US", "fr-CA", "fr-FR", "ja-JP", "zh-CN",
    "zh-HK", "zh-TW",
  ].map(Locale.init(identifier:))
  #expect(spokenLocale(Locale(identifier: reads), among: known)?.identifier(.bcp47) == speaks)
  #expect(spokenLocale(Locale(identifier: "ko"), among: known) == nil)
}
