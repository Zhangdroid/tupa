#if os(iOS)
  import AVFoundation
  import Speech
  import SwiftUI
  import TupaMessages

  /// Turns speech into text on this device, or not at all. Where a language can only be recognized
  /// by sending the voice away, `able` is false and there is no button. The keyboard has its own.
  ///
  /// The app needs `NSMicrophoneUsageDescription` and `NSSpeechRecognitionUsageDescription`.
  @MainActor @Observable public final class Dictation {
    public enum Phase {
      case idle
      /// The system asks whether the app may listen.
      case asking
      case listening, failed, refused
    }
    public private(set) var phase = Phase.idle
    /// Everything heard since it started.
    public private(set) var text = ""
    public let able: Bool

    private let recognizer: SFSpeechRecognizer?
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    /// Answers of an earlier round come late and must not end this one.
    private var round = 0

    public init(locale: Locale) {
      recognizer = spokenLocale(locale, among: Array(SFSpeechRecognizer.supportedLocales()))
        .flatMap { SFSpeechRecognizer(locale: $0) }
      able = recognizer?.supportsOnDeviceRecognition ?? false
    }

    public func start() async {
      guard able, let recognizer, request == nil else { return }
      (text, phase) = ("", Self.decided ? .listening : .asking)
      task?.cancel()
      round += 1
      let now = round
      guard await Self.allowed() else {
        if now == round { phase = .refused }
        return
      }
      // Someone may have stopped it or left while the system asked.
      guard now == round, isOn else { return }
      phase = .listening
      let request = SFSpeechAudioBufferRecognitionRequest()
      request.requiresOnDeviceRecognition = true
      request.shouldReportPartialResults = true
      request.taskHint = .dictation
      self.request = request
      do {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .measurement, options: .duckOthers)
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        // Without a microphone, as on some simulators, a tap would crash.
        guard engine.inputNode.outputFormat(forBus: 0).sampleRate > 0 else {
          return end(.failed)
        }
        Self.feed(request, from: engine.inputNode)
        engine.prepare()
        try engine.start()
      } catch {
        return end(.failed)
      }
      task = Self.recognize(request, with: recognizer) { [weak self] heard, over in
        Task { @MainActor in self?.receive(heard, over: over, round: now) }
      }
    }

    /// Keeps what was heard. The last words may still change for a moment.
    public func stop() {
      guard isOn else { return }
      request?.endAudio()
      if request == nil { round += 1 }
      end(.idle, waits: true)
    }
    public func cancel() {
      round += 1
      task?.cancel()
      end(.idle)
    }

    private func receive(_ heard: String?, over: Bool, round: Int) {
      guard round == self.round else { return }
      if let heard, !heard.isEmpty { text = heard }
      if over { end(text.isEmpty && phase == .listening ? .failed : .idle) }
    }
    private func end(_ phase: Phase, waits: Bool = false) {
      if request != nil {
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
      }
      request = nil
      if !waits { task = nil }
      self.phase = phase
    }

    private var isOn: Bool { phase == .asking || phase == .listening }
    /// Whether the system has nothing left to ask. Without a microphone it asks no further.
    private static var decided: Bool {
      switch AVAudioApplication.shared.recordPermission {
      case .denied: true
      case .granted: SFSpeechRecognizer.authorizationStatus() != .notDetermined
      default: false
      }
    }
    private nonisolated static func allowed() async -> Bool {
      guard await AVAudioApplication.requestRecordPermission() else { return false }
      return await withCheckedContinuation { done in
        SFSpeechRecognizer.requestAuthorization { done.resume(returning: $0 == .authorized) }
      }
    }
    // Both blocks run on threads of the system, so they are made outside of the main actor.
    private nonisolated static func feed(
      _ request: SFSpeechAudioBufferRecognitionRequest, from input: AVAudioInputNode
    ) {
      input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) {
        buffer, _ in request.append(buffer)
      }
    }
    private nonisolated static func recognize(
      _ request: SFSpeechAudioBufferRecognitionRequest, with recognizer: SFSpeechRecognizer,
      _ receive: @escaping @Sendable (String?, Bool) -> Void
    ) -> SFSpeechRecognitionTask {
      recognizer.recognitionTask(with: request) { result, error in
        receive(
          result?.bestTranscription.formattedString, error != nil || result?.isFinal == true)
      }
    }
  }
#endif
