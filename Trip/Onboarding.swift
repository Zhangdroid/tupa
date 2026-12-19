import PhotosUI
import SwiftUI
import UIKit

struct OnboardingView: View {
  @Binding var profile: Profile
  @Environment(\.dismiss) private var dismiss
  @ViewState private var step = 0
  @ViewState private var selection: PhotosPickerItem?
  @ViewState private var showingCamera = false
  private let faces = ["🐧", "🌿", "😊", "🐱", "🦊", "🐻", "🌸", "☀️", "🐨", "🦋", "🌈", "🐸"]

  var body: some View {
    NavigationStack {
      VStack(spacing: 28) {
        HStack(spacing: 6) {
          ForEach(0..<3) { i in
            Capsule().fill(i == step ? Color.accentColor : Color.secondary.opacity(0.25)).frame(
              width: i == step ? 28 : 8, height: 6)
          }
        }.accessibilityLabel("Step \(step + 1) of 3")
        Spacer()
        if step == 2 {
          Group {
            if let data = profile.photo, let image = UIImage(data: data) {
              Image(uiImage: image).resizable().scaledToFill()
            } else {
              Text(profile.emoji).font(.system(size: 76))
            }
          }
          .frame(width: 112, height: 112).clipShape(Circle())
          TextField("Your name", text: $profile.name).tupaField()
            .textContentType(.name)
          LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 6)) {
            ForEach(faces, id: \.self) { face in
              Button(face) {
                profile.emoji = face
                profile.photo = nil
              }
              .font(.title2).frame(minWidth: 44, minHeight: 44)
              .overlay(
                Circle().stroke(
                  profile.emoji == face && profile.photo == nil ? Color.accentColor : .clear,
                  lineWidth: 2))
            }
          }
          PhotosPicker(selection: $selection, matching: .images) {
            Label("Choose a photo", systemImage: "photo")
          }
          .onChange(of: selection) { _, item in
            Task { profile.photo = try? await item?.loadTransferable(type: Data.self) }
          }
          if UIImagePickerController.isSourceTypeAvailable(.camera) {
            Button {
              showingCamera = true
            } label: {
              Label("Take a photo", systemImage: "camera")
            }
          }
        } else {
          CoverView(trip: nil).frame(height: 210).clipShape(.rect(cornerRadius: 32))
            .overlay {
              Image(systemName: step == 0 ? "airplane" : "person.2.fill").font(
                .system(size: 52, weight: .light)
              ).foregroundStyle(.white).contentTransition(.symbolEffect(.replace))
            }
          Text(step == 0 ? "Welcome to Tupa" : "Plan together")
            .font(.largeTitle.weight(.semibold)).multilineTextAlignment(.center)
          Text(
            step == 0
              ? "A calm place for the details of your next trip."
              : "Keep plans and expenses offline. Share a copy when you choose. Claude and ChatGPT integrations are pending approval."
          )
          .font(.body).foregroundStyle(.secondary).multilineTextAlignment(.center)
        }
        Spacer()
        Button(step == 2 ? "Get started" : "Continue") {
          if step < 2 {
            withAnimation(.easeInOut) { step += 1 }
          } else {
            profile.name = profile.name.trimmingCharacters(in: .whitespacesAndNewlines)
            profile.onboarded = true
            dismiss()
          }
        }
        .buttonStyle(.glassProminent).controlSize(.large).frame(maxWidth: .infinity)
        .disabled(step == 2 && profile.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
      .padding(28)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          if profile.onboarded { Button("Close") { dismiss() } }
        }
      }
      .sheet(isPresented: $showingCamera) { CameraPicker { profile.photo = $0 } }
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
