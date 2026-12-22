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
    #expect(try Messages(language: "fr")("common.save") == "Save")
  }

  @Test func fillsInValuesAndPlurals() throws {
    let days = "{days, plural, =0 {Today} =1 {Tomorrow} other {In # days}}"
    let en = try messages("en", ["days": days, "of": "Day {day} of {of}", "one": "{n, plural, one {# item} other {# items}}"])
    #expect(en("test.days", ["days": 0]) == "Today")
    #expect(en("test.days", ["days": 1]) == "Tomorrow")
    #expect(en("test.days", ["days": 38]) == "In 38 days")
    #expect(en("test.of", ["day": 2, "of": 7]) == "Day 2 of 7")
    #expect(en("test.one", ["n": 1]) == "1 item")
    #expect(en("test.missing") == "test.missing")
    let zh = try messages("zh-Hans", ["n": "{n, plural, one {wrong} other {# 项}}"])
    #expect(zh("test.n", ["n": 1]) == "1 项")
  }

  @Test func readsTagsAndChoices() throws {
    let en = try messages(
      "en",
      [
        "sky": "It’s <b>{time}</b> with {sky, select, rain {rain} other {calm}} <sky></sky>",
        "ahead": "{hours, plural, one {# hour} other {# hours}} ahead",
      ])
    #expect(
      en.pieces("test.sky", ["time": "<b>9</b>", "sky": "rain"]) == [
        .text("It’s "), .tag("b", "<b>9</b>"), .text(" with rain "), .tag("sky", ""),
      ])
    #expect(en.pieces("test.sky", ["sky": "?"])[2] == .text(" with calm "))
    #expect(en("test.ahead", ["hours": 5.5]) == "5.5 hours ahead")
    #expect(en("test.ahead", ["hours": 1.0]) == "1 hour ahead")
  }
}
