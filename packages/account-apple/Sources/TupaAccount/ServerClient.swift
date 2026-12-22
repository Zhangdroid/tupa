import Foundation

/// Sends one request and returns the body and status.
public typealias AccountTransport = @Sendable (URLRequest) async throws -> (Data, Int)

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

  private struct Failure: Decodable { let error: String }

  func send(
    _ path: String, method: String = "GET", token: String? = nil, zone: String? = nil,
    body: Data? = nil
  ) async throws -> Data {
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
    let (data, status): (Data, Int)
    do {
      (data, status) = try await transport(request)
    } catch is CancellationError {
      throw CancellationError()
    } catch let error as URLError where error.code == .cancelled {
      throw CancellationError()
    } catch {
      throw AccountError.unreachable
    }
    guard 200..<300 ~= status else {
      let code = (try? JSONDecoder().decode(Failure.self, from: data))?.error ?? "request_failed"
      throw AccountError.rejected(status: status, code: code)
    }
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
