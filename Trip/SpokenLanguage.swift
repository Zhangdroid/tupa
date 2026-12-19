import Foundation
import whisper

/// The model is local. Serializing access keeps decoder state private to each pass.
actor SpokenLanguage {
  private let model: OpaquePointer?
  init(path: String) {
    var settings = whisper_context_default_params()
    // Avoid competing with the map and glass compositor for Metal resources.
    settings.use_gpu = false
    model = whisper_init_from_file_with_params(path, settings)
  }
  deinit { if let model { whisper_free(model) } }

  func identify(_ samples: [Float], preferred: Set<String>) -> [String] {
    guard let model, !samples.isEmpty, !Task.isCancelled else { return [] }
    let count = min(16000 * 15, samples.count)
    guard whisper_pcm_to_mel(model, samples, Int32(count), 3) == 0 else { return [] }
    var scores = [Float](repeating: 0, count: Int(whisper_lang_max_id()) + 1)
    guard whisper_lang_auto_detect(model, 0, 3, &scores) >= 0 else { return [] }
    let short = count < 16000 * 3 && (scores.max() ?? 0) < 0.6
    var ranks: [(String, Float)] = []
    for index in scores.indices {
      let code = String(cString: whisper_lang_str(Int32(index)))
      let bias: Float = short && preferred.contains(code) ? 3 : 1
      ranks.append((code, scores[index] * bias))
    }
    return ranks.sorted { $0.1 > $1.1 }.prefix(4).map { $0.0 }
  }

  func transcribe(_ samples: [Float], language: String) -> String {
    guard let model, !samples.isEmpty, !Task.isCancelled else { return "" }
    var options = whisper_full_default_params(WHISPER_SAMPLING_GREEDY)
    options.n_threads = 3
    options.print_progress = false
    options.print_realtime = false
    options.print_timestamps = false
    options.no_timestamps = true
    options.no_context = true
    options.temperature_inc = 0
    options.greedy.best_of = 1
    return language.withCString { lang in
      options.language = lang
      guard whisper_full(model, options, samples, Int32(samples.count)) == 0 else { return "" }
      var text = ""
      for i in 0..<whisper_full_n_segments(model) {
        if let part = whisper_full_get_segment_text(model, i) { text += String(cString: part) }
      }
      return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
  }
}
