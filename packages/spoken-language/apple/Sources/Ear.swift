#if canImport(CoreML)
  import CoreML

  /// Tells which language a voice speaks. The model runs on this device.
  public actor Ear {
    public static let shared = Ear()
    private var model: MLModel?
    private var resting: Task<Void, Never>?

    /// Loads the model ahead.
    public func warm() { _ = try? loaded() }

    /// Nothing, if the model cannot run.
    public func decide(_ parts: [[Float]], usual: Set<Spoken>) -> Decision? {
      guard !parts.isEmpty, let model = try? loaded() else { return nil }
      let scores = parts.compactMap { try? Self.scores($0, model) }
      return scores.isEmpty ? nil : TupaSpoken.decide(scores, usual: usual)
    }

    private func loaded() throws -> MLModel {
      // Its memory goes back when nobody has spoken for a while.
      resting?.cancel()
      resting = Task {
        try? await Task.sleep(for: .seconds(90))
        if !Task.isCancelled { model = nil }
      }
      if let model { return model }
      guard let url = Bundle.module.url(forResource: "SpokenLanguage", withExtension: "mlmodelc")
      else { throw CocoaError(.fileNoSuchFile) }
      let settings = MLModelConfiguration()
      // The other processors draw the map and the glass at the same time.
      settings.computeUnits = .cpuOnly
      let model = try MLModel(contentsOf: url, configuration: settings)
      self.model = model
      return model
    }

    private static func scores(_ sound: [Float], _ model: MLModel) throws -> [Double] {
      let input = MLShapedArray(scalars: sound, shape: [1, sound.count])
      let answer = try model.prediction(
        from: MLDictionaryFeatureProvider(dictionary: ["sound": MLMultiArray(input)]))
      guard let scores = answer.featureValue(for: "scores")?.multiArrayValue else {
        throw CocoaError(.coderValueNotFound)
      }
      return (0..<scores.count).map { scores[$0].doubleValue }
    }
  }
#endif
