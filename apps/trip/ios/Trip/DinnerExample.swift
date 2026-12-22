import SwiftUI
import TupaAppUI
import TupaTokens
import TupaUI

/// One dinner on the first pages, as a plan and as a cost, to try before there is any trip.
struct DinnerExample: View {
  @State private var showsCost = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      Segments(
        t("intro.example.title"), selection: $showsCost,
        items: [(false, t("intro.example.plan")), (true, t("intro.example.money"))])
      HStack(spacing: 12) {
        TupaIconView(.bowl).frame(width: 30, height: 30)
        VStack(alignment: .leading, spacing: 2) {
          Text(t("intro.example.title")).font(tupaFont(17, .semibold))
          Text(t(showsCost ? "intro.example.split" : "intro.example.when"))
            .font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
            .contentTransition(.opacity)
        }
        Spacer(minLength: 8)
        ZStack(alignment: .trailing) {
          Faces(["Sam", "Mia", "Jo"], label: "Sam, Mia, Jo").opacity(showsCost ? 0 : 1)
            .offset(y: showsCost && !reduceMotion ? -10 : 0)
          Text(t("intro.example.each")).font(tupaFont(16, .bold, relativeTo: .callout))
            .fixedSize().opacity(showsCost ? 1 : 0)
            .offset(y: showsCost || reduceMotion ? 0 : 10)
        }
      }
      .padding(.horizontal, 4)
      .accessibilityElement(children: .combine)
    }
    .padding(14)
    .glassEffect(.regular, in: .rect(cornerRadius: TupaTokens.Radius.card, style: .continuous))
    .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: showsCost)
  }
}
