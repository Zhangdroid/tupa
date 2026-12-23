#if os(iOS)
  import Foundation
  import MetricKit
  import TupaAccount
  import TupaProblems

  /// Learns from iOS how the app ended or stopped answering, and tells the person's own server. iOS
  /// hands this over after the next start, whether or not someone shares reports with developers.
  final class ProblemWatch: NSObject, MXMetricManagerSubscriber, Sendable {
    static let shared = ProblemWatch()
    private let box = ProblemBox(.applicationSupportDirectory.appending(path: "problems.json"))
    private let binary = Bundle.main.executableURL?.lastPathComponent ?? ""

    /// The path of the app on the web, such as `trip`.
    @MainActor private static var app: String?

    @MainActor func start(app: String) {
      guard Self.app == nil else { return }
      Self.app = app
      MXMetricManager.shared.add(self)
    }

    /// Called on a queue of the system.
    nonisolated func didReceive(_ payloads: [MXDiagnosticPayload]) {
      for payload in payloads {
        for crash in payload.crashDiagnostics ?? [] {
          keep(
            .crash, nameOf(signal: crash.signal?.intValue), crash, crash.callStackTree,
            payload.timeStampEnd)
        }
        for hang in payload.hangDiagnostics ?? [] {
          keep(.hang, "Hang", hang, hang.callStackTree, payload.timeStampEnd)
        }
      }
    }

    private nonisolated func keep(
      _ kind: ProblemReport.Kind, _ name: String, _ found: MXDiagnostic, _ tree: MXCallStackTree,
      _ at: Date
    ) {
      let stack = CallStack(json: tree.jsonRepresentation(), binary: binary)
      let version = "\(found.applicationVersion) (\(found.metaData.applicationBuildVersion))"
      // It says "iPhone OS 26.2 (23C55)".
      let system = found.metaData.osVersion.replacing(/^iPhone OS/, with: "iOS")
      Task { @MainActor [box] in
        await box.keep(
          ProblemReport(
            app: Self.app ?? "home", version: version, system: system, kind: kind, name: name,
            stack: stack, at: at))
      }
    }

    func send(_ post: @escaping @Sendable (Data) async throws -> Data) async {
      await box.send { body in
        do {
          _ = try await post(body)
          return true
        } catch AccountError.rejected(let status, _) {
          // What the server does not take, it would refuse again. The rest waits.
          return 400..<500 ~= status && ![401, 429].contains(status)
        } catch {
          return false
        }
      }
    }
  }
#endif
