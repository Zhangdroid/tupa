import Foundation

// The shapes of `packages/typescript/schemas/src/assistant.ts` and `change-sets.ts`. A newer server may send
// more than this app knows, so what is unknown is passed over and never an error.

/// Where answers come from. `own` is an address of the owner, such as Ollama at home.
public enum AssistantProvider: String, CaseIterable, Codable, Hashable, Sendable {
  case anthropic, openai, deepseek, own

  /// Who receives what is asked. Nil for an own address.
  public var host: String? {
    switch self {
    case .anthropic: "api.anthropic.com"
    case .openai: "api.openai.com"
    case .deepseek: "api.deepseek.com"
    case .own: nil
    }
  }
  /// The name that people know. Nil for an own address.
  public var company: String? {
    switch self {
    case .anthropic: "Anthropic"
    case .openai: "OpenAI"
    case .deepseek: "DeepSeek"
    case .own: nil
    }
  }
  /// Where a person gets a key.
  public var keys: URL? {
    switch self {
    case .anthropic: URL(string: "https://platform.claude.com/settings/keys")
    case .openai: URL(string: "https://platform.openai.com/api-keys")
    case .deepseek: URL(string: "https://platform.deepseek.com/api_keys")
    case .own: nil
    }
  }
}

/// How much a piece of work asks of a model.
public enum AssistantTier: String, CaseIterable, Codable, Hashable, Sendable {
  case quick, daily, deep
}

public struct AssistantSettings: Decodable, Hashable, Sendable {
  public let provider: AssistantProvider
  public let model: String
  /// What the person chose for a kind of work. Tupa chooses for the others.
  public let models: [String: String]
  public let hasKey: Bool
  public let host: String
  public let endpoint: String?

  private enum Keys: CodingKey { case provider, model, models, hasKey, host, endpoint }
  public init(from decoder: any Decoder) throws {
    let values = try decoder.container(keyedBy: Keys.self)
    provider = try values.decode(AssistantProvider.self, forKey: .provider)
    model = try values.decode(String.self, forKey: .model)
    models = try values.decodeIfPresent([String: String].self, forKey: .models) ?? [:]
    hasKey = try values.decode(Bool.self, forKey: .hasKey)
    host = try values.decode(String.self, forKey: .host)
    endpoint = try values.decodeIfPresent(String.self, forKey: .endpoint)
  }
}

/// The model that a server brings along. It has a free allowance for each day.
public struct AssistantServerModel: Decodable, Hashable, Sendable {
  public let model: String
  public let host: String
  /// Who runs it.
  public let company: String?
  public let renewsAt: String
  /// When the person agreed that this company receives what they ask. A server from before that
  /// question leaves it out, and then its model is not used.
  public let agreedAt: String?
  public var renews: Date? { date(renewsAt) }
}

/// The same model before the person agreed.
public struct AssistantOffer: Decodable, Hashable, Identifiable, Sendable {
  public var id: String { host }
  public let model, host, company: String
  /// Where the company says how it treats what it receives.
  public let terms: String
  /// The person turned it off.
  public let refused: Bool
}

public struct AssistantState: Decodable, Hashable, Sendable {
  public var settings: AssistantSettings?
  public let ownAddress: Bool
  public let server: AssistantServerModel?
  public let offer: AssistantOffer?

  /// The model of the server waits for a yes.
  public var asks: AssistantOffer? { settings == nil ? offer : nil }
  /// Whoever turned the model of the server off sees no button, like anyone without a model.
  public var isThere: Bool { canAnswer || asks?.refused == false }
  /// Someone who chose a model never gets the one of the server without knowing.
  public var canAnswer: Bool {
    guard let settings else { return server?.agreedAt != nil }
    return settings.hasKey || settings.provider == .own
  }
}

public struct AssistantModels: Decodable, Hashable, Sendable {
  public let items: [String]
  public let recommended: [String: String]
}

public enum AssistantFailure: String, Hashable, Sendable {
  case keyRejected = "key_rejected"
  case noCredit = "no_credit"
  case usedUp = "used_up"
  case modelMissing = "model_missing"
  case tooLong = "too_long"
  case busy, declined, unreachable, failed

  init(_ name: String?) { self = name.flatMap(Self.init(rawValue:)) ?? .failed }
  /// Another try would end in the same way. The settings can change it.
  public var needsSettings: Bool {
    [.keyRejected, .noCredit, .usedUp, .modelMissing].contains(self)
  }
}

/// A person sees these in order.
public enum AssistantPart: Hashable, Sendable {
  case text(String)
  /// `ok` is nil while the tool runs.
  case tool(name: String, ok: Bool?)
  case changes(id: String)
}

public struct AssistantMessage: Identifiable, Hashable, Sendable {
  public enum State: String, Sendable { case running, done, stopped, failed }
  public var id: String
  public let isQuestion: Bool
  public var state: State
  public var parts: [AssistantPart]
  public var failure: AssistantFailure?
}

public struct ConversationSummary: Decodable, Identifiable, Hashable, Sendable {
  public let id: String
  public let title: String
  public let updatedAt: String
  public var updated: Date? { date(updatedAt) }
}

/// Several edits that the assistant suggests. They are saved together, and undone together.
public struct ChangeSet: Decodable, Identifiable, Hashable, Sendable {
  public struct Item: Decodable, Hashable, Sendable {
    public let action: String
    public let type: String
    public let title: String
    public let detail: String?
  }
  public let id: String
  public let app: String
  public let zoneId: String
  public let status: String
  public let title: String
  /// Empty after it was dismissed, because the server then forgets it.
  public var items: [Item]
}

func date(_ text: String) -> Date? {
  (try? Date(text, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: true)))
    ?? (try? Date(text, strategy: .iso8601))
}

/// What arrives while an answer is written.
enum AssistantEvent: Equatable {
  case start(conversation: String, question: String, answer: String)
  case part(AssistantPart)
  case toolDone(ok: Bool)
  case end(AssistantMessage.State, AssistantFailure?)

  private struct Raw: Decodable {
    let type: String
    let conversationId, questionId, answerId, text, name, id, state, failure: String?
    let ok: Bool?
  }
  /// One line of the stream. Nil for a heartbeat, an empty line and what a newer server adds.
  init?(line: String) {
    guard line.hasPrefix("data:"),
      let raw = try? JSONDecoder().decode(Raw.self, from: Data(line.dropFirst(5).utf8))
    else { return nil }
    switch (raw.type, raw) {
    case ("start", let raw):
      guard let id = raw.conversationId, let question = raw.questionId, let answer = raw.answerId
      else { return nil }
      self = .start(conversation: id, question: question, answer: answer)
    case ("end", let raw):
      let state = raw.state.flatMap(AssistantMessage.State.init(rawValue:)) ?? .failed
      self = .end(state, state == .failed ? AssistantFailure(raw.failure) : nil)
    case ("tool-done", let raw): self = .toolDone(ok: raw.ok ?? false)
    case (_, let raw):
      guard let part = readPart(raw.type, text: raw.text, name: raw.name, id: raw.id, ok: raw.ok)
      else { return nil }
      self = .part(part)
    }
  }
}

private func readPart(_ type: String, text: String?, name: String?, id: String?, ok: Bool?)
  -> AssistantPart?
{
  switch type {
  case "text": text.map(AssistantPart.text)
  case "tool": name.map { .tool(name: $0, ok: ok) }
  case "change-set": id.map(AssistantPart.changes)
  default: nil
  }
}

extension [AssistantPart] {
  /// The same rule as `addAssistantEvent` on the server and the web.
  mutating func add(_ event: AssistantEvent) {
    switch event {
    case .part(.text(let more)):
      if case .text(let words) = last { self[count - 1] = .text(words + more) } else { append(.text(more)) }
    case .part(let part): append(part)
    case .toolDone(let ok):
      let running = firstIndex { if case .tool(_, nil) = $0 { true } else { false } }
      if let running, case .tool(let name, _) = self[running] {
        self[running] = .tool(name: name, ok: ok)
      }
    case .start, .end: break
    }
  }
}

/// What stands on the screen. Tools that ran one after the other are one line, because a person
/// cares about the outcome.
public enum ShownPart: Hashable, Sendable {
  case text(String)
  case changes(id: String)
  case tools(proposes: Bool, busy: Bool, ok: Bool)
}
public func shownParts(_ parts: [AssistantPart]) -> [ShownPart] {
  var shown: [ShownPart] = []
  for part in parts {
    switch part {
    case .text(let text): shown.append(.text(text))
    case .changes(let id): shown.append(.changes(id: id))
    case .tool(let name, let ok):
      let proposes = name.hasPrefix("propose_")
      let next = ShownPart.tools(proposes: proposes, busy: ok == nil, ok: ok ?? false)
      if case .tools(proposes, _, _) = shown.last { shown[shown.count - 1] = next } else { shown.append(next) }
    }
  }
  // The card itself says that something was prepared.
  return shown.enumerated().filter { index, part in
    guard case .tools(true, _, true) = part else { return true }
    return !shown[index...].contains { if case .changes = $0 { true } else { false } }
  }.map(\.element)
}

struct SavedConversation: Decodable {
  struct Part: Decodable {
    let type: String
    let text, name, id: String?
    let ok: Bool?
  }
  struct Message: Decodable {
    let id, role, state: String
    let parts: [Part]
    let failure: String?
  }
  let id: String
  let messages: [Message]

  var shown: [AssistantMessage] {
    messages.map { message in
      let state = AssistantMessage.State(rawValue: message.state) ?? .done
      return AssistantMessage(
        id: message.id, isQuestion: message.role == "user", state: state,
        parts: message.parts.compactMap {
          readPart($0.type, text: $0.text, name: $0.name, id: $0.id, ok: $0.ok)
        },
        failure: state == .failed ? AssistantFailure(message.failure) : nil)
    }
  }
}
