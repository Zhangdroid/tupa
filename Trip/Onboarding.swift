import PhotosUI
import SwiftUI
import UIKit

struct OnboardingView: View {
  @Binding var profile: Profile
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduce
  private enum Page: Int, CaseIterable {
    case welcome, example, profile
  }
  @ViewState private var page = Page.welcome
  private var step: Int { page.rawValue }
  private func move(_ delta: Int) {
    guard let next = Page(rawValue: step + delta) else { return }
    withAnimation(motion) { page = next }
  }
  @ViewState private var selection: PhotosPickerItem?
  @ViewState private var showingCamera = false
  @ViewState private var draft: Profile
  @ViewState private var showSplit = false
  @ViewState private var appeared = false
  @ViewState private var loading = false
  @ViewState private var photoError = false
  private let faces = ["🐧", "🌿", "😊", "🐱", "🦊", "🐻", "🌸", "☀️", "🐨", "🦋", "🌈", "🐸"]

  init(profile: Binding<Profile>) {
    _profile = profile
    _draft = State(initialValue: profile.wrappedValue)
  }

  private var name: String { draft.name.trimmingCharacters(in: .whitespacesAndNewlines) }
  private var sceneMotion: Animation {
    reduce ? .linear(duration: 0.16) : .timingCurve(0.42, 0, 0.28, 1, duration: 1.16)
  }

  private var pageTransition: AnyTransition {
    guard !reduce else { return .opacity }
    return .asymmetric(
      insertion: .opacity.combined(with: .offset(y: 9)).animation(
        .easeOut(duration: 0.62).delay(0.44)),
      removal: .opacity.combined(with: .offset(y: -5)).animation(.easeInOut(duration: 0.34)))
  }

  private var motion: Animation? { reduce ? nil : .smooth(duration: 0.52) }

  var body: some View {
    GeometryReader { geo in
      VStack(spacing: 0) {
        header
        ScrollView {
          VStack(alignment: .leading, spacing: 18) {
            Spacer(minLength: 32)
            if step == 0 {
              headline("Where to next?")
              Text("Your itinerary, ideas and shared expenses, all in one place. Even offline.")
                .font(.custom("Tupa-Text", size: 19)).foregroundStyle(.white.opacity(0.81))
            } else if step == 1 {
              headline("A day in Tokyo")
              preview
              Text("Claude and ChatGPT integrations are awaiting approval.")
                .font(.footnote).foregroundStyle(.white.opacity(0.73))
            } else {
              passport
            }
          }
          .frame(
            maxWidth: .infinity, minHeight: max(0, geo.size.height - 174), alignment: .bottomLeading
          )
          .padding(.horizontal, 26)
          .padding(.bottom, 8)
          .id(step)
          .transition(pageTransition)
        }.scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
        footer
      }
      .opacity(appeared ? 1 : 0)
      .offset(y: appeared || reduce ? 0 : 12)
    }
    .background { backdrop.ignoresSafeArea() }
    .environment(\.colorScheme, .dark)
    .onAppear { withAnimation(motion) { appeared = true } }
    .sheet(isPresented: $showingCamera) {
      CameraPicker { if let photo = $0 { setPhoto(photo) } }
    }
    .task(id: selection) {
      guard let selection else { return }
      loading = true
      let result = try? await selection.loadTransferable(type: Data.self)
      guard !Task.isCancelled else { return }
      loading = false
      if let result { setPhoto(result) } else { photoError = true }
      self.selection = nil
    }
    .alert("Couldn’t open this photo", isPresented: $photoError) { Button("OK") {} }
  }

  private func setPhoto(_ data: Data) {
    guard let image = UIImage(data: data),
      let small = image.preparingThumbnail(of: CGSize(width: 512, height: 512)),
      let bytes = small.jpegData(compressionQuality: 0.86)
    else {
      photoError = true
      return
    }
    withAnimation(motion) { draft.photo = bytes }
  }

  private var backdrop: some View {
    GeometryReader { geo in
      ZStack(alignment: .top) {
        Color(red: 0.057, green: 0.067, blue: 0.116)
        JourneySkyline(position: CGFloat(step), reduce: reduce)
          .animation(reduce ? .linear(duration: 0.18) : .linear(duration: 1.35), value: page)
          .frame(height: min(geo.size.height, geo.size.width * 1.65))
          .mask(
            LinearGradient(
              stops: [.init(color: .white, location: 0.74), .init(color: .clear, location: 1)],
              startPoint: .top, endPoint: .bottom)
          )
        LinearGradient(
          stops: [
            .init(color: .black.opacity(0.32), location: 0),
            .init(color: .clear, location: 0.23),
            .init(color: .black.opacity(step == 0 ? 0.02 : 0.32), location: 0.46),
            .init(color: .black.opacity(0.18), location: 1),
          ], startPoint: .top, endPoint: .bottom
        )
        .animation(sceneMotion, value: page)
        if step == 0 {
          DepartureTrail().frame(height: min(geo.size.width * 0.38, geo.size.height * 0.19))
            .padding(.top, geo.size.height * 0.20)
            .transition(
              reduce
                ? .identity
                : .asymmetric(
                  insertion: .opacity.animation(.easeIn(duration: 0.45).delay(0.25)),
                  removal: .opacity.animation(.easeInOut(duration: 0.4))))
        }
      }.accessibilityHidden(true)
    }.ignoresSafeArea(.keyboard)
  }

  private var header: some View {
    HStack {
      Text("Tupa Trip").font(.custom("Tupa-Display", size: 23))
      Spacer()
      if profile.onboarded {
        Button {
          dismiss()
        } label: {
          Image(systemName: "xmark").frame(width: 30, height: 30)
        }
        .buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel("Close")
      }
    }.padding(.horizontal, 26).frame(height: 62)
  }

  private func headline(_ title: LocalizedStringKey) -> some View {
    Text(title).font(.custom("Tupa-Display", size: step == 0 ? 52 : 36))
      .tracking(-1.2).minimumScaleFactor(0.8).accessibilityAddTraits(.isHeader)
  }

  private var preview: some View {
    VStack(alignment: .leading, spacing: 16) {
      Picker("Preview", selection: $showSplit) {
        Text("Itinerary").tag(false)
        Text("Shared expenses").tag(true)
      }.pickerStyle(.segmented)
      HStack(spacing: 12) {
        Glyph("food", 32)
        VStack(alignment: .leading, spacing: 4) {
          Text("Dinner in Ueno").font(.custom("Tupa-Strong", size: 18))
          Text(showSplit ? "Split three ways" : "7:30 PM · Tokyo").font(.callout).foregroundStyle(
            .white.opacity(0.78))
        }
        Spacer(minLength: 0)
        if showSplit {
          Text("¥3,600 each").font(.custom("Tupa-Strong", size: 16))
        } else {
          TravelerStack(people: [
            Traveler(name: "Sam", emoji: "🦊"), Traveler(name: "Mia", emoji: "🐨"),
            Traveler(name: "Jo", emoji: "🌿"),
          ])
        }
      }.id(showSplit).transition(.opacity).accessibilityElement(children: .combine)
    }.padding(16).glassEffect(.regular, in: .rect(cornerRadius: 26))
      .animation(reduce ? nil : .smooth(duration: 0.32), value: showSplit)
  }

  private var passport: some View {
    VStack(alignment: .leading, spacing: 18) {
      PersonAvatar(name: draft.name, emoji: draft.emoji, photo: draft.photo, size: 86)
        .id(draft.photo == nil ? draft.emoji : "photo")
        .transition(reduce ? .identity : .scale(scale: 0.86).combined(with: .opacity))
      headline("Who’s traveling?")
      TextField("Your name", text: $draft.name).textContentType(.name)
        .font(.custom("Tupa-Strong", size: 21)).padding(.horizontal, 18).frame(minHeight: 56)
        .glassEffect(.regular, in: .rect(cornerRadius: 20)).tint(.white)
      LazyVGrid(
        columns: Array(repeating: GridItem(.flexible(minimum: 44), spacing: 0), count: 6),
        spacing: 8
      ) {
        ForEach(faces, id: \.self) { face in
          let chosen = draft.photo == nil && draft.emoji == face
          Button {
            withAnimation(motion) {
              draft.emoji = face
              draft.photo = nil
            }
          } label: {
            Text(face).font(.system(size: 26)).frame(width: 44, height: 44)
              .background(.white.opacity(chosen ? 0.22 : 0), in: .circle)
              .scaleEffect(chosen && !reduce ? 1.08 : 1)
          }.buttonStyle(.plain).accessibilityAddTraits(chosen ? .isSelected : []).disabled(loading)
        }
      }
      HStack {
        PhotosPicker(selection: $selection, matching: .images) {
          Label("Choose a photo", systemImage: "photo").frame(minHeight: 30)
        }
        if UIImagePickerController.isSourceTypeAvailable(.camera) {
          Button {
            showingCamera = true
          } label: {
            Image(systemName: "camera").frame(width: 30, height: 30)
          }
          .buttonBorderShape(.circle).accessibilityLabel("Take a photo")
        }
        if loading { ProgressView() }
      }.buttonStyle(.glass).disabled(loading)
    }
  }

  private var footer: some View {
    HStack(spacing: 14) {
      Button {
        move(-1)
      } label: {
        Image(systemName: "chevron.left").frame(width: 30, height: 30)
      }.buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel("Back")
        .opacity(step > 0 ? 1 : 0).allowsHitTesting(step > 0).accessibilityHidden(step == 0)
      HStack(spacing: 5) {
        ForEach(0..<3) { index in
          Capsule().fill(.white.opacity(step == index ? 1 : 0.32))
            .frame(width: step == index ? 23 : 6, height: 6)
        }
      }.accessibilityElement(children: .ignore).accessibilityLabel("Step \(step + 1) of 3")
      Spacer(minLength: 0)
      Button {
        if step < 2 {
          move(1)
        } else {
          guard !name.isEmpty, !loading else { return }
          let replaying = profile.onboarded
          draft.name = name
          draft.onboarded = true
          profile = draft
          if replaying { dismiss() }
        }
      } label: {
        HStack(spacing: 12) {
          Text(step == 2 ? "Let’s go" : "Continue").font(.custom("Tupa-Strong", size: 17))
          ActionLine("arrowRight", 20)
        }.foregroundStyle(.black).padding(.horizontal, 7).frame(minHeight: 36)
      }.buttonStyle(.glassProminent).tint(.white).controlSize(.large)
        .disabled(step == 2 && (name.isEmpty || loading))
    }.padding(.horizontal, 26).padding(.vertical, 16)
  }
}

// A continuous camera position drives every layer in both directions. The
// cloud silhouettes are shared across destinations, not swapped bitmaps.
private struct JourneySkyline: View, Animatable {
  var position: CGFloat
  let reduce: Bool
  var animatableData: CGFloat {
    get { position }
    set { position = newValue }
  }
  @ObservedObject private var tilt = Tilt.shared
  @ViewState private var owner = UUID()
  @Environment(\.scenePhase) private var phase

  private func ease(_ x: CGFloat, _ low: CGFloat, _ high: CGFloat) -> CGFloat {
    let t = min(1, max(0, (x - low) / (high - low)))
    return t * t * (3 - 2 * t)
  }

  private var daylight: CGFloat { ease(position, 0, 1) + ease(position, 1, 2) }

  private func shade(_ night: Int, _ dawn: Int, _ day: Int) -> Color {
    let a = daylight
    func channel(_ shift: Int) -> Double {
      let x = Double((night >> shift) & 255)
      let y = Double((dawn >> shift) & 255)
      let z = Double((day >> shift) & 255)
      return (x + (y - x) * min(1, a) + (z - y) * max(0, a - 1)) / 255
    }
    return Color(red: channel(16), green: channel(8), blue: channel(0))
  }

  var body: some View {
    GeometryReader { proxy in
      let w = proxy.size.width
      let h = proxy.size.height
      let motion = reduce ? CGPoint.zero : tilt.point
      ZStack(alignment: .topLeading) {
        LinearGradient(
          stops: [
            .init(color: shade(0x181434, 0x30315b, 0x24538b), location: 0),
            .init(color: shade(0x543569, 0x8b789c, 0x659bce), location: 0.39),
            .init(color: shade(0xe58b7f, 0xffc194, 0xffe6c4), location: 0.68),
            .init(color: shade(0x684266, 0x73536b, 0x445e77), location: 1),
          ], startPoint: .top, endPoint: .bottom)
        skyDetails(w, h)
        ForEach(0..<2, id: \.self) { index in
          lettering(index, w, h, motion)
        }
        ForEach(0..<3, id: \.self) { depth in
          ForEach(0..<3, id: \.self) { scene in
            terrain(scene, depth, w, h, motion)
          }
        }
      }.frame(width: w, height: h).clipped()
    }
    .onChange(of: !reduce && phase == .active, initial: true) { _, active in
      tilt.listen(owner, active: active)
    }
    .onDisappear { tilt.listen(owner, active: false) }
  }

  private func skyDetails(_ w: CGFloat, _ h: CGFloat) -> some View {
    let time = daylight
    let drift = reduce ? 0 : time
    return ZStack(alignment: .topLeading) {
      Canvas { ctx, size in
        for i in 1...40 {
          let x = CGFloat((i * 73) % 97) / 97 * size.width
          let y = CGFloat((i * i * 11) % 103) / 103 * size.height * 0.51
          let diameter = CGFloat(1 + i % 3) * 0.72
          ctx.fill(
            Path(ellipseIn: CGRect(x: x, y: y, width: diameter, height: diameter)),
            with: .color(.white.opacity(0.16 + Double(i % 4) * 0.07)))
        }
      }.opacity(1 - ease(position, 0.3, 1.65))
      Circle().fill(shade(0xf5cca4, 0xffdfa4, 0xfff8dc))
        .frame(width: w * 0.108, height: w * 0.108)
        .background { Circle().fill(.white.opacity(0.12)).scaleEffect(1.48) }
        .shadow(color: .orange.opacity(0.34), radius: 22)
        .position(x: w * (0.83 - drift * 0.055), y: h * (0.75 - drift * 0.19))
        .opacity(ease(position, 0.38, 0.95))
      ForEach(0..<3, id: \.self) { i in
        let widths: [CGFloat] = [0.39, 0.28, 0.32]
        let origins: [CGFloat] = [0.02, 0.69, 0.18]
        let speeds: [CGFloat] = [0.15, 0.105, 0.23]
        let altitudes: [CGFloat] = [0.28, 0.35, 0.46]
        let width = w * widths[i]
        JourneyCloud().fill(shade(0xebafa0, 0xffd1b4, 0xfffaf1))
          .frame(width: width, height: width * 0.17)
          .opacity(0.29 + CGFloat(i) * 0.045)
          .position(x: w * (origins[i] + speeds[i] * drift), y: h * (altitudes[i] - drift * 0.012))
      }
    }.frame(width: w, height: h)
  }

  // Type sinks behind the existing ridge first. The next name only rises
  // once the new skyline can mask its lower edge.
  private func lettering(_ index: Int, _ w: CGFloat, _ h: CGFloat, _ motion: CGPoint) -> some View {
    let d = abs(position - CGFloat(index))
    let sink = reduce ? 0 : ease(d, 0, 0.31)
    let size = min(w * 0.28, h * 0.28)
    let y = h * (index == 0 ? 0.625 : 0.56) - size * 0.14
    return Text(index == 0 ? "TUPA" : "TYO")
      .font(.custom("Tupa-Display", fixedSize: size)).tracking(-size * 0.04)
      .foregroundStyle(.black.opacity(0.3)).lineLimit(1)
      .frame(width: w * 0.9, height: size * 1.35, alignment: .leading)
      .offset(x: w * 0.05 + motion.x * 4, y: y - size * 0.675 + size * 0.82 * sink + motion.y * 4)
      .opacity(1 - ease(d, 0.12, 0.34))
  }

  private func terrain(_ index: Int, _ depth: Int, _ w: CGFloat, _ h: CGFloat, _ motion: CGPoint)
    -> some View
  {
    let scene = ["coast", "city", "mountains"][index]
    let plane = ["far", "middle", "land"][depth]
    let prefix = scene + (h / w < 0.88 ? "-wide-" : h / w < 1.42 ? "-hero-" : "-")
    let d = abs(position - CGFloat(index))
    let layer = CGFloat(depth)
    // Near objects leave first and arrive last. A long shared interval
    // leaves a band of low hills in front of the sky throughout the change.
    let descent = ease(d, 0.18 - layer * 0.075, 0.84 - layer * 0.075)
    let fall: CGFloat = index == 2 ? 0.57 : 0.40
    let offset = reduce ? 0 : h * fall * descent
    let opacity = reduce ? 1 - ease(d, 0, 1) : 1 - ease(descent, 0.52, 1)
    return Image(prefix + plane).resizable().scaledToFill()
      .frame(width: w, height: h)
      .background {
        if index == 0 && depth == 2 {
          Image(prefix + "beacon").resizable().scaledToFill()
            .frame(width: w, height: h).opacity(0.68 * (1 - ease(d, 0, 0.31)))
        }
      }
      .scaleEffect(1.17)
      .offset(x: motion.x * (3 + layer * 6), y: offset + motion.y * (3 + layer * 5))
      .opacity(opacity)
  }
}

private struct JourneyCloud: Shape {
  func path(in rect: CGRect) -> Path {
    func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: x * rect.width, y: (1 - y) * rect.height)
    }
    var path = Path()
    path.move(to: p(0, 0))
    path.addCurve(to: p(0.26, 0.5), control1: p(0.02, 0.55), control2: p(0.16, 0.6))
    path.addCurve(to: p(0.58, 0.7), control1: p(0.3, 1.05), control2: p(0.52, 1.1))
    path.addCurve(to: p(0.86, 0.45), control1: p(0.66, 0.95), control2: p(0.84, 0.85))
    path.addCurve(to: p(1, 0), control1: p(0.96, 0.45), control2: p(1, 0.2))
    path.closeSubpath()
    return path
  }
}

// Draw the dotted trail and the plane from the same quadratic, including its tangent.
private struct DepartureTrail: View {
  @Environment(\.accessibilityReduceMotion) private var reduce
  @ViewState private var arrived = false
  var body: some View {
    FlightPath(progress: arrived || reduce ? 1 : 0)
      .onAppear { withAnimation(reduce ? nil : .easeInOut(duration: 2.4)) { arrived = true } }
  }
}

private struct FlightPath: View, Animatable {
  var progress: CGFloat
  var animatableData: CGFloat {
    get { progress }
    set { progress = newValue }
  }
  var body: some View {
    GeometryReader { geo in
      let w = geo.size.width
      let h = geo.size.height
      let t = progress
      let point = CGPoint(x: w * (0.12 + 0.68 * t), y: h * (0.94 - 1.52 * t + 1.04 * t * t))
      Path { path in
        path.move(to: CGPoint(x: w * 0.12, y: h * 0.94))
        path.addQuadCurve(
          to: point, control: CGPoint(x: w * (0.12 + 0.34 * t), y: h * (0.94 - 0.76 * t)))
      }.stroke(
        .white.opacity(0.72), style: StrokeStyle(lineWidth: 1.7, lineCap: .round, dash: [2, 6]))
      Circle().fill(.white).frame(width: 7, height: 7).position(x: w * 0.12, y: h * 0.94)
      Image(systemName: "airplane").font(.system(size: 23)).foregroundStyle(.white)
        .rotationEffect(.radians(atan2(h * (2.08 * t - 1.52), w * 0.68)))
        .position(point)
    }
  }
}

struct CameraPicker: UIViewControllerRepresentable {
  var onImage: (Data?) -> Void
  @Environment(\.dismiss) private var dismiss
  func makeUIViewController(context: Context) -> UIImagePickerController {
    let picker = UIImagePickerController()
    picker.sourceType = .camera
    picker.delegate = context.coordinator
    return picker
  }
  func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
  func makeCoordinator() -> Coordinator { Coordinator(self) }
  final class Coordinator: NSObject, UINavigationControllerDelegate, UIImagePickerControllerDelegate
  {
    let parent: CameraPicker
    init(_ parent: CameraPicker) { self.parent = parent }
    func imagePickerController(
      _ picker: UIImagePickerController,
      didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
    ) {
      parent.onImage((info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.85))
      parent.dismiss()
    }
    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
  }
}
