import Testing

@testable import NoteCore

private let trip = Ref(
  type: "tupa.trip", zoneId: "01890000-0000-7000-8000-000000000001",
  id: "01890000-0000-7000-8000-000000000002")

/// `|` stands where the cursor is, two of them around what is selected.
private func at(_ content: String) -> Writing {
  var lines = Page(content.replacing("|", with: "\u{1}")).lines
  var spots: [Spot] = []
  for index in lines.indices {
    var past = 0
    for (run, one) in lines[index].runs.enumerated() {
      let parts = one.text.split(separator: "\u{1}", omittingEmptySubsequences: false)
      for part in parts.dropLast() {
        past += part.utf16.count
        spots.append(Spot(index, past))
      }
      past += parts.last!.utf16.count
      lines[index].runs[run].text = parts.joined()
    }
    lines[index].runs.removeAll { $0.text.isEmpty }
  }
  return Writing(lines, spots[0], spots.last)
}
private func after(_ content: String, _ change: (inout Writing) -> Void) -> [String] {
  var writing = at(content)
  change(&writing)
  // Every change leaves something that is read the same again.
  let written = Writer.write(writing.lines)
  #expect(Writer.write(Page(written).lines) == written)
  return [written, "\(writing.start.line):\(writing.start.at)"]
}

struct WritingTests {
  @Test func enters() {
    #expect(after("One| two") { $0.enter() } == ["One\n\ntwo", "1:0"])
    #expect(after("- [x] One|") { $0.enter() }[1] == "1:0")
    #expect(after("- a|\n- b") { $0.enter(); $0.replace(with: [Line(.text, [Run("n")])]) } == ["- a\n- n\n- b", "1:1"])
    #expect(after("1. a|b\n2. c") { $0.enter() } == ["1. a\n2. b\n3. c", "1:0"])
    #expect(after("# a|b") { $0.enter() } == ["# a\n\nb", "1:0"])
    #expect(after("- a\n- b|") { $0.enter(); $0.enter(); $0.replace(with: [Line(.text, [Run("n")])]) } == ["- a\n- b\n\nn", "2:1"])
    #expect(after("> a|") { $0.enter(); $0.enter(); $0.replace(with: [Line(.text, [Run("n")])]) } == ["> a\n\nn", "1:1"])
    #expect(after("|# a") { $0.enter() }[1] == "1:0")
    #expect(after("```\na|\n```") { $0.enter(); $0.enter(); $0.replace(with: [Line(.text, [Run("n")])]) } == ["```\na\n```\n\nn", "1:1"])
    #expect(after("On|e t|wo") { $0.enter() } == ["On\n\nwo", "1:0"])
  }
  @Test func entersFolds() {
    let fold = "> [!FOLD]- T|\n>\n> in\n\nout"
    #expect(after(fold) { $0.enter(); $0.replace(with: [Line(.text, [Run("n")])]) }[0] == "> [!FOLD]- T\n>\n> n\n>\n> in\n\nout")
    #expect(after(fold) { $0.enter(isClosed: true); $0.replace(with: [Line(.text, [Run("n")])]) }[0] == "> [!FOLD]- T\n>\n> in\n\nn\n\nout")
    // The blank line of a new fold is the first to write in.
    let words = { [Line(.text, [Run($0)])] }
    let new = after("a\n\n|\n\nout") {
      $0.wrap(.fold("FOLD"))
      $0.replace(with: words("T"))
      $0.enter()
      $0.replace(with: words("n"))
      $0.enter()
      $0.enter()
      $0.replace(with: words("m"))
    }
    #expect(new[0] == "a\n\n> [!FOLD]- T\n>\n> n\n\nm\n\nout")
  }
  @Test func stepsBack() {
    #expect(after("- |a") { $0.stepBack() } == ["a", "0:0"])
    #expect(after("One\n\n|two") { $0.stepBack() } == ["Onetwo", "0:3"])
    #expect(after("- a\n  - |b\n    - c") { $0.stepBack() } == ["- a\n- b\n  - c", "1:0"])
    #expect(after("> [!FOLD]- |T\n>\n> in") { $0.stepBack() } == ["T\n\nin", "0:0"])
    #expect(after("> a\n>\n> |b\n>\n> c") { $0.stepBack() } == ["> ab\n>\n> c", "0:1"])
    #expect(after("> a\n>\n> |b") { $0.stepBack() } == ["> a\n\nb", "1:0"])
    #expect(after("---\n\n|b") { $0.stepBack() } == ["---\n\nb", "0:1"])
    #expect(after("|b") { $0.stepBack() } == ["b", "0:0"])
  }
  @Test func replaces() {
    #expect(after("On|e\n\n- tw|o") { $0.replace() } == ["Ono", "0:2"])
    #expect(after("On|e") { $0.replace(with: Page("- a\n- b").lines) } == ["On\n\n- a\n- be", "2:1"])
    #expect(after("On|e") { $0.replace(with: Page("x\n\ny").lines) } == ["Onx\n\nye", "1:1"])
    #expect(after("On|e") { $0.replace(with: Page("---").lines) } == ["On\n\n---\n\ne", "1:1"])
    var rule = Writing(Page("a\n\n---\n\nb").lines, Spot(1, 0), Spot(1, 1))
    rule.replace()
    #expect(rule.lines.count == 3 && rule.lines[1] == Line() && rule.start == Spot(1, 0))
  }
  @Test func turns() {
    #expect(after("a|") { $0.turn(into: .task(false)) }[0] == "- [ ] a")
    #expect(after("- [x] a|") { $0.turn(into: .task(false)) }[0] == "a")
    #expect(after("|a\n\nb|") { $0.turn(into: .number(1)) }[0] == "1. a\n2. b")
    #expect(after("- |a\n- b|") { $0.turn(into: .code(nil)) }[0] == "```\na\nb\n```")
    #expect(after("```\na|\nb\n```") { $0.turn(into: .text) }[0] == "a\n\nb")
    #expect(after("a|") { $0.wrap(.callout("NOTE")) }[0] == "> [!NOTE]\n> a")
    #expect(after("> [!NOTE]\n> a|") { $0.wrap(.callout("NOTE")) }[0] == "a")
    #expect(after("a|") { $0.wrap(.fold("FOLD")) }[0] == "> [!FOLD]- a")
    #expect(after("|a\n\nb|") { $0.wrap(.fold("FOLD")) }[0] == "> [!FOLD]- a\n>\n> b")
    #expect(after("- a\n- |b") { $0.indent(by: 1) }[0] == "- a\n  - b")
    #expect(at("- |a").canIndent(by: 1) == false)
  }
  @Test func givesLooks() {
    #expect(after("one |two| three") { $0.toggle(.bold) }[0] == "one **two** three")
    #expect(after("one **|two|** three") { $0.toggle(.bold) }[0] == "one two three")
    #expect(after("|one\n\n- two|") { $0.toggle(.strike) }[0] == "~~one~~\n\n- ~~two~~")
    #expect(after("|here|") { $0.link("https://e.com") }[0] == "[here](https://e.com)")
  }
  @Test func putsThingsIn() {
    let card = Writer.link("Kyoto", trip)
    #expect(after("a|") { $0.enter(); $0.put(trip, "Kyoto") } == ["a\n\n\(card)", "2:0"])
    #expect(after("Go to| now") { $0.put(trip, "Kyoto") } == ["Go to\(card) now", "0:7"])
    #expect(after("Go| now") { $0.put(Line(.rule)) } == ["Go now\n\n---", "2:0"])
    #expect(after("a /ta|") { $0.take(back: 3) } == ["a", "0:2"])
  }
  @Test func readsSignsWhileTyping() {
    func typed(_ words: String, _ change: (inout Writing) -> Bool) -> Line? {
      var writing = Writing([Line(.text, [Run(words)])], Spot(0, words.utf16.count))
      return change(&writing) ? writing.lines[0] : nil
    }
    #expect(typed("-") { $0.typedSpace() }?.kind == .point)
    #expect(typed(">") { $0.typedSpace() }?.boxes.count == 1)
    #expect(typed("a-") { $0.typedSpace() } == nil)
    #expect(typed("```js") { $0.typedLine() }?.kind == .code("js"))
    #expect(typed("---") { $0.typedLine() }?.kind == .rule)
    #expect(typed("a **b**") { $0.typedSign() }?.runs == [Run("a "), Run("b", .bold)])
    #expect(typed("a *b*") { $0.typedSign() }?.runs == [Run("a "), Run("b", .italic)])
    #expect(typed("a **b*") { $0.typedSign() } == nil)
    #expect(typed("中文`b`") { $0.typedSign() }?.runs == [Run("中文"), Run("b", .code)])
    #expect(typed("2*3*") { $0.typedSign() } == nil)
  }
}
