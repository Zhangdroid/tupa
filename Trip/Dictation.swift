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

@MainActor final class Dictation: ObservableObject {
  @Published private(set) var isListening = false
  @Published private(set) var busy = false
  @Published private(set) var transcript = ""
  @Published private(set) var language: String?
  @Published private(set) var choices: [String] = []
  @Published var failure: String?
  private var recorder: AVAudioRecorder?
  private var work: Task<Void, Never>?
  private var recognition: SFSpeechRecognitionTask?
  private var recognizer: SFSpeechRecognizer?
  private var generation = UUID()
  private var audioURL: URL?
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
  private var model: SpokenLanguage?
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
      failure = "Allow microphone access in Settings to dictate."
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
      let url = FileManager.default.temporaryDirectory.appendingPathComponent(
        "tupa-dictation-\(token).wav")
      audioURL = url
      let input = try AVAudioRecorder(
        url: url,
        settings: [
          AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000, AVNumberOfChannelsKey: 1,
          AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false,
          AVLinearPCMIsBigEndianKey: false,
        ])
      input.isMeteringEnabled = true
      guard input.record(forDuration: 45) else { throw CocoaError(.fileWriteUnknown) }
      _ = Self.prepareDetector()
      recorder = input
      isListening = true
      busy = false
      work = Task { [weak self] in
        var peak: Float = -100
        var quiet = 0
        while !Task.isCancelled && input.isRecording {
          try? await Task.sleep(for: .milliseconds(100))
          input.updateMeters()
          let volume = input.averagePower(forChannel: 0)
          peak = max(peak, volume)
          quiet = volume < max(-49, peak - 25) ? quiet + 1 : 0
          if peak > -43 && quiet >= 10 { break }
        }
        if !Task.isCancelled && self?.generation == token { self?.stop() }
      }
    } catch {
      cancel()
      failure = "Couldn’t start the microphone. Please try again."
    }
  }

  func stop() {
    guard isListening, let url = audioURL else { return }
    work?.cancel()
    recorder?.stop()
    recorder = nil
    isListening = false
    Task { [generation] in await RecordingSession.shared.finish(generation) }
    do {
      let file = try AVAudioFile(forReading: url)
      guard file.length > 1800,
        let buffer = AVAudioPCMBuffer(
          pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length))
      else { throw CocoaError(.fileReadCorruptFile) }
      try file.read(into: buffer)
      guard let data = buffer.floatChannelData?[0] else { throw CocoaError(.fileReadCorruptFile) }
      captured = Array(UnsafeBufferPointer(start: data, count: Int(buffer.frameLength)))
      guard captured.contains(where: { abs($0) > 0.004 }) else {
        throw CocoaError(.fileReadCorruptFile)
      }
      recognize()
    } catch {
      cancel()
      failure = "No speech detected. Try again."
    }
  }

  func recognize(as override: String? = nil) {
    guard let url = audioURL, !captured.isEmpty else { return }
    work?.cancel()
    recognition?.cancel()
    generation = UUID()
    let token = generation
    busy = true
    let samples = captured
    let preferences =
      Locale.preferredLanguages + UITextInputMode.activeInputModes.compactMap(\.primaryLanguage)
    let preferred = Set(
      preferences.compactMap { Locale(identifier: $0).language.languageCode?.identifier })
    work = Task { [weak self] in
      guard let self else { return }
      let loaded = await Self.prepareDetector()?.value
      guard token == generation else { return }
      model = loaded
      if override == nil {
        let detected = await model?.identify(samples, preferred: preferred) ?? []
        guard token == generation else { return }
        choices = detected
      }
      guard let code = override ?? choices.first else {
        complete()
        failure = "Language not recognized. Please try again."
        return
      }
      language = code
      let locale = Self.locale(code, preferences)
      if speechAllowed, let recognizer = SFSpeechRecognizer(locale: locale),
        recognizer.supportsOnDeviceRecognition
      {
        self.recognizer = recognizer
        let request = SFSpeechURLRecognitionRequest(url: url)
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = true
        request.contextualStrings = hints
        recognition = recognizer.recognitionTask(with: request) { [weak self] result, error in
          let value = result?.bestTranscription.formattedString ?? ""
          let finished = result?.isFinal == true
          Task { @MainActor in
            guard let self, self.generation == token, self.busy else { return }
            if !value.isEmpty { self.transcript = self.prefix + value }
            if finished && !value.isEmpty {
              self.complete()
            } else if error != nil || finished {
              self.fallback(code, token)
            }
          }
        }
        try? await Task.sleep(for: .seconds(10))
        if !Task.isCancelled && token == generation && busy { fallback(code, token) }
      } else {
        fallback(code, token)
      }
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
    recognition?.cancel()
    recognition = nil
    recognizer = nil
    let samples = captured
    work = Task { [weak self] in
      guard let self else { return }
      let value = await model?.transcribe(samples, language: code) ?? ""
      guard current == generation else { return }
      if !value.isEmpty {
        transcript = prefix + value
      } else {
        failure = "Couldn’t transcribe this recording."
      }
      complete()
    }
  }

  private func complete() {
    work?.cancel()
    work = nil
    busy = false
    model = nil
    recognition?.cancel()
    recognition = nil
    recognizer = nil
    if let url = audioURL {
      try? FileManager.default.removeItem(at: url)
      audioURL = nil
    }
  }

  func retry(as code: String) {
    guard !busy, !isListening, !captured.isEmpty else { return }
    // Keep only PCM in memory after the first pass. Apple accepts a temporary file.
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(
      "tupa-dictation-\(UUID()).caf")
    do {
      try writeSamples(url)
      audioURL = url
      recognize(as: code)
    } catch {
      try? FileManager.default.removeItem(at: url)
      failure = "Couldn’t replay this recording."
    }
  }
  private func writeSamples(_ url: URL) throws {
    let format = AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1)!
    let buffer = AVAudioPCMBuffer(
      pcmFormat: format, frameCapacity: AVAudioFrameCount(captured.count))!
    buffer.frameLength = buffer.frameCapacity
    buffer.floatChannelData![0].update(from: captured, count: captured.count)
    let file = try AVAudioFile(forWriting: url, settings: format.settings)
    try file.write(from: buffer)
  }

  func cancel() {
    let previous = generation
    generation = UUID()
    work?.cancel()
    work = nil
    recognition?.cancel()
    recognition = nil
    recognizer = nil
    recorder?.stop()
    recorder = nil
    if audioURL != nil {
      Task { await RecordingSession.shared.finish(previous) }
    }
    isListening = false
    busy = false
    choices = []
    language = nil
    model = nil
    captured = []
    transcript = ""
    failure = nil
    if let url = audioURL {
      try? FileManager.default.removeItem(at: url)
      audioURL = nil
    }
  }
}
