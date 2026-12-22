import Testing
import TupaMessages

@testable import TupaTime

@Test func writesDaysInBothLanguages() throws {
  let en = Days(try Messages(language: "en"))
  let zh = Days(try Messages(language: "zh-Hans"))
  #expect(en.short("2026-12-21") == "Dec 21")
  #expect(zh.short("2026-12-21") == "12月21日")
  #expect(en.long("2026-12-21") == "Monday, December 21")
  #expect(en.relative("2027-01-01", today: "2026-12-31") == "Tomorrow")
  #expect(zh.relative("2026-12-30", today: "2026-12-31") == "昨天")
  #expect(en.relative("2026-12-29", today: "2026-12-31") == nil)
}
