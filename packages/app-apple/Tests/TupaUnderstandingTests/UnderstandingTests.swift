import Foundation
import Testing
import TupaRecords

@testable import TupaUnderstanding

@MainActor struct UnderstandingTests {
  private actor Server {
    var asked: [String] = []
    var reader: String
    init(_ reader: String) { self.reader = reader }
    func say(_ reader: String) { self.reader = reader }
    var agreed = true
    func takeBack() { agreed = false }
    func answer(_ path: String, _ method: String) throws -> Data {
      asked.append(method)
      if reader.isEmpty { throw URLError(.notConnectedToInternet) }
      if path == "assistant" {
        return Data((agreed ? #"{"server":{"agreedAt":"2026-12-23"}}"# : #"{"server":{}}"#).utf8)
      }
      return Data((method == "GET" ? #"{"reader":\#(reader)}"# : #"{"value":{"day":2},"by":"person"}"#).utf8)
    }
  }
  private let question = Question(
    text: "Dinner on day two", instructions: "Say which day.",
    schema: ["type": "object", "properties": ["day": ["type": "integer"]], "required": ["day"]],
    examples: [])
  private func open(_ reader: String, device: Bool) -> (Understanding, Server) {
    let server = Server(reader)
    let model: Understanding.Device = { _ in ["day": 1] }
    let understanding = Understanding(
      { path, method, _ in try await server.answer(path, method) }, device: device ? model : nil)
    return (understanding, server)
  }
  private let own = #"{"by":"person","model":"m","host":"api.example.com"}"#
  private let small = #"{"by":"server","model":"m","host":"cloudflare.com"}"#

  @Test func theModelOfThePersonComesFirst() async {
    let (understanding, _) = open(own, device: true)
    // Until the server answers, the device does it.
    #expect(understanding.reader == .device)
    await understanding.update()
    #expect(understanding.reader == .person(host: "api.example.com"))
    #expect(await understanding.read(question) == ["day": 2])
  }

  @Test func theDeviceKeepsTheWordsToItself() async {
    let (understanding, server) = open(small, device: true)
    await understanding.update()
    #expect(understanding.reader == .device)
    #expect(await understanding.read(question) == ["day": 1])
    #expect(await server.asked == ["GET"])
  }

  @Test func theServerHelpsADeviceWithoutAModel() async {
    let (understanding, server) = open("null", device: false)
    await understanding.update()
    #expect(understanding.reader == nil)
    #expect(await understanding.read(question) == nil)
    await server.say(small)
    await understanding.update()
    #expect(understanding.reader == .server(host: "cloudflare.com"))
    #expect(await understanding.read(question) == ["day": 2])
    // Offline, the last answer stays and nothing can be read.
    await server.say("")
    await understanding.update()
    #expect(understanding.reader == .server(host: "cloudflare.com"))
    #expect(await understanding.read(question) == nil)
  }

  @Test func nothingGoesToAnotherCompanyWithoutAYes() async {
    let (understanding, server) = open(small, device: false)
    await server.takeBack()
    await understanding.update()
    #expect(understanding.reader == nil)
    #expect(await understanding.read(question) == nil)
    #expect(await server.asked == ["GET", "GET"])
  }

  @Test func samplesStayOnTheDevice() async {
    let understanding = Understanding(device: { _ in ["day": 1] })
    await understanding.update()
    #expect(await understanding.read(question) == ["day": 1])
    #expect(await Understanding(device: nil).read(question) == nil)
  }

  @Test func aWordForNothingIsNothing() {
    let schema: JSON = [
      "properties": ["place": ["type": ["string", "null"]], "title": ["type": "string"]]
    ]
    #expect(
      withNulls(["place": "null", "title": "null"], like: schema)
        == ["place": .null, "title": "null"])
  }

  @Test func examplesFollowTheOrderOfTheSchema() throws {
    let schema: JSON = ["required": ["b", "a", "c"]]
    #expect(try text(of: ["a": 1, "b": .null, "c": "x/y"], like: schema) == #"{"b":null,"a":1,"c":"x/y"}"#)
  }
}
