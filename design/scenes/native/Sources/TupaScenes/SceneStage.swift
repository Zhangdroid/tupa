#if os(iOS)
  import MetalKit
  import SwiftUI

  /// Keeps one canvas showing a scene. `show` morphs to another one. `scrub` follows a finger between
  /// two scenes. The canvas fills the page, and `place` says where on it the scene stands.
  @MainActor public final class SceneStage: NSObject {
    /// An untouched picture comes to rest after this long, to save battery.
    private static let restAfter = 20.0

    let canvas: MTKView
    private let renderer: SceneRenderer?
    private var from: SceneName
    private var to: SceneName
    private var morph = 0.0
    private var speed = 0.0
    private var target = 0.0
    private var held = false
    private var queued: SceneName?
    /// Asked for, but not loaded yet. The picture before it goes on moving until then.
    private var awaited: SceneName?
    private var gathered = 0.0
    private var angle = 0.0
    private var angleTarget = 0.0
    private var time = 0.0
    private var restAt = 0.0
    private var touchedAt = 0.0
    private var last = 0.0
    private var loading: Set<SceneName> = []
    private var parting = Field()
    private var flight: (from: CGRect, quiet: CGRect?, start: Double)?
    private var place = CGRect.zero
    private var shown = CGRect.zero
    private var shownQuiet: CGRect?
    private var stride: Int32 = 1
    private var slow = 0

    public init(_ scene: SceneName) {
      (from, to) = (scene, scene)
      renderer = SceneRenderer()
      canvas = MTKView(frame: .zero, device: renderer?.device)
      super.init()
      canvas.colorPixelFormat = .bgra8Unorm
      canvas.depthStencilPixelFormat = .depth32Float
      canvas.clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
      canvas.isOpaque = false
      canvas.backgroundColor = .clear
      canvas.isUserInteractionEnabled = false
      canvas.isAccessibilityElement = false
      canvas.preferredFramesPerSecond = 60
      canvas.isPaused = true
      canvas.delegate = self
      need(scene)
    }

    /// The part of the page that holds text. Grains keep out of it.
    public var quiet: CGRect? { didSet { if quiet != oldValue { wake() } } }

    /// The height of the line that the scene stands on. No grain lies below it.
    public var ground: CGFloat? { didSet { if ground != oldValue { wake() } } }

    /// Set it while nobody can see the canvas. The system hands out no new frames for an invisible
    /// one, so drawing would hold up the whole app for a second at a time.
    public var isHidden = false {
      didSet {
        guard isHidden != oldValue else { return }
        if isHidden { canvas.isPaused = true } else { wake() }
      }
    }

    private func need(_ scene: SceneName) {
      guard let renderer, !renderer.has(scene), loading.insert(scene).inserted else { return }
      let device = renderer.device
      Task {
        let cloud = await Task.detached(priority: .userInitiated) {
          Cloud(scene, device: device)
        }.value
        if let cloud { renderer.add(cloud, for: scene) }
        loading.remove(scene)
        if cloud != nil, awaited == scene { show(scene) }
        wake()
      }
    }

    /// Loads a scene that is likely to come next.
    public func prepare(_ scene: SceneName) { need(scene) }

    public func show(_ scene: SceneName) {
      need(scene)
      queued = nil
      let current = target == 1 ? to : from
      let waits = renderer.map { !$0.has(scene) && $0.has(current) } ?? false
      awaited = waits ? scene : nil
      if waits || scene == current { return wake() }
      if morph == 0 {
        (to, target) = (scene, 1)
      } else if morph == 1 {
        (from, to, morph, target) = (to, scene, 0, 1)
      } else if scene == from || scene == to {
        // Turn back halfway instead of finishing first.
        target = scene == to ? 1 : 0
      } else {
        queued = scene
      }
      wake()
    }

    /// Shows a point between two scenes. End with `release`.
    public func scrub(_ from: SceneName, _ to: SceneName, _ morph: Double) {
      need(from)
      need(to)
      held = true
      (queued, awaited) = (nil, nil)
      (self.from, self.to, self.morph, speed) = (from, to, min(1, max(0, morph)), 0)
      wake()
    }
    public func release(forward: Bool, speed: Double = 0) {
      held = false
      (target, self.speed) = (forward ? 1 : 0, speed)
      wake()
    }

    /// Turns the scene a little, for example with a finger.
    public func turn(_ angle: Double) {
      angleTarget = angle
      wake()
    }

    /// Grains near this point of the page move aside.
    public func part(at point: CGPoint, pressed: Bool = false) {
      if UIAccessibility.isReduceMotionEnabled { return }
      parting.move(to: point, pressed: pressed)
      wake()
    }
    public func unpart() {
      parting.leave()
      wake()
    }

    /// Moves the scene to a part of the page. It flies there, or follows at once while scrolling.
    public func move(to place: CGRect, flying: Bool) {
      if place == self.place { return }
      if flying, shown.width > 0, !UIAccessibility.isReduceMotionEnabled {
        flight = (shown, shownQuiet, CACurrentMediaTime())
      }
      self.place = place
      wake()
    }

    public func wake() {
      touchedAt = CACurrentMediaTime()
      restAt = touchedAt + Self.restAfter
      if isHidden { return }
      if canvas.isPaused {
        last = CACurrentMediaTime()
        canvas.isPaused = false
      }
    }

    private func settle(_ dt: Double) {
      if held { return }
      if UIAccessibility.isReduceMotionEnabled {
        (morph, speed) = (target, 0)
      } else {
        // A waiting scene hurries the current morph along.
        let w = queued == nil ? 4.6 : 9
        for _ in 0..<4 {
          speed += (w * w * (target - morph) - 2 * w * speed) * dt / 4
          morph += speed * dt / 4
        }
        if abs(target - morph) < 0.001, abs(speed) < 0.01 { (morph, speed) = (target, 0) }
      }
      if let queued, morph == target { show(queued) }
    }

    /// Where the scene and the text stand now. Both fly together, so the text never cuts into a scene
    /// that is still on its way.
    private func current(_ now: Double) -> (place: CGRect, quiet: CGRect?) {
      guard let flight else { return (place, quiet) }
      let progress = min(1, (now - flight.start) / 0.62)
      if progress == 1 { self.flight = nil }
      let t = 1 - pow(1 - progress, 4)
      func mix(_ from: CGRect, _ to: CGRect) -> CGRect {
        func part(_ key: KeyPath<CGRect, CGFloat>) -> CGFloat {
          from[keyPath: key] * (1 - t) + to[keyPath: key] * t
        }
        return CGRect(
          x: part(\.minX), y: part(\.minY), width: part(\.width), height: part(\.height))
      }
      return (mix(flight.from, place), quiet.map { mix(flight.quiet ?? $0, $0) })
    }

    /// Fewer, larger grains when the graphics chip cannot keep up for a while. Rare on current phones.
    /// Late frames alone say nothing: in Low Power Mode the screen shows only 30 a second.
    private func judge(_ elapsed: Double) {
      if gathered < 1 || elapsed > 0.4 { return }
      let behind = elapsed > 0.027 && (renderer?.cost ?? 0) > 0.016
      slow = behind ? slow + 1 : max(0, slow - 2)
      if slow > 40, stride < 4 { (stride, slow) = (stride * 2, 0) }
    }
  }

  extension SceneStage: MTKViewDelegate {
    public func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) { wake() }

    public func draw(in view: MTKView) {
      guard let renderer else { return canvas.isPaused = true }
      let now = CACurrentMediaTime()
      let elapsed = now - last
      let dt = min(0.1, max(0.001, elapsed))
      last = now
      let still = UIAccessibility.isReduceMotionEnabled
      let ready = renderer.has(from) && renderer.has(to)
      if ready {
        judge(elapsed)
        settle(dt)
        gathered = still ? 1 : min(1, gathered + dt / 1.7)
        // Slow down before stopping, so the rest is not noticed.
        if !still { time += dt * min(1, max(0, (restAt - now) / 3)) }
        angle += (angleTarget - angle) * min(1, dt * 6)
      }
      (shown, shownQuiet) = current(now)
      parting.step(dt, page: view.bounds.size, radius: Float(min(70, max(36, shown.width * 0.13))))
      renderer.draw(
        SceneView(
          from: from, to: to, morph: Float(morph), gathered: Float(gathered),
          angle: Float(angle + (still ? 0 : sin(time * 0.42) * 0.05)), time: Float(time),
          dark: view.traitCollection.userInterfaceStyle == .dark, stride: stride,
          place: shown, quiet: shownQuiet, ground: ground, field: parting), in: view)
      let moving = morph != target || abs(angle - angleTarget) > 0.002 || flight != nil
      if !ready || (!moving && !parting.isBusy && gathered == 1 && (still || now > restAt)) {
        canvas.isPaused = true
      }
      // Half the frames are enough for the slow drift, once nobody has touched it for a while.
      let busy = !ready || moving || parting.isBusy || gathered < 1 || now < touchedAt + 2.5
      let frames = busy ? 60 : 30
      if canvas.preferredFramesPerSecond != frames { canvas.preferredFramesPerSecond = frames }
    }
  }

  /// The page-wide canvas of a stage. Put it behind everything else, once for each app.
  public struct SceneCanvas: UIViewRepresentable {
    let stage: SceneStage
    @Environment(\.colorScheme) private var scheme
    public init(_ stage: SceneStage) { self.stage = stage }
    public func makeUIView(context: Context) -> MTKView { stage.canvas }
    public func updateUIView(_ view: MTKView, context: Context) {
      _ = scheme
      stage.wake()
    }
  }
#endif
