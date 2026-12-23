import Foundation
import TupaRecords

#if canImport(FoundationModels)
  import FoundationModels

  /// The model of Apple Intelligence. Nil on a device without it, or while it is turned off.
  public func deviceModel() -> Understanding.Device? {
    guard SystemLanguageModel.default.isAvailable else { return nil }
    return { question in
      // Examples stand in the instructions, because the model takes a turn of its own as a promise.
      let examples = try question.examples.map {
        "Sentence: \($0.text)\nForm: \(try text(of: $0.value, like: question.schema))"
      }
      let session = LanguageModelSession(
        instructions: ([question.instructions, "Examples:"] + examples).joined(separator: "\n\n"))
      let answer = try await session.respond(
        to: "Sentence: \(question.text)", schema: try generation(question.schema),
        options: GenerationOptions(samplingMode: .greedy))
      return withNulls(
        try JSONDecoder().decode(Payload.self, from: Data(answer.content.jsonString.utf8)),
        like: question.schema)
    }
  }

  private struct UnknownSchema: Error {}

  private func generation(_ schema: JSON) throws -> GenerationSchema {
    guard let properties = schema["properties"]?.object, let order = schema["required"]?.array else {
      throw UnknownSchema()
    }
    let fields = try order.compactMap(\.string).map { name in
      guard let source = properties[name] else { throw UnknownSchema() }
      let types = source["type"]?.array?.compactMap(\.string) ?? []
      return DynamicGenerationSchema.Property(
        name: name, schema: try part(name, source), isOptional: types.contains("null"))
    }
    return try GenerationSchema(
      root: DynamicGenerationSchema(name: "Answer", properties: fields), dependencies: [])
  }

  private func part(_ name: String, _ source: JSON) throws -> DynamicGenerationSchema {
    if let choices = source["enum"]?.array?.compactMap(\.string) {
      return DynamicGenerationSchema(name: name, anyOf: choices)
    }
    switch source["type"]?.string ?? source["type"]?.array?.first?.string {
    case "string": return DynamicGenerationSchema(type: String.self)
    case "integer": return DynamicGenerationSchema(type: Int.self)
    case "number": return DynamicGenerationSchema(type: Double.self)
    case "boolean": return DynamicGenerationSchema(type: Bool.self)
    case "array":
      guard let items = source["items"] else { throw UnknownSchema() }
      return DynamicGenerationSchema(arrayOf: try part(name + "Item", items))
    default: throw UnknownSchema()
    }
  }
#else
  public func deviceModel() -> Understanding.Device? { nil }
#endif

/// The model of the iPhone writes the word "null" into most fields that should be empty.
func withNulls(_ answer: Payload, like schema: JSON) -> Payload {
  Dictionary(
    uniqueKeysWithValues: answer.map { name, value in
      let types = schema["properties"]?[name]?["type"]?.array ?? []
      return (name, value == "null" && types.contains("null") ? .null : value)
    })
}

/// The answer of an example with its fields in the order of the schema. A dictionary has none.
func text(of value: Payload, like schema: JSON) throws -> String {
  let encoder = JSONEncoder()
  encoder.outputFormatting = .withoutEscapingSlashes
  let order = schema["required"]?.array?.compactMap(\.string) ?? value.keys.sorted()
  let fields = try order.compactMap { name in
    try value[name].map {
      "\"\(name)\":" + String(decoding: try encoder.encode([$0]).dropFirst().dropLast(), as: UTF8.self)
    }
  }
  return "{" + fields.joined(separator: ",") + "}"
}
