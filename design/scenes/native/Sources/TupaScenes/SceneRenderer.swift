#if canImport(MetalKit)
  import CScenes
  import MetalKit
  import simd

  /// The one grain size. See `GRAIN` in `renderer.ts`.
  private let grainSize: Float = 1.15
  private let grainCount = 1024 * 512

  struct SceneView {
    var from: SceneName
    var to: SceneName
    /// 0 shows `from`, 1 shows `to`.
    var morph: Float
    /// 0 is scattered in space, 1 is gathered.
    var gathered: Float
    var angle: Float
    var time: Float
    var dark: Bool
    /// Draws every nth grain, larger. For slow devices and small sizes.
    var stride: Int32
    var place: CGRect
    /// Holds text, so grains stay out of it.
    var quiet: CGRect?
    /// The height of the ground, from the top of the page. No grain lies below it.
    var ground: CGFloat?
    /// Moves grains aside, for example around a finger.
    var field: Field
  }

  /// The grains of one scene, on the GPU. The buffers never change once they are filled.
  struct Cloud: @unchecked Sendable {
    let position: any MTLBuffer
    let look: any MTLBuffer

    /// Takes a while, so call it away from the main thread.
    init?(_ scene: SceneName, device: any MTLDevice) {
      let length = grainCount * MemoryLayout<SIMD4<Float>>.stride
      guard let position = device.makeBuffer(length: length, options: .storageModeShared),
        let look = device.makeBuffer(length: length, options: .storageModeShared)
      else { return nil }
      tupa_scene_cloud(
        scene.rawValue, Int32(grainCount),
        position.contents().assumingMemoryBound(to: Float.self),
        look.contents().assumingMemoryBound(to: Float.self))
      self.position = position
      self.look = look
    }
  }

  /// The layout of `Uniforms` in the shader.
  private struct Uniforms {
    typealias Four = SIMD4<Float>
    var view = Four()
    var frame = Four()
    var place = Four()
    var quiet = Four()
    var deep = Four()
    var mid = Four()
    var pale = Four()
    var ember = Four()
    var glow = Four()
    var page = SIMD2<Float>()
    var morph: Float = 0
    var time: Float = 0
    var gathered: Float = 0
    var wide: Float = 0
    var scale: Float = 0
    var grain = grainSize
    var parting: Float = 0
    var ground: Float = 0
    var columns = Int32(Field.columns)
    var rows = Int32(Field.rows)
  }

  /// Draws one scene, or a point between two, as grains of light.
  @MainActor final class SceneRenderer {
    let device: any MTLDevice
    private let queue: any MTLCommandQueue
    /// How long the graphics chip took for a recent frame, in seconds.
    private(set) var cost = 0.0
    private let pipeline: any MTLRenderPipelineState
    private let depth: any MTLDepthStencilState
    private var clouds: [SceneName: Cloud] = [:]
    /// Bound while nothing moves grains aside.
    private let still: (any MTLBuffer)?

    init?() {
      guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue()
      else { return nil }
      self.device = device
      self.queue = queue
      still = Field().buffer(device)
      do {
        let library = try device.makeLibrary(source: shaderSource, options: nil)
        let program = MTLRenderPipelineDescriptor()
        program.vertexFunction = library.makeFunction(name: "grain_vertex")
        program.fragmentFunction = library.makeFunction(name: "grain_fragment")
        program.colorAttachments[0].pixelFormat = .bgra8Unorm
        // The colors come multiplied by their alpha.
        program.colorAttachments[0].isBlendingEnabled = true
        program.colorAttachments[0].sourceRGBBlendFactor = .one
        program.colorAttachments[0].sourceAlphaBlendFactor = .one
        program.colorAttachments[0].destinationRGBBlendFactor = .oneMinusSourceAlpha
        program.colorAttachments[0].destinationAlphaBlendFactor = .oneMinusSourceAlpha
        program.depthAttachmentPixelFormat = .depth32Float
        pipeline = try device.makeRenderPipelineState(descriptor: program)
      } catch {
        assertionFailure("\(error)")
        return nil
      }
      let test = MTLDepthStencilDescriptor()
      test.depthCompareFunction = .less
      test.isDepthWriteEnabled = true
      guard let depth = device.makeDepthStencilState(descriptor: test) else { return nil }
      self.depth = depth
    }

    func add(_ cloud: Cloud, for scene: SceneName) { clouds[scene] = cloud }
    func has(_ scene: SceneName) -> Bool { clouds[scene] != nil }

    func draw(_ scene: SceneView, in view: MTKView) {
      guard let a = clouds[scene.from], let b = clouds[scene.to],
        view.bounds.width > 0, view.bounds.height > 0,
        let target = view.currentRenderPassDescriptor, let drawable = view.currentDrawable,
        let commands = queue.makeCommandBuffer(),
        let encoder = commands.makeRenderCommandEncoder(descriptor: target)
      else { return }
      // Without a place there is nothing to show, but the last picture still has to go.
      if scene.place.width > 0, scene.place.height > 0 {
        var uniforms = uniforms(scene, page: view.bounds.size, scale: view.drawableSize.width / view.bounds.width)
        encoder.setRenderPipelineState(pipeline)
        encoder.setDepthStencilState(depth)
        encoder.setVertexBytes(&uniforms, length: MemoryLayout<Uniforms>.stride, index: 0)
        for (index, buffer) in [a.position, b.position, a.look, b.look].enumerated() {
          encoder.setVertexBuffer(buffer, offset: 0, index: index + 2)
        }
        // The GPU may still read the grid of the last frame, so each frame gets its own.
        encoder.setVertexBuffer(
          scene.field.isBusy ? scene.field.buffer(device) : still, offset: 0, index: 6)
        for (stride, base) in [(3 * scene.stride, Float(1)), (scene.stride, 0)] {
          var pass = (stride, base)
          encoder.setVertexBytes(&pass, length: 8, index: 1)
          encoder.setFragmentBytes(&pass, length: 8, index: 1)
          encoder.drawPrimitives(
            type: .point, vertexStart: 0, vertexCount: grainCount / Int(stride))
        }
      }
      encoder.endEncoding()
      commands.addCompletedHandler { [weak self] done in
        let cost = done.gpuEndTime - done.gpuStartTime
        Task { @MainActor in self?.cost = cost }
      }
      commands.present(drawable)
      commands.commit()
    }

    private func uniforms(_ scene: SceneView, page: CGSize, scale: CGFloat) -> Uniforms {
      let morph = scene.from == scene.to ? 0 : min(1, max(0, scene.morph))
      let camera = SceneName.Camera.mix(
        scene.from.camera, scene.to.camera, morph * morph * (3 - 2 * morph))
      let place = scene.place
      // Fit the scene into the shorter side.
      let aspect = Float(place.width / place.height)
      let fit = aspect < 1.08 ? 1 : 1.08 / aspect
      let zoom = 2.8 * camera.zoom * min(1, 0.9 + 0.1 * aspect) * fit

      var u = Uniforms()
      u.view = [
        camera.yaw + scene.angle + 0.45 * sin(morph * .pi), camera.pitch, camera.distance,
        camera.lift,
      ]
      u.frame = [zoom, zoom * aspect, 0, 0]
      u.place = [
        Float(place.midX / page.width * 2 - 1), Float(1 - place.midY / page.height * 2),
        Float(place.width / page.width), Float(place.height / page.height),
      ]
      if let quiet = scene.quiet {
        u.quiet = [
          Float(quiet.minX), Float(quiet.minY), Float(quiet.width), Float(quiet.height),
        ]
      }
      let colors = scene.dark ? ScenePalette.dark : ScenePalette.light
      u.deep = rgb(colors.deep)
      u.mid = rgb(colors.mid)
      u.pale = rgb(colors.pale)
      u.ember = rgb(colors.ember)
      u.glow = rgb(colors.glow)
      u.parting = scene.field.isBusy ? scene.field.reach : 0
      u.ground = scene.ground.map { Float($0) } ?? 1e6
      u.page = [Float(page.width), Float(page.height)]
      u.morph = morph
      u.time = scene.time
      u.gathered = scene.gathered
      u.wide = min(2.2, max(0.35, Float(place.width) * fit / 390))
      u.scale = Float(scale)
      return u
    }

    private func rgb(_ hex: UInt32) -> SIMD4<Float> {
      func part(_ shift: UInt32) -> Float { Float((hex >> shift) & 0xFF) / 255 }
      return [part(16), part(8), part(0), 1]
    }
  }
#endif
