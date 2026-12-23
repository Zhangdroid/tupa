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

    private var company: [String: String] { ["company": offer.company] }

    var body: some View {
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          Text(t("assistant.agree.intro", company))
          VStack(alignment: .leading, spacing: 12) {
            ForEach(["questions", "records", "lines"], id: \.self) { name in
              HStack(alignment: .firstTextBaseline, spacing: 12) {
                Circle().fill(.muted).frame(width: 5, height: 5).alignmentGuide(.firstTextBaseline) {
                  $0[.bottom] + 4
                }
                .accessibilityHidden(true)
                Text(t("assistant.agree.what.\(name)"))
              }
            }
          }
          VStack(alignment: .leading, spacing: 0) {
            Text(t("assistant.agree.later")).foregroundStyle(.muted)
            if let page = URL(string: offer.terms) {
              Link(t("assistant.agree.terms", company), destination: page)
                .fontWeight(.semibold).frame(minHeight: 44)
            }
          }
          .font(tupaFont(15, relativeTo: .subheadline))
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: 640, alignment: .leading).frame(maxWidth: .infinity)
        .padding(.horizontal, 24).padding(.vertical, 12)
      }
      .safeAreaInset(edge: .bottom, spacing: 0) {
        VStack(spacing: 4) {
          if let problem {
            Text(problem).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.danger)
              .fixedSize(horizontal: false, vertical: true)
          }
          Button(t("assistant.agree.yes"), action: agree)
            .buttonStyle(PrimaryButton()).disabled(sending)
          Button(t("assistant.agree.no"), action: onLater).buttonStyle(QuietButton())
        }
        .frame(maxWidth: 640).frame(maxWidth: .infinity)
        .padding(.horizontal, 24).padding(.bottom, 8)
      }
      .sensoryFeedback(.success, trigger: agreed)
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
