#if os(iOS)
  import AVFoundation
  import SwiftUI
  import TupaTokens
  import VisionKit

  /// The camera, looking for the QR code of a signed-in device.
  struct CodeScanner: View {
    let onFound: (PairingLink) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var allowed: Bool?
    @State private var foreign = false
    @State private var broken = false

    static var supported: Bool { DataScannerViewController.isSupported }

    var body: some View {
      ZStack {
        Color.black.ignoresSafeArea()
        if allowed == true, !broken {
          Camera(
            onText: { text in
              guard let link = try? PairingLink(text) else {
                foreign = true
                return false
              }
              onFound(link)
              return true
            },
            onFailure: { broken = true }
          )
          .ignoresSafeArea()
        }
        VStack(spacing: TupaTokens.Space.sm) {
          Spacer()
          Text(message)
            .font(tupaFont(16, .medium, relativeTo: .callout))
            .multilineTextAlignment(.center)
            .foregroundStyle(.white)
            .contentTransition(.opacity)
          if allowed == false, let settings = URL(string: UIApplication.openSettingsURLString) {
            Link(destination: settings) { Text(accountText("Open Settings")) }
              .font(tupaFont(16, .semibold, relativeTo: .callout))
              .foregroundStyle(.white)
              .frame(minHeight: TupaTokens.Size.touch)
          }
          Button { dismiss() } label: { Text(accountText("Cancel")) }
            .font(tupaFont(17, .medium, relativeTo: .body))
            .foregroundStyle(.white)
            .padding(.horizontal, 28)
            .frame(minHeight: TupaTokens.Size.control)
            .background(.ultraThinMaterial, in: .capsule)
        }
        .padding(TupaTokens.Space.lg)
        .environment(\.colorScheme, .dark)
      }
      .task { allowed = await AVCaptureDevice.requestAccess(for: .video) }
      .animation(TupaTokens.Motion.lead, value: foreign)
    }

    private var message: LocalizedStringResource {
      if allowed == false { return accountText("Allow the camera in Settings to scan a code.") }
      if broken { return accountText("The camera is not available. Sign in with your password.") }
      return foreign
        ? accountText("This is not a Tupa sign-in code.")
        : accountText("On a signed-in computer, open Tupa and choose Show the code.")
    }
  }

  private struct Camera: UIViewControllerRepresentable {
    /// Returns whether the text was the code, which ends the scan.
    let onText: (String) -> Bool
    let onFailure: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onText: onText, onFailure: onFailure) }

    func makeUIViewController(context: Context) -> DataScannerViewController {
      let scanner = DataScannerViewController(
        recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
      scanner.delegate = context.coordinator
      return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
      guard !context.coordinator.finished, !scanner.isScanning else { return }
      do {
        try scanner.startScanning()
      } catch {
        context.coordinator.fail()
      }
    }

    static func dismantleUIViewController(
      _ scanner: DataScannerViewController, coordinator: Coordinator
    ) { scanner.stopScanning() }

    @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
      private let onText: (String) -> Bool
      private(set) var finished = false
      private let onFailure: () -> Void

      init(onText: @escaping (String) -> Bool, onFailure: @escaping () -> Void) {
        self.onText = onText
        self.onFailure = onFailure
      }

      /// Reports after the current view update, which must not change state.
      func fail() {
        guard !finished else { return }
        finished = true
        Task { onFailure() }
      }

      func dataScanner(
        _ scanner: DataScannerViewController,
        becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable
      ) { fail() }

      func dataScanner(
        _ scanner: DataScannerViewController, didAdd added: [RecognizedItem],
        allItems: [RecognizedItem]
      ) {
        for case .barcode(let barcode) in added where !finished {
          guard let text = barcode.payloadStringValue, onText(text) else { continue }
          finished = true
          scanner.stopScanning()
          UINotificationFeedbackGenerator().notificationOccurred(.success)
        }
      }
    }
  }
#endif
