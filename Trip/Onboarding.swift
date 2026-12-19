import PhotosUI
import SwiftUI
import UIKit

struct OnboardingView: View {
  @Binding var profile: Profile
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduce
  private enum Page: Int, CaseIterable {
    case welcome, example, profile
    var scene: String {
      switch self {
      case .welcome: "coast"
      case .example: "city"
      case .profile: "mountains"
      }
    }
    var code: String {
      switch self {
      case .welcome: "TUPA"
      case .example: "TYO"
      case .profile: ""
      }
    }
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
  private var sceneMotion: Animation? {
    reduce ? nil : .timingCurve(0.32, 0.02, 0.16, 1, duration: 0.96)
  }

  private var pageTransition: AnyTransition {
    guard !reduce else { return .identity }
    return .asymmetric(
      insertion: .opacity.combined(with: .offset(y: 18)).animation(
        .easeOut(duration: 0.46).delay(0.29)),
      removal: .opacity.combined(with: .offset(y: -10)).animation(.easeIn(duration: 0.23)))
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
        // Each new scene covers the previous one with a feathered leading
        // edge. Keeping stable identities lets a back tap reverse mid-flight.
        ZStack {
          ForEach(Page.allCases, id: \.self) { scene in
            let index = scene.rawValue
            let distance = max(-1, min(1, index - step))
            Landscape(
              scene: scene.scene, code: scene.code,
              scroll: 0, seed: 3.4, pageOffset: reduce ? 0 : CGFloat(distance),
              activePage: index == step
            )
            .mask(alignment: .leading) {
              let width = geo.size.width
              LinearGradient(
                stops: [
                  .init(color: .clear, location: 0),
                  .init(color: .white, location: 0.5),
                  .init(color: .white, location: 1),
                ], startPoint: .leading, endPoint: .trailing
              )
              .frame(width: width * 2)
              .offset(x: index <= step ? -width : width)
            }
          }
        }
        .animation(sceneMotion, value: step)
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
          ], startPoint: .top, endPoint: .bottom)
        if step == 0 {
          DepartureTrail().frame(height: min(geo.size.width * 0.38, geo.size.height * 0.19))
            .padding(.top, geo.size.height * 0.20)
            .transition(
              reduce
                ? .identity
                : .asymmetric(
                  insertion: .opacity.animation(.easeIn(duration: 0.45).delay(0.25)),
                  removal: .opacity.combined(with: .offset(x: 30, y: -8)).animation(
                    .easeIn(duration: 0.28))))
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
      if step > 0 {
        Button {
          move(-1)
        } label: {
          Image(systemName: "chevron.left").frame(width: 30, height: 30)
        }.buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel("Back")
      }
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
