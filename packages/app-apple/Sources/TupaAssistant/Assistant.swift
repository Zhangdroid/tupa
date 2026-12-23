import Foundation
import Observation

/// The server said no.
public struct AssistantRefusal: Error, Equatable {
  public let status: Int
  public let code: String
  public init(status: Int, code: String) { (self.status, self.code) = (status, code) }
}

/// What is on the screen, so that "this trip" means something.
public struct OpenRecord: Hashable, Codable, Sendable {
  public let type, id, title: String
  public init(type: String, id: String, title: String) {
    (self.type, self.id) = (type, id)
    self.title = String(title.prefix(200))
  }
}

/// The assistant inside an app: who answers, and the conversation that is open. It lives outside the
/// screens, so an answer goes on while its sheet is closed.
@MainActor @Observable public final class Assistant {
  /// Sends a request to a path after `/v1/`. Throws `AssistantRefusal` when the server refuses it, and
  /// anything else when it cannot be reached.
  public typealias Request = @Sendable (_ path: String, _ method: String, _ body: Data?) async throws
    -> Data
  /// Sends a question and gives the lines of the answer as they arrive.
  public typealias Stream = @Sendable (_ path: String, _ body: Data) async throws
    -> AsyncThrowingStream<String, any Error>

  /// Why a question was not even accepted.
  public enum Refusal: Hashable, Sendable { case off, offline, busy, full, limited, failed }

  /// Nil until the server has answered.
  public private(set) var state: AssistantState?
  /// It can answer, or it can once the person agrees to who receives what they ask. Remembered from
  /// the last visit until the server has answered.
  public private(set) var isReady: Bool
  public private(set) var conversation: String?
  public private(set) var messages: [AssistantMessage] = []
  public private(set) var isLoading = false
  public private(set) var refusal: Refusal?
  @ObservationIgnored public var openRecord: OpenRecord?

  /// The path of the app, such as `trip`. Nil in the main app.
  public let app: String?
  @ObservationIgnored private let request: Request
  @ObservationIgnored private let stream: Stream
  @ObservationIgnored private let remembered: (UserDefaults, String)?
  @ObservationIgnored private var asking: Task<Bool, Never>?
  /// Counts what was opened, so a late reply cannot replace something newer.
  @ObservationIgnored private var turn = 0

  /// `user` and `defaults` keep whether it was ready, so its button stands there from the start.
  public init(
    app: String?, user: String? = nil, defaults: UserDefaults? = nil, request: @escaping Request,
    stream: @escaping Stream
  ) {
    (self.app, self.request, self.stream) = (app, request, stream)
    if let user, let defaults {
      remembered = (defaults, "tupa.assistant.user")
      isReady = defaults.string(forKey: "tupa.assistant.user") == user
      self.user = user
    } else {
      (remembered, isReady, self.user) = (nil, false, nil)
    }
  }
  @ObservationIgnored private let user: String?

  // MARK: Who answers

  /// Reads again who answers, because another app or device may have changed it. Offline, the last
  /// answer stays.
  public func update() async {
    guard let now = try? await read(AssistantState.self, "assistant") else { return }
    adopt(now)
  }
  private func adopt(_ now: AssistantState) {
    state = now
    isReady = now.isThere
    guard let (defaults, key) = remembered else { return }
    if isReady {
      defaults.set(user, forKey: key)
    } else {
      defaults.removeObject(forKey: key)
    }
  }

  private struct Choice: Encodable {
    let provider: AssistantProvider
    var key: String?
    var endpoint: String?
    var models: [String: String]?
  }
  /// Nothing is saved before the provider has accepted the key.
  public func save(
    _ provider: AssistantProvider, key: String? = nil, endpoint: String? = nil,
    models: [String: String]? = nil
  ) async throws {
    let settings = try await read(
      AssistantSettings.self, "assistant/settings", "PUT",
      Choice(provider: provider, key: key, endpoint: endpoint, models: models))
    if state == nil { await update() }
    guard var now = state else { return }
    now.settings = settings
    adopt(now)
    if refusal == .off { refusal = nil }
  }
  public func turnOff() async throws {
    _ = try await request("assistant/settings", "DELETE", nil)
    guard var now = state else { return }
    now.settings = nil
    adopt(now)
  }
  private struct Agreement: Encodable {
    let host: String
    let agreed: Bool
  }
  /// Whether the company at `host` may receive what this person asks.
  public func agree(_ agreed: Bool, host: String) async throws {
    adopt(
      try await read(
        AssistantState.self, "assistant/agreement", "PUT", Agreement(host: host, agreed: agreed)))
    if refusal == .off { refusal = nil }
  }
  public func models() async throws -> AssistantModels {
    try await read(AssistantModels.self, "assistant/models")
  }

  // MARK: The conversation

  public var isRunning: Bool { messages.last?.state == .running }

  /// Ends the running answer. The server keeps what it has so far.
  public func stop() { asking?.cancel() }

  public func startAgain() {
    stop()
    turn += 1
    (conversation, messages, isLoading, refusal) = (nil, [], false, nil)
  }
  public func clearRefusal() { refusal = nil }

  public func open(_ id: String) async {
    startAgain()
    let mine = turn
    (conversation, isLoading) = (id, true)
    do {
      let saved = try await read(SavedConversation.self, "assistant/conversations/" + id)
      guard mine == turn else { return }
      (messages, isLoading) = (saved.shown, false)
    } catch {
      guard mine == turn else { return }
      // Deleted in the meantime.
      if (error as? AssistantRefusal)?.status == 404 {
        startAgain()
      } else {
        (conversation, isLoading, refusal) = (nil, false, reason(error))
      }
    }
  }

  private struct Asked: Encodable {
    struct Context: Encodable {
      let app: String?
      let open: OpenRecord?
      let timeZone: String
    }
    let conversationId: String?
    let text: String
    let context: Context
  }

  /// False when the question was not accepted. It is then no part of the conversation.
  @discardableResult public func ask(_ words: String) async -> Bool {
    guard !isRunning, !isLoading else { return false }
    refusal = nil
    // Nothing leaves before it is known who receives it and that the person agreed.
    if state == nil { await update() }
    guard state?.canAnswer == true, !isRunning else {
      if !isRunning { refusal = state == nil ? .offline : .off }
      return false
    }
    let before = messages
    let mine = turn
    messages =
      before + [
        AssistantMessage(id: "question", isQuestion: true, state: .done, parts: [.text(words)]),
        AssistantMessage(id: "answer", isQuestion: false, state: .running, parts: []),
      ]
    let question = Asked(
      conversationId: conversation, text: words,
      context: .init(app: app, open: openRecord, timeZone: TimeZone.current.identifier))
    let task = Task { await run(question, before: before, turn: mine) }
    asking = task
    return await task.value
  }

  private func run(_ question: Asked, before: [AssistantMessage], turn mine: Int) async -> Bool {
    var accepted: String?
    /// Shows a change of the answer, unless another conversation is open by now.
    func show(_ change: (inout AssistantMessage) -> Void) {
      guard mine == turn, messages.count == before.count + 2 else { return }
      change(&messages[messages.count - 1])
    }
    do {
      let lines = try await stream("assistant/questions", JSONEncoder().encode(question))
      var ended = false
      for try await line in lines {
        guard let event = AssistantEvent(line: line) else { continue }
        switch event {
        case .start(let id, let question, let answer):
          accepted = id
          guard mine == turn else { break }
          conversation = id
          messages[messages.count - 2].id = question
          show { $0.id = answer }
        case .end(let state, let failure):
          ended = true
          show { ($0.state, $0.failure) = (state, failure) }
        case .part, .toolDone: show { $0.parts.add(event) }
        }
      }
      try Task.checkCancellation()
      if !ended { throw URLError(.networkConnectionLost) }
    } catch {
      if Task.isCancelled {
        show { $0.state = .stopped }
        return true
      }
      guard let id = accepted else {
        if mine == turn { (messages, refusal) = (before, reason(error)) }
        return false
      }
      // An iPhone ends the connection soon after the app was left. The server kept what it had.
      show { ($0.state, $0.failure) = (.failed, .failed) }
      if let saved = try? await read(SavedConversation.self, "assistant/conversations/" + id),
        mine == turn, saved.shown.last?.state != .running
      {
        messages = saved.shown
      }
    }
    return true
  }

  public func conversations() async throws -> [ConversationSummary] {
    struct Page: Decodable { let items: [ConversationSummary] }
    return try await read(Page.self, "assistant/conversations").items
  }
  public func delete(_ id: String) async throws {
    _ = try await request("assistant/conversations/" + id, "DELETE", nil)
    if conversation == id { startAgain() }
  }

  // MARK: What it suggests

  private struct Found: Decodable { let changeSet: ChangeSet }
  public enum Decision: String, Sendable { case apply, dismiss, undo }

  public func changes(_ id: String) async throws -> ChangeSet {
    try await read(Found.self, "change-sets/" + id).changeSet
  }
  public func decide(_ decision: Decision, _ set: ChangeSet) async throws -> ChangeSet {
    var next = try await read(
      Found.self, "change-sets/\(set.id)/\(decision.rawValue)", "POST", [String: String]()
    ).changeSet
    // The list stays readable after it was refused, when the server has already forgotten it.
    if next.items.isEmpty { next.items = set.items }
    return next
  }

  private func read<Answer: Decodable>(
    _: Answer.Type, _ path: String, _ method: String = "GET", _ body: (any Encodable)? = nil
  ) async throws -> Answer {
    let data = try await request(path, method, try body.map { try JSONEncoder().encode($0) })
    return try JSONDecoder().decode(Answer.self, from: data)
  }
  private func reason(_ error: any Error) -> Refusal {
    guard let refused = error as? AssistantRefusal else { return .offline }
    return switch refused.code {
    case "assistant_off": .off
    case "conversation_busy": .busy
    case "conversation_full": .full
    default: refused.status == 429 ? .limited : .failed
    }
  }
}
