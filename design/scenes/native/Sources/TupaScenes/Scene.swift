import CScenes
import Foundation

/// The order is that of `design/scenes/src/names.ts`.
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
    case .bridge: Camera(yaw: -0.5, pitch: 0.17, distance: 4.4, lift: 0, zoom: 0.92)
    case .mountain: Camera(yaw: 0.16, pitch: 0.15, distance: 4.4, lift: -0.12, zoom: 0.96)
    case .coast: Camera(yaw: 0.2, pitch: 0.13, distance: 4.4, lift: -0.05, zoom: 0.98)
    case .city: Camera(yaw: -0.14, pitch: 0.24, distance: 4.4, lift: -0.26, zoom: 1)
    }
  }
}

/// Cool tones run from `deep` to `pale`. Light runs from `ember` to `glow`.
public struct ScenePalette: Sendable {
  struct Colors: Sendable {
    let deep: UInt32
    let mid: UInt32
    let pale: UInt32
    let ember: UInt32
    let glow: UInt32
  }
  let light: Colors
  let dark: Colors

  /// Night blue with orange light. Trip uses this one.
  public static let dusk = ScenePalette(
    light: Colors(deep: 0x101C33, mid: 0x3A63D8, pale: 0xA9C0F6, ember: 0xF0682F, glow: 0xFFF1D6),
    dark: Colors(deep: 0x0C1530, mid: 0x3D68E2, pale: 0xB7CBFB, ember: 0xF2703A, glow: 0xFFF1D6))
  /// The deep green of the Tupa icon with lamp light.
  public static let forest = ScenePalette(
    light: Colors(deep: 0x0C1715, mid: 0x2B6459, pale: 0xA5C8B8, ember: 0xE58A3C, glow: 0xFFF1D6),
    dark: Colors(deep: 0x0B1F1B, mid: 0x357A6D, pale: 0xB4D8C8, ember: 0xEB9647, glow: 0xFFF1D6))
}

/// Pushes grains away from a point, in points of the canvas.
struct Push {
  var center: CGPoint
  var radius: CGFloat
  var strength: CGFloat
}
