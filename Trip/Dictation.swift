import AVFoundation
import Combine
import Foundation
import Speech

@MainActor
final class Dictation: ObservableObject {
  @Published private(set) var isListening = false
  @Published private(set) var transcript = ""
  private let recognizer = SFSpeechRecognizer()
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private let engine = AVAudioEngine()

  func start() async {
    guard !isListening, let recognizer, recognizer.isAvailable,
      recognizer.supportsOnDeviceRecognition
    else { return }
    let speech = await withCheckedContinuation { continuation in
      SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
    }
    guard speech == .authorized else { return }
    let audio = await withCheckedContinuation { continuation in
      AVAudioApplication.requestRecordPermission { continuation.resume(returning: $0) }
    }
    guard audio else { return }
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.record, mode: .measurement, options: .duckOthers)
      try session.setActive(true, options: .notifyOthersOnDeactivation)
      let req = SFSpeechAudioBufferRecognitionRequest()
      req.shouldReportPartialResults = true
      req.requiresOnDeviceRecognition = true
      request = req
      transcript = ""
      task = recognizer.recognitionTask(with: req) { [weak self] result, _ in
        Task { @MainActor in
          if let result { self?.transcript = result.bestTranscription.formattedString }
        }
      }
      let input = engine.inputNode
      input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) {
        buffer, _ in
        req.append(buffer)
      }
      engine.prepare()
      try engine.start()
      isListening = true
    } catch { stop() }
  }

  func stop() {
    guard request != nil else { return }
    if engine.isRunning { engine.stop() }
    engine.inputNode.removeTap(onBus: 0)
    request?.endAudio()
    task?.finish()
    request = nil
    task = nil
    isListening = false
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}
