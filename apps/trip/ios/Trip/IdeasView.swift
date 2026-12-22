import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI
import TupaWorld

/// Places and plans without a day. Each says enough to decide on it, and gets its day in place.
struct IdeasView: View {
  let plan: TripPlan
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var opened: String?

  var body: some View {
    if plan.ideas.isEmpty {
      EmptyNote(t("ideas.empty"), detail: t("ideas.emptyBody"), action: t("ideas.add")) {
        router.form = .stop(plan)
      }
      .padding(.horizontal, 20).pageCard(radius: 24)
    } else {
      VStack(spacing: 16) {
        ForEach(plan.ideas) { idea in
          IdeaCard(plan: plan, idea: idea, opened: $opened)
            .transition(
              reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 0.96)))
        }
      }
      .animation(reduceMotion ? nil : .smooth(duration: 0.38), value: plan.ideas)
    }
  }
}

private struct IdeaCard: View {
  let plan: TripPlan
  let idea: Idea
  @Binding var opened: String?
  @Environment(Router.self) private var router
  @Environment(Session.self) private var session
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(\.openURL) private var openURL
  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var seen = false
  @State private var sight: WorldLandmark?
  @State private var day: Day = ""
  @State private var time: Date?

  private var motion: Animation? { reduceMotion ? nil : .smooth(duration: 0.38) }
  private var open: Bool { opened == idea.id }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let photo = sight?.photo {
        WebPicture(photo.url).frame(height: 172).background(.field)
          .accessibilityLabel(idea.name).transition(.opacity)
      }
      VStack(alignment: .leading, spacing: 12) {
        head
        if let summary = sight?.summary { Introduction(text: summary.text).transition(.opacity) }
        if let notes = idea.notes { Text(notes).font(tupaFont(16, relativeTo: .callout)) }
        if idea.kind != .flight, idea.kind != .train { map }
        if let sight { SightCredit(sight: sight).transition(.opacity) }
        if open { schedule.transition(.opacity) }
      }
      .padding(16)
    }
    .clipShape(.rect(cornerRadius: 24, style: .continuous))
    .pageCard(radius: 24)
    .contextMenu {
      Button { router.form = .stop(plan, idea: idea) } label: {
        MenuLabel(t("common.edit"), .edit, scheme)
      }
      Button(role: .destructive, action: remove) { MenuLabel(t("common.delete"), .trash, scheme) }
    }
    .onScrollVisibilityChange(threshold: 0.05) { if $0 { seen = true } }
    .task(id: seen ? idea.name : nil) {
      guard seen else { return }
      let found = await session.sight(of: idea, near: plan.destinations.first)
      if !Task.isCancelled { withAnimation(motion) { sight = found } }
    }
  }

  private var head: some View {
    HStack(spacing: 12) {
      Button { router.form = .stop(plan, idea: idea) } label: {
        HStack(spacing: 12) {
          KindMark(kind: idea.kind)
          Text(idea.name).font(tupaFont(18, .semibold)).multilineTextAlignment(.leading)
        }
      }
      .buttonStyle(RowButton())
      if !plan.days.isEmpty {
        Button {
          if !open { (day, time) = (router.day ?? plan.openingDay() ?? "", nil) }
          withAnimation(motion) { opened = open ? nil : idea.id }
        } label: {
          HStack(spacing: 6) {
            TupaIconView(open ? .close : .calendar).frame(width: 20, height: 20)
              .contentTransition(.opacity)
            if !open { Text(t("ideas.schedule")).fixedSize() }
          }
          .font(tupaFont(15, .semibold, relativeTo: .subheadline))
          .frame(minWidth: 44, minHeight: 44, alignment: .trailing).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(t(open ? "common.close" : "ideas.schedule"))
      }
    }
  }

  private var map: some View {
    let place = plan.destinations.first?.name
    let words = [idea.name, place].compactMap(\.self).joined(separator: ", ")
    func address(_ base: String, _ name: String) -> URL {
      URL(string: base)!.appending(queryItems: [
        .init(name: "api", value: "1"), .init(name: name, value: words),
      ])
    }
    return Menu {
      Button(t("stop.apple")) { openURL(address("https://maps.apple.com/", "q")) }
      Button(t("stop.google")) {
        openURL(address("https://www.google.com/maps/search/", "query"))
      }
    } label: {
      HStack(spacing: 6) {
        TupaIconView(.pin).frame(width: 16, height: 16)
        Text(t("ideas.map"))
      }
      .font(tupaFont(14, .semibold, relativeTo: .footnote))
    }
    .buttonStyle(.glass).buttonBorderShape(.capsule)
  }

  /// A day, a time if there is one, and what else happens then.
  private var schedule: some View {
    let others = plan.days.first { $0.day == day }?.stops.count ?? 0
    return VStack(alignment: .leading, spacing: 12) {
      Rectangle().fill(.line).frame(height: 1)
      HStack {
        Text(t("ideas.day"))
        Spacer()
        Picker(t("ideas.day"), selection: $day) {
          ForEach(plan.days) { Text(formats.longDay($0.day)).tag($0.day) }
        }
        .labelsHidden()
      }
      OptionalDateRow(
        t("form.time"), date: $time, components: .hourAndMinute, empty: t("trip.anytime"),
        clear: t("trip.anytime"), suggestion: Date(day: "2000-01-01", clock: "10:00", in: .gmt)!)
      HStack {
        Text(t(others == 0 ? "ideas.openDay" : "ideas.others", ["count": others]))
          .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          .contentTransition(.numericText()).animation(motion, value: others)
        Spacer(minLength: 12)
        Button(action: place) {
          HStack(spacing: 6) {
            TupaIconView(.check).frame(width: 16, height: 16)
            Text(t("ideas.schedule"))
          }
          .font(tupaFont(15, .semibold, relativeTo: .subheadline)).foregroundStyle(.onInk)
          .padding(.horizontal, 16).frame(minHeight: 44).background(.ink, in: .capsule)
        }
        .buttonStyle(PressButton())
      }
    }
  }

  private func place() {
    let input = StopInput(
      title: idea.name, kind: idea.kind, day: day, time: time.map { $0.clock(in: .gmt) },
      notes: idea.notes)
    do {
      try withAnimation(motion) {
        try store.saveStop(input, in: plan.trip, idea: idea)
        opened = nil
      }
      toasts.show(t("ideas.scheduled", ["title": idea.name, "day": formats.day(day)]))
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
  private func remove() {
    do {
      let undo = try store.remove(idea.id, from: plan.trip)
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}

/// A few lines about a sight. A longer text opens with one tap.
struct Introduction: View {
  let text: String
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var open = false
  @State private var whole: CGFloat = 0
  @State private var short: CGFloat = 0

  var body: some View {
    let long = whole > short + 1
    Button {
      withAnimation(reduceMotion ? nil : .smooth(duration: 0.34)) { open.toggle() }
    } label: {
      VStack(alignment: .leading, spacing: 4) {
        words.lineLimit(open ? nil : 4)
          .background(alignment: .top) {
            // Both heights are measured, also while the other one shows.
            ZStack(alignment: .top) {
              words.fixedSize(horizontal: false, vertical: true)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { whole = $0 }
              words.lineLimit(4)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { short = $0 }
            }
            .hidden().accessibilityHidden(true)
          }
        if long {
          HStack(spacing: 4) {
            Text(t(open ? "ideas.less" : "common.more"))
            TupaIconView(.down).frame(width: 14, height: 14).rotationEffect(.degrees(open ? 180 : 0))
          }
          .font(tupaFont(14, .semibold, relativeTo: .footnote)).foregroundStyle(.muted)
        }
      }
    }
    .buttonStyle(.plain).disabled(!long)
  }
  private var words: some View {
    Text(text).font(tupaFont(15, relativeTo: .subheadline)).lineSpacing(2)
      .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
  }
}
