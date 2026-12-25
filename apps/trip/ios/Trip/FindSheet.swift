import SwiftUI
import TripCore
import TupaAppUI
import TupaTime
import TupaTokens
import TupaUI

/// Looks for words in the whole trip. A plan opens on top, so what was found is still there after.
struct FindSheet: View {
  let plan: TripPlan
  @Environment(Router.self) private var router
  @Environment(\.dismiss) private var dismiss
  @State private var text = ""
  @State private var reading: Stop?
  @FocusState private var typing: Bool

  var body: some View {
    let direct = plan.find(text)
    let meant = direct.isEmpty ? plan.meantWords(text) : nil
    let hits = meant.map(plan.find) ?? direct
    GlassSheet(t("find.title"), close: t("common.close")) {
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          if let meant, !hits.isEmpty {
            let words = text.trimmingCharacters(in: .whitespaces)
            Text(t("find.meant", ["words": words, "meant": meant]))
              .foregroundStyle(.muted).padding(.vertical, 8)
          }
          ForEach(hits) { row($0) }
          if hits.isEmpty, !text.allSatisfy(\.isWhitespace) {
            Text(t("find.none")).foregroundStyle(.muted).padding(.vertical, 12)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 24).padding(.vertical, 12)
      }
      .scrollDismissesKeyboard(.immediately)
      .safeAreaInset(edge: .top, spacing: 0) {
        SearchField(t("find.label"), text: $text, isActive: $typing, clear: t("find.clear"))
          .padding(.horizontal, 20).padding(.vertical, 8)
      }
    }
    .onAppear { if text.isEmpty { typing = true } }
    .sheet(item: $reading) { stop in
      StopSheet(plan: plan, stop: stop).environment(\.destinations, plan.destinations)
    }
  }

  @ViewBuilder private func row(_ hit: Hit) -> some View {
    switch hit.thing {
    case .plan(let stop):
      let time = stop.anytime ? nil : formats.clock(stop.start.clock(in: stop.timeZone))
      let about = [formats.day(stop.day), time].compactMap(\.self).joined(separator: " · ")
      line(stop.title, about, hit.why) {
        KindMark(kind: stop.kind)
      } open: {
        typing = false
        reading = stop
      }
    case .idea(let idea):
      line(idea.name, t("trip.ideas"), hit.why) {
        KindMark(kind: idea.kind)
      } open: {
        router.form = .stop(plan, idea: idea)
      }
      .allowsHitTesting(!plan.readOnly)
    case .expense(let expense):
      let purchase = expense.purchase
      let amount = formats.money(purchase.totalMinor, purchase.currency)
      line(purchase.title ?? "", formats.day(purchase.day) + " · " + amount, hit.why) {
        mark(.coin)
      } open: {
        router.form = .expense(plan, expense)
      }
      .allowsHitTesting(!plan.readOnly)
    case .task(let task):
      line(task.title, t("trip.list"), hit.why) {
        mark(.check)
      } open: {
        router.tripPage = .list
        dismiss()
      }
    }
  }

  private func mark(_ icon: TupaIcon) -> some View {
    TupaIconView(icon).frame(width: 24).frame(width: 40, height: 40)
      .background(.ink.opacity(0.08), in: .circle).accessibilityHidden(true)
  }

  private func line(
    _ title: String, _ about: String, _ why: String?, @ViewBuilder mark: () -> some View,
    open: @escaping () -> Void
  ) -> some View {
    Button(action: open) {
      HStack(spacing: 14) {
        mark()
        VStack(alignment: .leading, spacing: 3) {
          Text(title).font(tupaFont(17, .semibold))
          Group {
            Text(about)
            if let why { Text(why).lineLimit(2) }
          }
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
        .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
      }
      .padding(.vertical, 8).contentShape(.rect)
    }
    .buttonStyle(RowButton())
  }
}
