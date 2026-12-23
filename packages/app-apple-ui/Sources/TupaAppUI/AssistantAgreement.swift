#if os(iOS)
  import SwiftUI
  import TupaAssistant
  import TupaMessages
  import TupaTokens
  import TupaUI

  /// Asked once, before anything goes to the company that runs the model of the server. Its name and
  /// what it receives stand here and not behind a link, because this is what people agree to.
  struct AgreementPage: View {
    let t: Messages
    let offer: AssistantOffer
    let onAgreed: () -> Void
    /// Nothing is saved, so the question comes again when they come back.
    let onLater: () -> Void
    @Environment(Assistant.self) private var assistant: Assistant?
    @State private var sending = false
    @State private var problem: String?
    @State private var agreed = 0
    @Environment(\.dynamicTypeSize) private var textSize
    @ScaledMetric private var dot: CGFloat = 5

    private var company: [String: String] { ["company": offer.company] }

    var body: some View {
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          Text(t("assistant.agree.intro", company))
          VStack(alignment: .leading, spacing: 12) {
            ForEach(["questions", "records", "lines"], id: \.self) { name in
              HStack(alignment: .firstTextBaseline, spacing: 12) {
                Circle().fill(.muted).frame(width: dot, height: dot).alignmentGuide(.firstTextBaseline) {
                  $0[.bottom] + dot * 0.8
                }
                .accessibilityHidden(true)
                Text(t("assistant.agree.what.\(name)"))
              }
            }
          }
          VStack(alignment: .leading, spacing: 0) {
            Text(t("assistant.agree.later")).foregroundStyle(.muted)
            if let page = URL(string: offer.terms) {
              // A link centers its lines unless the text itself says otherwise.
              Link(destination: page) {
                Text(t("assistant.agree.terms", company)).multilineTextAlignment(.leading)
              }
              .fontWeight(.semibold).frame(minHeight: 44)
            }
          }
          .font(tupaFont(15, relativeTo: .subheadline))
          // Very large text needs the whole height, so there the answers follow the words.
          if textSize.isAccessibilitySize { answers }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: 640, alignment: .leading).frame(maxWidth: .infinity)
        .padding(.horizontal, 24).padding(.vertical, 12)
      }
      .safeAreaBar(edge: .bottom, spacing: 0) {
        if !textSize.isAccessibilitySize {
          answers.frame(maxWidth: 640).frame(maxWidth: .infinity)
            .padding(.horizontal, 24).padding(.bottom, 8)
        }
      }
      .scrollEdgeEffectStyle(.soft, for: .bottom)
      .sensoryFeedback(.success, trigger: agreed)
    }

    private var answers: some View {
      VStack(spacing: 4) {
        if let problem {
          Text(problem).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.danger)
            .fixedSize(horizontal: false, vertical: true)
        }
        Button(t("assistant.agree.yes"), action: agree)
          .buttonStyle(PrimaryButton()).disabled(sending)
        Button(t("assistant.agree.no"), action: onLater).buttonStyle(QuietButton())
      }
    }

    private func agree() {
      sending = true
      Task {
        do {
          try await assistant?.agree(true, host: offer.host)
          agreed += 1
          onAgreed()
        } catch {
          problem = t(
            error is AssistantRefusal ? "assistant.failures.failed" : "assistant.offline")
        }
        sending = false
      }
    }
  }

  /// The same page in a sheet of its own, from the settings.
  struct AgreementSheet: View {
    let t: Messages
    let offer: AssistantOffer
    @Environment(\.dismiss) private var dismiss
    var body: some View {
      GlassSheet(
        t("assistant.agree.title", ["company": offer.company]), close: t("common.close")
      ) {
        AgreementPage(t: t, offer: offer, onAgreed: { dismiss() }, onLater: { dismiss() })
      }
    }
  }
#endif
