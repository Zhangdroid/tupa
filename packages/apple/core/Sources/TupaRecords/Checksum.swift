import Foundation

#if canImport(CryptoKit)
  import CryptoKit

  /// The name of a file on the server.
  public func sha256(_ data: Data) -> String {
    SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
  }
#else
  /// The same for tests on Linux, which has no CryptoKit.
  public func sha256(_ data: Data) -> String {
    func fraction(_ root: Double) -> UInt32 { UInt32((root - root.rounded(.down)) * 4_294_967_296) }
    let primes = (2..<312).filter { n in !(2..<n).contains { n.isMultiple(of: $0) } }
    // The constants need more digits of a cube root than a Double has, so they are corrected once.
    let k = primes.map { p -> UInt32 in
      var root = Float80(p).squareRoot().squareRoot()
      for _ in 0..<80 { root -= (root * root * root - Float80(p)) / (3 * root * root) }
      return UInt32((root - root.rounded(.down)) * 4_294_967_296)
    }
    var h = primes.prefix(8).map { fraction(Double($0).squareRoot()) }
    var bytes = [UInt8](data) + [0x80]
    while bytes.count % 64 != 56 { bytes.append(0) }
    for i in (0..<8).reversed() { bytes.append(UInt8(truncatingIfNeeded: (data.count * 8) >> (i * 8))) }
    func turn(_ x: UInt32, _ n: UInt32) -> UInt32 { x >> n | x << (32 - n) }
    for start in stride(from: 0, to: bytes.count, by: 64) {
      var w = (0..<16).map { i in
        (0..<4).reduce(UInt32(0)) { $0 << 8 | UInt32(bytes[start + i * 4 + $1]) }
      }
      for i in 16..<64 {
        let (a, b) = (w[i - 15], w[i - 2])
        w.append(
          w[i - 16] &+ (turn(a, 7) ^ turn(a, 18) ^ a >> 3) &+ w[i - 7]
            &+ (turn(b, 17) ^ turn(b, 19) ^ b >> 10))
      }
      var v = h
      for i in 0..<64 {
        let e = v[4]
        let one = v[7] &+ (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) &+ (e & v[5] ^ ~e & v[6])
        let t = one &+ k[i] &+ w[i]
        let a = v[0]
        let two = (turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) &+ (a & v[1] ^ a & v[2] ^ v[1] & v[2])
        v = [t &+ two, a, v[1], v[2], v[3] &+ t, e, v[5], v[6]]
      }
      h = zip(h, v).map { $0 &+ $1 }
    }
    return h.map { String(format: "%08x", $0) }.joined()
  }
#endif
