#if os(iOS)
  import MetalKit
  import SwiftUI

  /// The one graphics queue of the pictures that belong to a single page.
  @MainActor final class Easel {
    static let shared = Easel()
    let device: any MTLDevice
    let queue: any MTLCommandQueue
    let depth: any MTLDepthStencilState
    private var pipelines: [String: any MTLRenderPipelineState] = [:]
    private var libraries: [String: any MTLLibrary] = [:]

    private init?() {
      let test = MTLDepthStencilDescriptor()
      test.depthCompareFunction = .less
      test.isDepthWriteEnabled = true
      guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue(),
        let depth = device.makeDepthStencilState(descriptor: test)
      else { return nil }
      (self.device, self.queue, self.depth) = (device, queue, depth)
    }

    /// Compiled when a picture first needs it, as the shader of the scenes.
    func pipeline(_ name: String, in source: String, hasDepth: Bool) -> (
      any MTLRenderPipelineState
    )? {
      if let known = pipelines[name] { return known }
      do {
        let library = try libraries[source] ?? device.makeLibrary(source: source, options: nil)
        libraries[source] = library
        let program = MTLRenderPipelineDescriptor()
        program.vertexFunction = library.makeFunction(name: name + "_vertex")
        program.fragmentFunction = library.makeFunction(name: name + "_fragment")
        let color = program.colorAttachments[0]!
        color.pixelFormat = .bgra8Unorm
        // The colors come multiplied by their alpha.
        color.isBlendingEnabled = true
        color.sourceRGBBlendFactor = .one
        color.sourceAlphaBlendFactor = .one
        color.destinationRGBBlendFactor = .oneMinusSourceAlpha
        color.destinationAlphaBlendFactor = .oneMinusSourceAlpha
        if hasDepth { program.depthAttachmentPixelFormat = .depth32Float }
        let made = try device.makeRenderPipelineState(descriptor: program)
        pipelines[name] = made
        return made
      } catch {
        assertionFailure("\(error)")
        return nil
      }
    }
  }

  /// A picture on a canvas of its own. It draws only while something in it moves, so an open page
  /// costs nothing.
  @MainActor class Painting: NSObject, MTKViewDelegate {
    /// Tells when it comes on screen. Before that the system hands out no frames.
    private final class Canvas: MTKView {
      var onArrival: () -> Void = {}
      override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil { onArrival() } else { isPaused = true }
      }
    }
    let view: MTKView
    private var last = 0.0
    var isDark: Bool { view.traitCollection.userInterfaceStyle == .dark }

    init(hasDepth: Bool) {
      let canvas = Canvas(frame: .zero, device: Easel.shared?.device)
      view = canvas
      super.init()
      view.colorPixelFormat = .bgra8Unorm
      if hasDepth { view.depthStencilPixelFormat = .depth32Float }
      view.clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
      view.isOpaque = false
      view.backgroundColor = .clear
      view.isUserInteractionEnabled = false
      view.isAccessibilityElement = false
      view.preferredFramesPerSecond = 60
      view.isPaused = true
      view.delegate = self
      canvas.onArrival = { [weak self] in self?.wake() }
    }

    /// Moves everything on by some seconds. Returns whether it has to go on.
    func move(_ seconds: Double, isCalm: Bool) -> Bool { false }
    func paint(_ encoder: any MTLRenderCommandEncoder, page: CGSize, scale: CGFloat) {}

    func wake() {
      guard view.window != nil, view.isPaused else { return }
      last = CACurrentMediaTime()
      view.isPaused = false
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) { wake() }

    func draw(in view: MTKView) {
      let now = CACurrentMediaTime()
      let seconds = min(0.1, max(0.001, now - last))
      last = now
      if !move(seconds, isCalm: UIAccessibility.isReduceMotionEnabled) { view.isPaused = true }
      guard view.bounds.width > 0, view.bounds.height > 0,
        let target = view.currentRenderPassDescriptor, let drawable = view.currentDrawable,
        let commands = Easel.shared?.queue.makeCommandBuffer(),
        let encoder = commands.makeRenderCommandEncoder(descriptor: target)
      else { return }
      paint(
        encoder, page: view.bounds.size, scale: view.drawableSize.width / view.bounds.width)
      encoder.endEncoding()
      commands.present(drawable)
      commands.commit()
    }
  }

  extension ScenePalette {
    static func of(dark: Bool) -> ScenePalette { dark ? .dark : .light }
    /// From `deep` to `glow`, as the shaders read them.
    var vectors: [SIMD4<Float>] {
      [deep, mid, pale, ember, glow].map { hex in
        func part(_ shift: UInt32) -> Float { Float((hex >> shift) & 0xFF) / 255 }
        return [part(16), part(8), part(0), 1]
      }
    }
  }

  /// A value on its way to another.
  struct Glide {
    var now: Double
    var to: Double
    init(_ value: Double = 0) { (now, to) = (value, value) }
    /// Returns whether it still moves. `share` is the part of the way that it takes now.
    mutating func move(_ share: Double, close: Double) -> Bool {
      if abs(to - now) <= close {
        now = to
        return false
      }
      now += (to - now) * share
      return true
    }
  }
#endif
