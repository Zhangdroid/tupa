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

    static var supported: Bool { DataScannerViewController.isSupported }

    var body: some View {
      ZStack {
        Color.black.ignoresSafeArea()
        if allowed == true {
          Camera { text in
            guard let link = try? PairingLink(text) else {
              foreign = true
              return false
            }
            onFound(link)
            return true
          }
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
      return foreign
        ? accountText("This is not a Tupa sign-in code.")
        : accountText("On a signed-in computer, open Tupa and choose Show the code.")
    }
  }

  private struct Camera: UIViewControllerRepresentable {
    /// Returns whether the text was the code, which ends the scan.
    let onText: (String) -> Bool

    func makeCoordinator() -> Coordinator { Coordinator(onText: onText) }

    func makeUIViewController(context: Context) -> DataScannerViewController {
      let scanner = DataScannerViewController(
        recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
      scanner.delegate = context.coordinator
      return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
      if !context.coordinator.finished, !scanner.isScanning { try? scanner.startScanning() }
    }

    static func dismantleUIViewController(
      _ scanner: DataScannerViewController, coordinator: Coordinator
    ) { scanner.stopScanning() }

    @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
      private let onText: (String) -> Bool
      private(set) var finished = false
      init(onText: @escaping (String) -> Bool) { self.onText = onText }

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
