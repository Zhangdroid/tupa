import Foundation
import Observation
import TupaRecords

/// What an app wants to know about a few words that a person wrote or said. The app describes the
/// answer, and any model can give it. The shape is that of `packages/typescript/schemas/src/understanding.ts`.
public struct Question: Hashable, Encodable, Sendable {
  public struct Example: Hashable, Encodable, Sendable {
    public let text: String
    public let value: Payload
    public init(text: String, value: Payload) { (self.text, self.value) = (text, value) }
  }
  public let text: String
  public let instructions: String
  /// A JSON schema of an object. `required` names every property, in the order of the answer.
  public let schema: JSON
  public let examples: [Example]
  public init(text: String, instructions: String, schema: JSON, examples: [Example]) {
    (self.text, self.instructions) = (text, instructions)
    (self.schema, self.examples) = (schema, examples)
  }
}

/// Reads a line into a form with the best model there is: the one that the person chose in the
/// settings, then the one of this device, then the one that the server brings along.
@MainActor @Observable public final class Understanding {
  public enum Reader: Hashable, Sendable {
    case device
    /// `host` receives the words. Without one they stay on the server.
    case person(host: String?), server(host: String?)
  }
  public typealias Request = @Sendable (_ path: String, _ method: String, _ body: Data?) async throws
    -> Data
  public typealias Device = @Sendable (Question) async throws -> Payload

  private struct State: Decodable {
    struct Reader: Decodable {
      let by: String
      let host: String?
    }
    let reader: Reader?
  }
  private struct Agreed: Decodable {
    struct Server: Decodable { let agreedAt: String? }
    let server: Server?
  }
  private struct Answer: Decodable { let value: Payload }

  /// Who would read a line now. Nil when nobody can.
  public private(set) var reader: Reader?
  @ObservationIgnored private let request: Request?
  @ObservationIgnored private let device: Device?

  /// Without a request only the device reads, as for samples.
  public init(_ request: Request? = nil, device: Device? = deviceModel()) {
    (self.request, self.device) = (request, device)
    if device != nil { reader = .device }
  }

  /// Asks the server what it has. Offline, the last answer stays.
  public func update() async {
    guard let request, let data = try? await request("assistant/understanding", "GET", nil),
      let state = try? JSONDecoder().decode(State.self, from: data)
    else { return }
    var next: Reader? =
      switch state.reader {
      case let found? where found.by == "person": .person(host: found.host)
      case _ where device != nil: .device
      case let found?: .server(host: found.host)
      case nil: nil
      }
    // The words would go to another company, so only after a yes. A server from before that question
    // cannot tell, and then the app reads by itself.
    if case .server(_?) = next, !(await agreed(request)) { next = nil }
    if next != reader { reader = next }
  }

  private func agreed(_ request: Request) async -> Bool {
    guard let data = try? await request("assistant", "GET", nil) else { return false }
    return (try? JSONDecoder().decode(Agreed.self, from: data))?.server?.agreedAt != nil
  }

  /// It takes a few seconds. Nil when no model could read it. A line that the device cannot read is
  /// not sent anywhere else, because the settings say that it stays here.
  public func read(_ question: Question) async -> Payload? {
    switch reader {
    case nil: return nil
    case .device: return try? await device?(question)
    case .person, .server:
      guard let request, let body = try? JSONEncoder().encode(question),
        let data = try? await request("assistant/understanding", "POST", body)
      else { return nil }
      return (try? JSONDecoder().decode(Answer.self, from: data))?.value
    }
  }
}
