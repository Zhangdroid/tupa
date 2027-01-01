import Foundation
import Testing

@testable import TupaAssistant

@MainActor struct AssistantTests {
  /// Answers requests by their method and path. A path without an answer cannot be reached.
  private final class Server: @unchecked Sendable {
    let agreed =
      #"{"settings":null,"ownAddress":false,"server":{"model":"m","host":"h","renewsAt":"","agreedAt":"2026-12-23"}}"#
    lazy var answers = ["GET assistant": agreed]
    var refusals: [String: AssistantRefusal] = [:]
    var lines: [String] = []
    /// The connection breaks after the lines instead of ending.
    var breaks = false
    /// The answer goes on until it is stopped.
    var waits = false
    var sent: [(String, String)] = []

    func request(_ path: String, _ method: String, _ body: Data?) throws -> Data {
      sent.append(("\(method) \(path)", body.map { String(decoding: $0, as: UTF8.self) } ?? ""))
      if let refusal = refusals[path] { throw refusal }
      guard let answer = answers["\(method) \(path)"] else { throw URLError(.notConnectedToInternet) }
      return Data(answer.utf8)
    }
    func stream(_ path: String, _ body: Data) throws -> AsyncThrowingStream<String, any Error> {
      sent.append(("STREAM \(path)", String(decoding: body, as: UTF8.self)))
      if let refusal = refusals[path] { throw refusal }
      let (lines, breaks, waits) = (lines, breaks, waits)
      return AsyncThrowingStream { more in
        for line in lines { more.yield(line) }
        if waits { return }
        more.finish(throwing: breaks ? URLError(.networkConnectionLost) : nil)
      }
    }
  }
  private let server = Server()
  private func open(app: String? = "trip", user: String? = nil, defaults: UserDefaults? = nil)
    -> Assistant
  {
    let server = server
    return Assistant(
      app: app, user: user, defaults: defaults,
      request: { try server.request($0, $1, $2) }, stream: { try server.stream($0, $1) })
  }
  private let start =
    #"data: {"type":"start","conversationId":"c","questionId":"q","answerId":"a"}"#

  @Test func theServersOwnModelAnswersUntilThePersonChoosesAnother() async throws {
    let assistant = open()
    #expect(!assistant.isReady)
    server.answers["GET assistant"] =
      #"{"settings":null,"ownAddress":true,"server":{"model":"m","host":"cloudflare.com","renewsAt":"2026-12-24T00:00:00.000Z","agreedAt":"2026-12-23"}}"#
    await assistant.update()
    #expect(assistant.isReady)
    #expect(assistant.state?.server?.renews == Date(timeIntervalSince1970: 1_798_070_400))
    server.answers["PUT assistant/settings"] =
      #"{"provider":"anthropic","model":"m","models":{},"hasKey":true,"host":"api.anthropic.com"}"#
    try await assistant.save(.anthropic, key: "k")
    #expect(assistant.state?.settings?.host == "api.anthropic.com")
    #expect(assistant.state?.server != nil)
    // A key that was lost does not bring the other one back without a word.
    server.answers["GET assistant"] =
      #"{"settings":{"provider":"anthropic","model":"m","hasKey":false,"host":"h"},"ownAddress":true,"server":{"model":"m","host":"h","renewsAt":"","agreedAt":"2026-12-23"}}"#
    await assistant.update()
    #expect(!assistant.isReady)
  }

  @Test func nothingIsSentBeforeThePersonAgrees() async throws {
    let assistant = open()
    server.answers["GET assistant"] =
      #"{"settings":null,"ownAddress":false,"server":null,"offer":{"model":"m","host":"cloudflare.com","company":"Cloudflare","terms":"https://example.com","refused":false}}"#
    #expect(await assistant.ask("Hello") == false)
    #expect(assistant.refusal == .off)
    #expect(assistant.isReady)
    #expect(assistant.state?.asks?.company == "Cloudflare")
    #expect(!server.sent.contains { $0.0.hasPrefix("STREAM") })
    server.answers["PUT assistant/agreement"] = server.agreed
    try await assistant.agree(true, host: "cloudflare.com")
    #expect(try #require(server.sent.last?.1).contains("cloudflare.com"))
    #expect(assistant.refusal == nil)
    #expect(assistant.state?.canAnswer == true)
    // Whoever turned it off no longer sees its button.
    server.answers["PUT assistant/agreement"] = server.answers["GET assistant"]?
      .replacingOccurrences(of: #""refused":false"#, with: #""refused":true"#)
    try await assistant.agree(false, host: "cloudflare.com")
    #expect(!assistant.isReady)
  }

  @Test func aServerThatNeverAskedIsNotUsed() async {
    let assistant = open()
    server.answers["GET assistant"] =
      #"{"settings":null,"ownAddress":false,"server":{"model":"m","host":"cloudflare.com","renewsAt":""}}"#
    #expect(await assistant.ask("Hello") == false)
    #expect(!assistant.isReady)
    #expect(!server.sent.contains { $0.0.hasPrefix("STREAM") })
  }

  @Test func anOlderServerHasNoModelOfItsOwn() async {
    let assistant = open()
    server.answers["GET assistant"] = #"{"settings":null,"ownAddress":false}"#
    await assistant.update()
    #expect(assistant.state != nil)
    #expect(!assistant.isReady)
  }

  @Test func theButtonIsThereFromTheStartForTheSamePerson() async throws {
    let name = "assistant-\(UUID().uuidString)"
    let defaults = try #require(UserDefaults(suiteName: name))
    defer { defaults.removePersistentDomain(forName: name) }
    server.answers["GET assistant"] =
      #"{"settings":null,"ownAddress":false,"server":{"model":"m","host":"h","renewsAt":"","agreedAt":"2026-12-23"}}"#
    await open(user: "one", defaults: defaults).update()
    #expect(open(user: "one", defaults: defaults).isReady)
    #expect(!open(user: "two", defaults: defaults).isReady)
  }

  @Test func anAnswerGrowsAndKeepsItsOrder() async throws {
    let assistant = open()
    assistant.openRecord = OpenRecord(type: "tupa.trip", id: "t", title: "Kyoto")
    server.lines = [
      start, ": ", "", #"data: {"type":"tool","name":"get_trip"}"#,
      #"data: {"type":"tool-done","ok":true}"#, #"data: {"type":"text","text":"Dinner "}"#,
      #"data: {"type":"something-new","text":"?"}"#, #"data: {"type":"text","text":"at 7."}"#,
      #"data: {"type":"change-set","id":"s"}"#, #"data: {"type":"end","state":"done"}"#,
    ]
    #expect(await assistant.ask("What comes next?"))
    #expect(assistant.conversation == "c")
    #expect(assistant.messages.map(\.id) == ["q", "a"])
    let answer = try #require(assistant.messages.last)
    #expect(answer.state == .done)
    #expect(
      answer.parts == [.tool(name: "get_trip", ok: true), .text("Dinner at 7."), .changes(id: "s")])
    let asked = try #require(server.sent.last?.1)
    #expect(asked.contains(#""app":"trip""#) && asked.contains("Kyoto"))
    #expect(!asked.contains("conversationId"))
    await assistant.ask("And then?")
    #expect(try #require(server.sent.last?.1).contains(#""conversationId":"c""#))
    #expect(assistant.messages.count == 4)
  }

  @Test func theAllowanceOfTheDayCanBeUsedUp() async throws {
    let assistant = open()
    server.lines = [start, #"data: {"type":"end","state":"failed","failure":"used_up"}"#]
    await assistant.ask("Hello")
    let answer = try #require(assistant.messages.last)
    #expect(answer.failure == .usedUp)
    #expect(answer.failure?.needsSettings == true)
    server.lines = [start, #"data: {"type":"end","state":"failed","failure":"new_reason"}"#]
    await assistant.ask("Hello")
    #expect(assistant.messages.last?.failure == .failed)
  }

  @Test func aRefusedQuestionIsNoPartOfTheConversation() async {
    let assistant = open()
    let reasons: [(AssistantRefusal, Assistant.Refusal)] = [
      (.init(status: 409, code: "assistant_off"), .off),
      (.init(status: 409, code: "conversation_busy"), .busy),
      (.init(status: 409, code: "conversation_full"), .full),
      (.init(status: 429, code: "slow_down"), .limited),
      (.init(status: 500, code: "x"), .failed),
    ]
    for (refused, reason) in reasons {
      server.refusals["assistant/questions"] = refused
      #expect(await assistant.ask("Hello") == false)
      #expect(assistant.refusal == reason)
      #expect(assistant.messages.isEmpty)
    }
  }

  @Test func anAnswerThatLostItsConnectionIsReadAgain() async {
    let assistant = open()
    server.breaks = true
    server.lines = [start, #"data: {"type":"text","text":"Half"}"#]
    await assistant.ask("Hello")
    #expect(assistant.messages.last?.state == .failed)
    #expect(assistant.messages.last?.parts == [.text("Half")])
    server.answers["GET assistant/conversations/c"] =
      #"{"id":"c","title":"","updatedAt":"","messages":[{"id":"q","role":"user","state":"done","parts":[{"type":"text","text":"Hello"}],"createdAt":""},{"id":"a","role":"assistant","state":"stopped","parts":[{"type":"text","text":"Half and more"}],"createdAt":""}]}"#
    assistant.startAgain()
    await assistant.ask("Hello")
    #expect(assistant.messages.last?.state == .stopped)
    #expect(assistant.messages.last?.parts == [.text("Half and more")])
  }

  @Test func whoStopsKeepsWhatIsThere() async {
    let assistant = open()
    server.waits = true
    server.lines = [start, #"data: {"type":"text","text":"One"}"#]
    let asking = Task { await assistant.ask("Count") }
    while assistant.messages.last?.parts.isEmpty != false { await Task.yield() }
    #expect(assistant.isRunning)
    #expect(await assistant.ask("Again") == false)
    assistant.stop()
    #expect(await asking.value)
    #expect(assistant.messages.last?.state == .stopped)
    #expect(assistant.messages.last?.parts == [.text("One")])
  }

  @Test func aNewConversationIsNotDisturbedByTheOneBefore() async {
    let assistant = open()
    server.waits = true
    server.lines = [start]
    let asking = Task { await assistant.ask("Count") }
    while assistant.conversation == nil { await Task.yield() }
    assistant.startAgain()
    _ = await asking.value
    #expect(assistant.messages.isEmpty)
    #expect(assistant.conversation == nil)
  }

  @Test func aRefusedSuggestionStaysReadable() async throws {
    let set =
      #"{"id":"s","app":"trip","zoneId":"z","status":"STATUS","title":"Dinner","items":[ITEMS],"createdAt":1,"expiresAt":2}"#
    let item = #"{"action":"create","type":"tupa.event","title":"Dinner"}"#
    let assistant = open()
    server.answers["GET change-sets/s"] =
      #"{"changeSet":\#(set.replacing("STATUS", with: "proposed").replacing("ITEMS", with: item))}"#
    server.answers["POST change-sets/s/dismiss"] =
      #"{"changeSet":\#(set.replacing("STATUS", with: "dismissed").replacing("ITEMS", with: ""))}"#
    let proposed = try await assistant.changes("s")
    let dismissed = try await assistant.decide(.dismiss, proposed)
    #expect(dismissed.status == "dismissed")
    #expect(dismissed.items.map(\.title) == ["Dinner"])
  }

  @Test func toolsAreOneLineAndACardNeedsNone() {
    #expect(
      shownParts([
        .tool(name: "list_trips", ok: true), .tool(name: "get_trip", ok: nil),
      ]) == [.tools(proposes: false, busy: true, ok: false)])
    #expect(
      shownParts([
        .tool(name: "get_trip", ok: true), .tool(name: "propose_trip", ok: true),
        .changes(id: "s"), .text("Look."),
      ]) == [.tools(proposes: false, busy: false, ok: true), .changes(id: "s"), .text("Look.")])
    #expect(
      shownParts([.tool(name: "propose_trip", ok: false)]) == [
        .tools(proposes: true, busy: false, ok: false)
      ])
  }

  @Test func modelsFormatALittle() {
    let blocks = textBlocks("## Today\nTwo things:\n\n1. **Zoo**\n\n2. Lunch\n- Water\n\nBye\n3.")
    #expect(blocks.map(\.lines) == [["**Today**", "Two things:"], ["**Zoo**", "Lunch"], ["Water"], ["Bye"]])
    #expect(blocks.map(\.start) == [nil, 1, nil, nil])
    #expect(blocks.map(\.isList) == [false, true, true, false])
    let line = styledLine("Go **now** to [the zoo](https://zoo.example/a) `x` [no](http://a.b)")
    #expect(String(line.characters) == "Go now to the zoo (zoo.example) x [no](http://a.b)")
    #expect(line.runs.compactMap(\.link) == [URL(string: "https://zoo.example/a")])
  }
}
