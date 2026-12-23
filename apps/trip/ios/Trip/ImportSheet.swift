import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// An opened link of an assistant.
struct OpenedLink: Identifiable {
  let id = UUID()
  let content: Result<LinkContent, LinkProblem>
  init(_ link: String) {
    content = Result { () throws(LinkProblem) in try LinkContent(link) }
  }
}

/// What an assistant put into a link. Nothing is saved before the person says so.
struct ImportSheet: View {
  let link: OpenedLink
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    switch link.content {
    case .success(let content): Contents(content: content)
    case .failure(let problem):
      GlassSheet(t("import.sorry"), close: t("common.close")) {
        VStack(alignment: .leading, spacing: 20) {
          Text(t("import.\(problem.rawValue)"))
          Button(t("import.close")) { dismiss() }.buttonStyle(PrimaryButton())
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(.horizontal, 24).padding(.top, 8)
      }
      .presentationDetents([.fraction(0.34), .medium])
    }
  }
}

private struct Contents: View {
  let content: LinkContent
  @Environment(AccountStore.self) private var account
  @Environment(RecordStore.self) private var store
  @Environment(Router.self) private var router
  @Environment(Toasts.self) private var toasts
  @Environment(\.dismiss) private var dismiss
  @State private var chosen: String?

  private struct Row: Identifiable {
    let id: Int
    let title: String
    let icon: TupaIcon
    let facts: [String?]
  }

  var body: some View {
    let trips = store.trips.filter { !$0.readOnly }
    let target = trips.first { $0.id == chosen } ?? hint?.pick(trips)
    let nowhere = hint != nil && trips.isEmpty
    GlassSheet(title, close: t("common.close")) {
      ScrollView {
        VStack(alignment: .leading, spacing: 18) {
          if case .trip(let trip) = content {
            VStack(alignment: .leading, spacing: 4) {
              Text(trip.title).font(tupaFont(28, .bold, relativeTo: .title)).tracking(-0.4)
                .accessibilityAddTraits(.isHeader)
              Text(facts(trip)).foregroundStyle(.muted)
            }
          } else if nowhere {
            Text(t("import.nowhere"))
          } else if let target {
            picker(trips, target)
          }
          VStack(alignment: .leading, spacing: 0) {
            ForEach(rows) { row in
              if row.id > 0 { Rectangle().fill(.line).frame(height: 1).padding(.leading, 40) }
              line(row)
            }
          }
          .padding(.horizontal, 16)
          .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 24)
      }
      .scrollBounceBehavior(.basedOnSize)
      .scrolls(
        above: Button(t(hint == nil ? "import.addTrip" : "common.add")) { save(into: target) }
          .buttonStyle(PrimaryButton()).disabled(nowhere)
          .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 8))
    }
    .presentationDetents([.fraction(0.72), .large])
  }

  private var hint: LinkContent.Hint? {
    switch content {
    case .trip: nil
    case .stops(_, let hint), .costs(_, let hint): hint
    }
  }
  private var title: String {
    switch content {
    case .trip: ""
    case .stops(let stops, _): t("import.plans", ["count": stops.count])
    case .costs(let costs, _): t("import.expenses", ["count": costs.count])
    }
  }
  private func facts(_ trip: LinkContent.TripLink) -> String {
    let dates = trip.start.map { start in
      [start, trip.end].compactMap(\.self).map(formats.day).joined(separator: " – ")
    }
    return ([dates ?? t("import.noDates")] + trip.people).joined(separator: " · ")
  }

  private var rows: [Row] {
    switch content {
    case .trip(let trip): rows(trip.stops)
    case .stops(let stops, _): rows(stops)
    case .costs(let costs, _):
      costs.enumerated().map { index, cost in
        Row(
          id: index, title: cost.title, icon: .receipt,
          facts: [cost.day.map(formats.day), formats.money(cost.minor, cost.currency)])
      }
    }
  }
  private func rows(_ stops: [StopInput]) -> [Row] {
    stops.enumerated().map { index, stop in
      Row(
        id: index, title: stop.title, icon: stop.kind.icon,
        facts: [
          stop.day.map(formats.day) ?? t("import.idea"), stop.time.map(formats.clock),
          stop.place == stop.title ? nil : stop.place,
        ])
    }
  }
  private func line(_ row: Row) -> some View {
    HStack(spacing: 16) {
      TupaIconView(row.icon).frame(width: 24, height: 24)
      VStack(alignment: .leading, spacing: 4) {
        Text(row.title).font(tupaFont(17, .semibold))
        Text(row.facts.compactMap(\.self).joined(separator: " · "))
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
      }
    }
    .padding(.vertical, 11)
    .accessibilityElement(children: .combine)
  }

  private func picker(_ trips: [Trip], _ target: Trip) -> some View {
    Menu {
      Picker(t("import.into"), selection: Binding(get: { target.id }, set: { chosen = $0 })) {
        ForEach(trips) { Text($0.title).tag($0.id) }
      }
    } label: {
      HStack {
        VStack(alignment: .leading, spacing: 4) {
          Text(t("import.into")).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          Text(target.title).font(tupaFont(17, .semibold)).multilineTextAlignment(.leading)
        }
        Spacer(minLength: 12)
        TupaIconView(.down).frame(width: 18, height: 18).foregroundStyle(.muted)
      }
      .padding(.horizontal, 16).frame(minHeight: 64)
      .background(.field, in: .rect(cornerRadius: 24, style: .continuous))
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
  }

  private func save(into target: Trip?) {
    let own = account.user?.name
    do {
      switch content {
      case .trip(let trip):
        let made = try store.bring(trip, me: t("form.me"), known: own)
        toasts.show(t("import.made", ["title": trip.title]))
        dismiss()
        router.enter(made.id)
      case .stops(let stops, _):
        guard let target, let plan = store.plan(target.id) else { return }
        finish(plan, try store.add(stops, to: plan), .plan)
      case .costs(let costs, _):
        guard let target, let plan = store.plan(target.id) else { return }
        finish(plan, try store.add(costs, to: plan, known: own), .money)
      }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
  private func finish(_ plan: TripPlan, _ count: Int, _ page: TripPage) {
    toasts.show(t(count > 0 ? "import.added" : "import.known", ["count": count]))
    dismiss()
    router.enter(plan.id, page: page)
  }
}
