#if os(iOS)
  import AVFoundation
  import Speech
  import SwiftUI
  import TupaMessages
  import TupaSpoken

  /// Turns speech into text on this device, or not at all, and finds out by itself which language
  /// someone speaks. Where no language of theirs can be recognized without sending the voice away,
  /// `able` is false and there is no button. The keyboard has its own.
  ///
  /// It guesses the language, and a small model checks the guess while they speak. If another one is
  /// spoken, a new recognizer gets everything from the beginning, which takes less than a second.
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
    /// Everything heard since it started. It begins anew when the language turns out to be another.
    public private(set) var text = ""
    /// The language that is heard.
    public private(set) var spoken: Spoken
    public let able: Bool

    /// What this person reads or types, the likeliest first.
    private let locales: [Locale]
    private var usual: Set<Spoken> { Set(locales.compactMap(Self.spoken)) }
    /// Someone chose the language by hand.
    private var fixed = false
    private let engine = AVAudioEngine()
    private var tapped = false
    private var said = Said()
    private var hearing: Task<Void, Never>?
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    /// What the current recognizer heard. It shows once the language is clear.
    private var heard = ""
    private var settled = false
    /// Answers of an earlier round or recognizer come late and must not change this one.
    private var round = 0
    private var pass = 0

    /// What someone spoke last is the best guess for the next time.
    private static let key = "tupa.spoken"

    public init(locale: Locale) {
      let locales =
        [locale]
        + (Locale.preferredLanguages
        + UITextInputMode.activeInputModes.compactMap(\.primaryLanguage))
        .map { Locale(identifier: $0) }
      self.locales = locales
      let last = UserDefaults.standard.string(forKey: Self.key).flatMap(Spoken.init)
      let likely = [last].compactMap { $0 } + locales.compactMap(Self.spoken)
      let known = likely.first { Self.recognizer($0, among: locales) != nil }
      spoken = known ?? .en
      able = known != nil
    }

    public func start() async {
      guard able, !isOn else { return }
      cancel()
      phase = Self.decided ? .listening : .asking
      let now = round
      guard await Self.allowed() else {
        if now == round { phase = .refused }
        return
      }
      // Someone may have stopped it or left while the system asked.
      guard now == round, isOn else { return }
      phase = .listening
      Task { await Ear.shared.warm() }
      do {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .measurement, options: .duckOthers)
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        let input = engine.inputNode.outputFormat(forBus: 0)
        // Without a microphone, as on some simulators, a tap would crash.
        guard input.sampleRate > 0, input.channelCount > 0,
          let (pieces, tap) = Self.tape(input)
        else { return end(.failed) }
        engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: input, block: tap)
        tapped = true
        engine.prepare()
        try engine.start()
        begin(spoken)
        hearing = Task { [weak self] in
          for await piece in pieces {
            guard let self, now == self.round else { return }
            self.hear(piece)
          }
        }
      } catch {
        return end(.failed)
      }
    }

    /// Someone says by hand which language they speak. What was already said is read again.
    public func choose(_ language: Spoken) {
      (fixed, settled) = (true, true)
      if isOn { begin(language) } else { spoken = language }
    }

    /// Keeps what was heard. The last words may still change for a moment.
    public func stop() {
      guard isOn else { return }
      guard phase == .listening, request != nil else { return cancel() }
      let now = round
      silence()
      phase = .idle
      Task {
        // All that was said counts more than its beginning.
        let decision = fixed ? nil : await Ear.shared.decide(said.whole, usual: usual)
        guard now == round else { return }
        if let decision, decision.language != spoken { begin(decision.language) }
        (settled, fixed) = (true, false)
        show()
        request?.endAudio()
      }
    }

    public func cancel() {
      round += 1
      drop()
      (text, said, settled) = ("", Said(), fixed)
      end(.idle)
    }

    private func hear(_ piece: [Float]) {
      said.hear(piece)
      if let request { Self.feed(piece, to: request) }
      guard !fixed, let due = said.due() else { return }
      let now = round
      Task {
        let decision = await Ear.shared.decide([due.sound], usual: usual)
        guard now == round, phase == .listening, !fixed else { return }
        if let decision, decision.sure >= due.least {
          settled = true
          if decision.language != spoken { begin(decision.language) }
        }
        show()
      }
    }

    /// Listens for a language, from the beginning of what was said.
    private func begin(_ language: Spoken) {
      guard let recognizer = Self.recognizer(language, among: locales) else { return }
      let changes = language != spoken
      drop()
      spoken = language
      self.recognizer = recognizer
      let request = SFSpeechAudioBufferRecognitionRequest()
      request.requiresOnDeviceRecognition = true
      request.shouldReportPartialResults = true
      request.taskHint = .dictation
      self.request = request
      pass += 1
      let now = pass
      task = Self.recognize(request, with: recognizer) { [weak self] heard, over in
        Task { @MainActor in self?.receive(heard, over: over, pass: now) }
      }
      Self.feed(said.sound, to: request)
      if changes { UserDefaults.standard.set(language.rawValue, forKey: Self.key) }
    }

    private func receive(_ heard: String?, over: Bool, pass: Int) {
      guard pass == self.pass else { return }
      if let heard, !heard.isEmpty {
        self.heard = heard
        show()
        if !settled { settleSoon() }
      }
      guard over else { return }
      drop()
      if phase == .listening { end(text.isEmpty ? .failed : .idle) }
    }

    private func show() {
      if settled, !heard.isEmpty { text = heard }
    }
    /// A slow model does not keep the text away.
    private func settleSoon() {
      let now = round
      Task {
        try? await Task.sleep(for: .seconds(1.2))
        guard now == round, !settled else { return }
        settled = true
        show()
      }
    }

    private func drop() {
      pass += 1
      task?.cancel()
      (task, request, recognizer, heard) = (nil, nil, nil, "")
    }
    private func silence() {
      hearing?.cancel()
      hearing = nil
      guard tapped else { return }
      tapped = false
      engine.stop()
      engine.inputNode.removeTap(onBus: 0)
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    private func end(_ phase: Phase) {
      silence()
      // The next time they may speak another language again.
      if isOn { fixed = false }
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

    private static func spoken(_ locale: Locale) -> Spoken? {
      locale.language.languageCode.flatMap { Spoken(rawValue: $0.identifier) }
    }
    /// A recognizer that works on this device, for the country of this person if there is one.
    private static func recognizer(_ language: Spoken, among locales: [Locale])
      -> SFSpeechRecognizer?
    {
      let own = locales.first { spoken($0) == language } ?? Locale(identifier: language.rawValue)
      return spokenLocale(own, among: Array(SFSpeechRecognizer.supportedLocales()))
        .flatMap { SFSpeechRecognizer(locale: $0) }
        .flatMap { $0.supportsOnDeviceRecognition ? $0 : nil }
    }

    // The blocks below run on threads of the system, so they are made outside of the main actor.
    /// The sound of the microphone in pieces at 16 kHz.
    private nonisolated static func tape(_ input: AVAudioFormat)
      -> (AsyncStream<[Float]>, AVAudioNodeTapBlock)?
    {
      guard let format, let converter = AVAudioConverter(from: input, to: format) else {
        return nil
      }
      let (pieces, sink) = AsyncStream<[Float]>.makeStream()
      return (
        pieces,
        { buffer, _ in
          let room = Double(buffer.frameLength) * format.sampleRate / input.sampleRate
          guard
            let piece = AVAudioPCMBuffer(
              pcmFormat: format, frameCapacity: AVAudioFrameCount(room.rounded(.up)) + 32)
          else { return }
          nonisolated(unsafe) var given: AVAudioPCMBuffer? = buffer
          converter.convert(to: piece, error: nil) { _, status in
            status.pointee = given == nil ? .noDataNow : .haveData
            defer { given = nil }
            return given
          }
          guard piece.frameLength > 0, let sound = piece.floatChannelData?[0] else { return }
          sink.yield(Array(UnsafeBufferPointer(start: sound, count: Int(piece.frameLength))))
        }
      )
    }
    private nonisolated static let format = AVAudioFormat(
      standardFormatWithSampleRate: Double(spokenRate), channels: 1)

    private nonisolated static func feed(
      _ sound: [Float], to request: SFSpeechAudioBufferRecognitionRequest
    ) {
      guard !sound.isEmpty, let format,
        let piece = AVAudioPCMBuffer(
          pcmFormat: format, frameCapacity: AVAudioFrameCount(sound.count))
      else { return }
      piece.frameLength = piece.frameCapacity
      piece.floatChannelData![0].update(from: sound, count: sound.count)
      request.append(piece)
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
