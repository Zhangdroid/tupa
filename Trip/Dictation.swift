import AVFoundation
import Combine
import Speech
import UIKit

private actor RecordingSession {
  static let shared = RecordingSession()
  private var owner: UUID?
  func start(_ token: UUID) throws {
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.record, mode: .measurement)
    try session.setActive(true)
    owner = token
  }
  func finish(_ token: UUID) {
    guard owner == token else { return }
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    owner = nil
  }
}

// A tap runs on the audio thread. Never move the engine's borrowed buffers
// across queues or let recognizer work block capture.
private final class MicrophoneStream: @unchecked Sendable {
  private let converter: AVAudioConverter
  private let format: AVAudioFormat
  private let samples: AsyncStream<[Float]>.Continuation

  init(input: AVAudioFormat, samples: AsyncStream<[Float]>.Continuation) throws {
    guard input.channelCount > 0, input.sampleRate > 0,
      let format = AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1),
      let converter = AVAudioConverter(from: input, to: format)
    else { throw CocoaError(.fileReadUnknown) }
    self.converter = converter
    self.format = format
    self.samples = samples
  }

  func append(_ buffer: AVAudioPCMBuffer) {
    let frames =
      AVAudioFrameCount(ceil(Double(buffer.frameLength) * 16000 / buffer.format.sampleRate)) + 32
    guard let pcm = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames) else { return }
    var sent = false
    let status = converter.convert(to: pcm, error: nil) { _, result in
      if sent {
        result.pointee = .noDataNow
        return nil
      }
      sent = true
      result.pointee = .haveData
      return buffer
    }
    guard status != .error, pcm.frameLength > 0, let channel = pcm.floatChannelData?[0] else {
      return
    }
    samples.yield(Array(UnsafeBufferPointer(start: channel, count: Int(pcm.frameLength))))
  }
}

@MainActor final class Dictation: ObservableObject {
  @Published private(set) var isListening = false
  @Published private(set) var busy = false
  @Published private(set) var transcript = ""
  @Published private(set) var language: String?
  @Published private(set) var choices: [String] = []
  @Published var failure: String?
  private var engine: AVAudioEngine?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var detectorWork: Task<Void, Never>?
  private var timeout: Task<Void, Never>?
  private var pass = UUID()
  private var activeCode: String?
  private var firstVoice: Int?
  private var lastVoice = 0
  private var preferences: [String] = []
  private var work: Task<Void, Never>?
  private var recognition: SFSpeechRecognitionTask?
  private var recognizer: SFSpeechRecognizer?
  private var generation = UUID()
  private var hints: [String] = []
  private var speechAllowed = false
  // Warm the detector while recording. Only the model survives across sheets.
  private static var detector: Task<SpokenLanguage, Never>?
  private static var releaseDetector: Task<Void, Never>?
  private static func prepareDetector() -> Task<SpokenLanguage, Never>? {
    if detector == nil, let path = Bundle.main.path(forResource: "ggml-tiny-q5_1", ofType: "bin") {
      detector = Task.detached(priority: .userInitiated) { SpokenLanguage(path: path) }
    }
    releaseDetector?.cancel()
    releaseDetector = Task {
      do { try await Task.sleep(for: .seconds(90)) } catch { return }
      detector = nil
    }
    return detector
  }
  private var prefix = ""
  private var captured: [Float] = []

  func start(keeping text: String, hints: [String]) async {
    guard !isListening, !busy else { return }
    cancel()
    busy = true
    let token = generation
    let audio = await AVAudioApplication.requestRecordPermission()
    guard generation == token else { return }
    guard audio else {
      busy = false
      failure = String(localized: "Allow microphone access in Settings to dictate.")
      return
    }
    let speech = await withCheckedContinuation { continuation in
      SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
    }
    guard token == generation else { return }
    speechAllowed = speech == .authorized
    self.hints = Array(hints.filter { !$0.isEmpty }.prefix(60))
    prefix = text.isEmpty ? "" : text + " "
    do {
      try await RecordingSession.shared.start(token)
      guard token == generation else {
        await RecordingSession.shared.finish(token)
        return
      }
      let engine = AVAudioEngine()
      let input = engine.inputNode
      let format = input.outputFormat(forBus: 0)
      let (stream, sink) = AsyncStream<[Float]>.makeStream()
      let converter = try MicrophoneStream(input: format, samples: sink)
      input.installTap(onBus: 0, bufferSize: 2048, format: format, block: Self.tap(converter))
      self.engine = engine
      engine.prepare()
      try engine.start()
      _ = Self.prepareDetector()
      preferences =
        Locale.preferredLanguages + UITextInputMode.activeInputModes.compactMap(\.primaryLanguage)
      isListening = true
      busy = false
      // Speculate only for partial captions. The local detector makes the final
      // language choice and can replay the entire prefix into a new recognizer.
      if let code = Locale.current.language.languageCode?.identifier { beginPass(code) }
      work = Task { [weak self] in
        for await chunk in stream {
          guard let self, self.generation == token, self.isListening, !Task.isCancelled else {
            return
          }
          self.consume(chunk)
        }
      }
      timeout = Task { [weak self] in
        do { try await Task.sleep(for: .seconds(45)) } catch { return }
        if self?.generation == token { self?.stop() }
      }
    } catch {
      cancel()
      failure = String(localized: "Couldn’t start the microphone. Please try again.")
    }
  }

  nonisolated private static func tap(_ converter: MicrophoneStream) -> AVAudioNodeTapBlock {
    { buffer, _ in converter.append(buffer) }
  }

  private func consume(_ chunk: [Float]) {
    let power = chunk.reduce(Float.zero) { $0 + $1 * $1 } / Float(chunk.count)
    if power > 0.000025 {
      if firstVoice == nil { firstVoice = captured.count }
      lastVoice = captured.count + chunk.count
    }
    captured.append(contentsOf: chunk)
    appendAudio(chunk)
    guard let firstVoice else { return }
    if choices.isEmpty && detectorWork == nil && lastVoice - firstVoice >= 14400 {
      detectLanguage()
    }
    if captured.count - lastVoice >= 16000 { stop() }
  }

  private func detectLanguage() {
    let token = generation
    let preferred = Set(
      preferences.compactMap { Locale(identifier: $0).language.languageCode?.identifier })
    let samples = Array(captured.dropFirst(max(0, (firstVoice ?? 0) - 2400)))
    detectorWork?.cancel()
    detectorWork = Task { [weak self] in
      let model = await Self.prepareDetector()?.value
      let detected = await model?.identify(samples, preferred: preferred) ?? []
      guard let self, !Task.isCancelled, token == self.generation else { return }
      self.detectorWork = nil
      self.choices = detected
      guard let code = detected.first ?? self.activeCode else {
        if !self.isListening {
          self.failure = String(localized: "Language not recognized. Please try again.")
          self.complete()
        }
        return
      }
      if self.activeCode != code || self.request == nil { self.beginPass(code) }
      if !self.isListening { self.finishPass(code) }
    }
  }

  private func endCapture() {
    timeout?.cancel()
    timeout = nil
    work?.cancel()
    work = nil
    engine?.inputNode.removeTap(onBus: 0)
    engine?.stop()
    engine = nil
    isListening = false
    Task { [generation] in await RecordingSession.shared.finish(generation) }
  }

  func stop() {
    guard isListening else { return }
    endCapture()
    guard captured.count > 1800, captured.contains(where: { abs($0) > 0.004 }) else {
      cancel()
      failure = String(localized: "No speech detected. Try again.")
      return
    }
    busy = true
    // Recheck with the complete phrase so a short ambiguous opening cannot
    // lock the recording into the wrong language.
    detectLanguage()
  }

  private func appendAudio(_ chunk: [Float]) {
    guard let request, !chunk.isEmpty,
      let format = AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1),
      let pcm = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(chunk.count))
    else { return }
    pcm.frameLength = pcm.frameCapacity
    pcm.floatChannelData![0].update(from: chunk, count: chunk.count)
    request.append(pcm)
  }

  private func resetPass() {
    pass = UUID()
    recognition?.cancel()
    recognition = nil
    recognizer = nil
    request = nil
    activeCode = nil
  }

  private func beginPass(_ code: String) {
    resetPass()
    let id = pass
    activeCode = code
    guard speechAllowed,
      let recognizer = SFSpeechRecognizer(locale: Self.locale(code, preferences)),
      recognizer.supportsOnDeviceRecognition, recognizer.isAvailable
    else { return }
    self.recognizer = recognizer
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = true
    request.contextualStrings = hints
    self.request = request
    recognition = recognizer.recognitionTask(with: request) { [weak self] result, error in
      let value = result?.bestTranscription.formattedString ?? ""
      let finished = result?.isFinal == true
      let failed = error != nil
      Task { @MainActor in
        guard let self, self.pass == id else { return }
        if !value.isEmpty { self.transcript = self.prefix + value }
        guard finished || failed else { return }
        if self.isListening || self.detectorWork != nil {
          self.resetPass()
        } else if finished && !value.isEmpty {
          self.complete()
        } else {
          self.fallback(code, self.generation)
        }
      }
    }
    appendAudio(captured)
  }

  private func finishPass(_ code: String) {
    language = code
    guard let request else {
      fallback(code, generation)
      return
    }
    request.endAudio()
    let id = pass
    work = Task { [weak self] in
      do { try await Task.sleep(for: .seconds(6)) } catch { return }
      guard let self, self.pass == id, self.busy else { return }
      self.fallback(code, self.generation)
    }
  }

  private static func locale(_ code: String, _ preferred: [String]) -> Locale {
    let matching = SFSpeechRecognizer.supportedLocales().filter {
      $0.language.languageCode?.identifier == code
    }
    for id in preferred {
      let pref = Locale(identifier: id)
      if pref.language.languageCode?.identifier == code,
        let match = matching.first(where: { $0.region == pref.region })
      {
        return match
      }
    }
    let region = Locale(identifier: code).language.maximalIdentifier
    return matching.first(where: { $0.region == Locale(identifier: region).region })
      ?? matching.sorted { $0.identifier < $1.identifier }.first ?? Locale(identifier: code)
  }

  private func fallback(_ code: String, _ token: UUID) {
    guard token == generation else { return }
    generation = UUID()
    let current = generation
    work?.cancel()
    resetPass()
    let samples = captured
    work = Task { [weak self] in
      let model = await Self.prepareDetector()?.value
      let value = await model?.transcribe(samples, language: code) ?? ""
      guard let self else { return }
      guard current == generation else { return }
      if !value.isEmpty {
        transcript = prefix + value
      } else {
        failure = String(localized: "Couldn’t transcribe this recording.")
      }
      complete()
    }
  }

  private func complete() {
    work?.cancel()
    work = nil
    resetPass()
    busy = false
  }

  func retry(as code: String) {
    guard !busy, !isListening, !captured.isEmpty else { return }
    busy = true
    beginPass(code)
    finishPass(code)
  }

  func cancel() {
    endCapture()
    generation = UUID()
    detectorWork?.cancel()
    detectorWork = nil
    complete()
    firstVoice = nil
    lastVoice = 0
    choices = []
    language = nil
    captured = []
    transcript = ""
    failure = nil
  }
}
