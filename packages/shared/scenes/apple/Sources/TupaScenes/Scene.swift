import CScenes
import Foundation

/// The order is that of `packages/shared/scenes/src/names.ts`.
public enum SceneName: Int32, CaseIterable, Sendable {
  case arch, tower, bridge, mountain, coast, city

  struct Camera {
    let yaw: Float
    let pitch: Float
    let distance: Float
    let lift: Float
    let zoom: Float
    static func mix(_ a: Camera, _ b: Camera, _ t: Float) -> Camera {
      func mix(_ key: KeyPath<Camera, Float>) -> Float { a[keyPath: key] * (1 - t) + b[keyPath: key] * t }
      return Camera(
        yaw: mix(\.yaw), pitch: mix(\.pitch), distance: mix(\.distance), lift: mix(\.lift),
        zoom: mix(\.zoom))
    }
  }
  var camera: Camera {
    switch self {
    case .arch: Camera(yaw: -0.2, pitch: 0.03, distance: 4.3, lift: -0.12, zoom: 1)
    case .tower: Camera(yaw: 0.56, pitch: 0.2, distance: 4.5, lift: -0.14, zoom: 1.02)
    case .bridge: Camera(yaw: -0.38, pitch: 0.17, distance: 4.4, lift: -0.06, zoom: 0.92)
    case .mountain: Camera(yaw: 0.16, pitch: 0.15, distance: 4.4, lift: -0.12, zoom: 0.96)
    case .coast: Camera(yaw: 0.2, pitch: 0.13, distance: 4.4, lift: -0.05, zoom: 0.98)
    case .city: Camera(yaw: -0.14, pitch: 0.2, distance: 4.4, lift: -0.26, zoom: 1)
    }
  }
}

/// The only colors of the scenes, in every app. Keep them equal to `palettes.ts`. Cool tones run from
/// `deep` to `pale`. Light runs from `ember` to `glow`.
struct ScenePalette: Sendable {
  let deep: UInt32
  let mid: UInt32
  let pale: UInt32
  let ember: UInt32
  let glow: UInt32

  static let light = ScenePalette(
    deep: 0x10252A, mid: 0x2F6C61, pale: 0xCBDCC6, ember: 0xE58A3C, glow: 0xFFF1D6)
  static let dark = ScenePalette(
    deep: 0x122A2E, mid: 0x2F6D62, pale: 0xB9D2C2, ember: 0xEB9647, glow: 0xFFF1D6)
}
