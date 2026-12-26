import Foundation
import Testing

@testable import TupaRecords

@Suite struct MiddleTests {
  @Test func aPointBecomesTheMiddle() {
    #expect(PicturePart(around: 0.5, 0.5).rect == CGRect(x: 0, y: 0, width: 1, height: 1))
    let part = PicturePart(around: 0.7, 0.25).rect
    #expect(abs(part.midX - 0.7) < 0.001 && abs(part.width - 0.6) < 0.001)
    #expect(abs(part.minY) < 0.001 && abs(part.height - 0.5) < 0.001)
    // A corner leaves at least two fifths of each side.
    #expect(abs(PicturePart(around: 0, 1).rect.width - 0.4) < 0.001)
  }

  @Test func aWindowIsFullOfThePicture() {
    let part = PicturePart(around: 0.7, 0.5)
    for window in [CGSize(width: 60, height: 120), CGSize(width: 204, height: 120)] {
      let place = part.place(of: CGSize(width: 400, height: 300), in: window)
      #expect(abs(place.minX + 0.7 * place.width - window.width / 2) < 0.001)
      #expect(place.minX <= 0.001 && place.maxX >= window.width - 0.001)
      #expect(place.minY <= 0.001 && place.maxY >= window.height - 0.001)
    }
  }
}
