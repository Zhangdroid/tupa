import Testing
import TupaUploadFormats

@Test func bundledFormats() throws {
  let formats = try UploadFormats.load()
  #expect(formats["photo"]?["jpeg"] == "image/jpeg")
}
