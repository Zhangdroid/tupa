import Foundation

/// Sends one request and returns the body and status.
public typealias AccountTransport = @Sendable (URLRequest) async throws -> (Data, Int)

/// Sends one request and returns the lines of the body as they arrive, and the status.
public typealias AccountLines = @Sendable (URLRequest) async throws -> (
  AsyncThrowingStream<String, any Error>, Int
)

struct ServerClient: Sendable {
  let server: ServerAddress
  let transport: AccountTransport

  private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(
      _ session: URLSession, task: URLSessionTask,
      willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest
    ) async -> URLRequest? { nil }
  }

  static let network: AccountTransport = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpShouldSetCookies = false
    configuration.timeoutIntervalForRequest = 20
    let session = URLSession(
      configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    return { request in
      let (data, response) = try await session.data(for: request)
      return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }
  }()

  static let lines: AccountLines = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpShouldSetCookies = false
    // The server says every 15 seconds that it is still there.
    configuration.timeoutIntervalForRequest = 60
    let session = URLSession(
      configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    return { request in
      let (bytes, response) = try await session.bytes(for: request)
      let lines = AsyncThrowingStream<String, any Error> { more in
        let reading = Task {
          do {
            for try await line in bytes.lines { more.yield(line) }
            more.finish()
          } catch { more.finish(throwing: error) }
        }
        more.onTermination = { _ in reading.cancel() }
      }
      return (lines, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }
  }()

  private struct Failure: Decodable { let error: String }

  /// Lets `work` ask the network, and says in our words why that failed.
  private func reaching<Answer>(_ work: () async throws -> Answer) async throws -> Answer {
    do {
      return try await work()
    } catch is CancellationError {
      throw CancellationError()
    } catch let error as URLError where error.code == .cancelled {
      throw CancellationError()
    } catch {
      throw AccountError.unreachable
    }
  }
  private func rejection(_ status: Int, _ data: Data) -> AccountError {
    let code = (try? JSONDecoder().decode(Failure.self, from: data))?.error ?? "request_failed"
    return .rejected(status: status, code: code)
  }

  /// Sends JSON and gives the lines of the answer while the server still writes them.
  func lines(_ path: String, token: String, body: Data, through lines: AccountLines) async throws
    -> AsyncThrowingStream<String, any Error>
  {
    let request = try request(path, method: "POST", token: token, body: body)
    let (answer, status) = try await reaching { try await lines(request) }
    guard 200..<300 ~= status else {
      let text = try await reaching {
        try await answer.reduce(into: "") { text, line in if text.count < 10_000 { text += line } }
      }
      throw rejection(status, Data(text.utf8))
    }
    return answer
  }

  private func request(
    _ path: String, method: String, token: String?, zone: String? = nil, body: Data?
  ) throws -> URLRequest {
    guard let url = URL(string: server.origin + path) else { throw AccountError.address }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
    request.httpMethod = method
    request.httpBody = body
    if body != nil {
      let file = path.hasPrefix("/v1/assets/")
      request.setValue(
        file ? "application/octet-stream" : "application/json", forHTTPHeaderField: "Content-Type")
    }
    if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
    if let zone { request.setValue(zone, forHTTPHeaderField: "X-Zone-Id") }
    return request
  }

  func send(
    _ path: String, method: String = "GET", token: String? = nil, zone: String? = nil,
    body: Data? = nil
  ) async throws -> Data {
    let request = try request(path, method: method, token: token, zone: zone, body: body)
    let (data, status) = try await reaching { try await transport(request) }
    guard 200..<300 ~= status else { throw rejection(status, data) }
    return data
  }

  func json<Answer: Decodable>(
    _ path: String, method: String = "GET", token: String? = nil, body: [String: String]? = nil
  ) async throws -> Answer {
    let data = try await send(
      path, method: method, token: token, body: body.map { try JSONEncoder().encode($0) })
    do { return try JSONDecoder().decode(Answer.self, from: data) } catch {
      throw AccountError.notTupa
    }
  }
}
