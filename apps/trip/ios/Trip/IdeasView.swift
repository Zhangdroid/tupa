import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI
import TupaWorld

/// Places and plans without a day, one line for each. Opened, a card shows the sight and says enough
/// to decide on it, and one tap on a day puts it there.
struct IdeasView: View {
  let plan: TripPlan
  /// Brings a card of this height into view once it is open.
  let show: (String, CGFloat) -> Void
  @Environment(Router.self) private var router
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var opened: String?
  @State private var heights: [String: CGFloat] = [:]

  /// What to scroll to for an idea: its card and the room for the plus below it.
  static func room(_ idea: String) -> String { "room.\(idea)" }

  var body: some View {
    if plan.ideas.isEmpty {
      EmptyNote(
        t(plan.readOnly ? "trip.nothingYet" : "ideas.empty"),
        detail: plan.readOnly ? nil : t("ideas.emptyBody"),
        action: plan.readOnly ? nil : t("ideas.add")
      ) {
        router.form = .stop(plan)
      }
      .padding(.horizontal, 20).pageCard(radius: 24)
    } else {
      VStack(spacing: 12) {
        ForEach(plan.ideas) { idea in
          IdeaCard(plan: plan, idea: idea, opened: $opened) {
            // Scrolling while the card still grows would jump. Without motion it grows a step later.
            Task {
              try? await Task.sleep(for: .milliseconds(50))
              if opened == idea.id { show(idea.id, heights[idea.id] ?? 0) }
            }
          }
            .background(alignment: .top) {
              // The plus covers the end of the page, so a card is in view once it ends above it.
              Color.clear
                .onGeometryChange(for: CGFloat.self) {
                  $0.size.height
                } action: {
                  heights[idea.id] = $0
                }
                // The card itself already answers to the plain id, because of `ForEach`.
                .id(Self.room(idea.id)).padding(.bottom, -88)
            }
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
  /// It has its new height.
  let settled: () -> Void
  @Environment(Router.self) private var router
  @Environment(Session.self) private var session
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(\.openURL) private var openURL
  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var seen = false
  @State private var sight: WorldLandmark?

  private var motion: Animation? { reduceMotion ? nil : .smooth(duration: 0.38) }
  private var open: Bool { opened == idea.id }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      head
      VStack(alignment: .leading, spacing: 14) {
        if open {
          VStack(alignment: .leading, spacing: 14) {
            if let photo = sight?.photo {
              WebPicture(photo.url).frame(height: 180).frame(maxWidth: .infinity)
                .background(.field).clipShape(.rect(cornerRadius: 16, style: .continuous))
            }
            if !openDays.isEmpty, !plan.readOnly { days }
            if let summary = sight?.summary { Introduction(text: summary.text) }
            if let sight { SightCredit(sight: sight) }
            HStack(spacing: 8) {
              if idea.kind != .flight, idea.kind != .train { map }
              if !plan.readOnly {
                Button {
                  router.form = .stop(plan, idea: idea)
                } label: {
                  action(.edit, t("common.edit"))
                }
                .buttonStyle(.glass).buttonBorderShape(.capsule)
              }
            }
          }
          .padding(.horizontal, 16).padding(.top, 2).padding(.bottom, 16)
          .transition(.opacity)
        }
      }
    }
    .clipShape(.rect(cornerRadius: 24, style: .continuous))
    .pageCard(radius: 24)
    .contextMenu {
      if !plan.readOnly {
        Button {
          router.form = .stop(plan, idea: idea)
        } label: {
          MenuLabel(t("common.edit"), .edit, scheme)
        }
        Button(role: .destructive, action: remove) { MenuLabel(t("common.delete"), .trash, scheme) }
      }
    }
    .onScrollVisibilityChange(threshold: 0.05) { if $0 { seen = true } }
    .task(id: seen ? idea.name : nil) {
      guard seen else { return }
      let found = await session.sight(
        of: idea, near: plan.destinations, in: plan.timeZone)
      if !Task.isCancelled { withAnimation(motion) { sight = found } }
    }
  }

  /// One line for each idea, so that a long list can be read at a glance.
  private var head: some View {
    Button {
      withAnimation(motion) { opened = open ? nil : idea.id } completion: { settled() }
    } label: {
      HStack(spacing: 12) {
        ZStack {
          KindMark(kind: idea.kind).opacity(sight?.photo == nil ? 1 : 0)
          if let photo = sight?.photo {
            WebPicture(photo.smallUrl).frame(width: 48, height: 48).background(.field)
              .clipShape(.rect(cornerRadius: 14, style: .continuous))
              .transition(.scale(scale: 0.9).combined(with: .opacity))
          }
        }
        .frame(width: 48, height: 48)
        VStack(alignment: .leading, spacing: 4) {
          Text(idea.name).font(tupaFont(18, .semibold))
          // The time was said before there was a day for it. It counts once there is one.
          let said = [idea.planned?.time.map(formats.clock), idea.notes].compactMap(\.self)
          if !said.isEmpty {
            Text(said.joined(separator: " · ")).font(tupaFont(15, relativeTo: .subheadline)).foregroundStyle(.muted)
          }
        }
        .multilineTextAlignment(.leading)
        Spacer(minLength: 0)
        TupaIconView(.down).frame(width: 20, height: 20).foregroundStyle(.muted)
          .rotationEffect(.degrees(open ? 180 : 0))
      }
      .padding(.horizontal, 16).padding(.vertical, 12).frame(minHeight: 72)
    }
    .buttonStyle(RowButton())
    .accessibilityAddTraits(open ? .isSelected : [])
  }

  /// A day that is over takes no more plans.
  private var openDays: [TripPlan.Date] {
    guard case .now = plan.phase else { return plan.days }
    let today = Date.now.day(in: plan.timeZone)
    return plan.days.filter { $0.day >= today }
  }

  /// The days of the trip. A dot for each plan, so an open day can be seen.
  private var days: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(t("ideas.schedule")).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
      chips
    }
  }
  private var chips: some View {
    ScrollView(.horizontal) {
      HStack(spacing: 6) {
        ForEach(openDays) { item in
          let count = item.stops.count
          Button {
            place(item.day)
          } label: {
            VStack(spacing: 1) {
              Text(formats.weekday(item.day)).font(tupaFont(12, .semibold, relativeTo: .caption2))
                .foregroundStyle(.muted)
              Text(item.day.suffix(2).drop { $0 == "0" })
                .font(tupaFont(18, .bold)).monospacedDigit()
              HStack(spacing: 3) {
                ForEach(0..<min(count, 4), id: \.self) { _ in
                  Circle().fill(.muted).frame(width: 3, height: 3)
                }
              }
              .frame(height: 5)
            }
            .frame(minWidth: 50, minHeight: 62)
            .background(.field, in: .rect(cornerRadius: 16, style: .continuous))
          }
          .buttonStyle(PressButton())
          .accessibilityLabel(
            formats.longDay(item.day) + ", "
              + t(count == 0 ? "ideas.openDay" : "ideas.others", ["count": count]))
        }
      }
      .padding(.horizontal, 16)
    }
    .scrollIndicators(.hidden).softEnds(16).padding(.horizontal, -16)
  }

  private func action(_ icon: TupaIcon, _ words: String) -> some View {
    HStack(spacing: 6) {
      TupaIconView(icon).frame(width: 16, height: 16)
      Text(words)
    }
    .font(tupaFont(14, .semibold, relativeTo: .footnote))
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
      action(.pin, t("ideas.map"))
    }
    .buttonStyle(.glass).buttonBorderShape(.capsule)
  }

  private func place(_ day: Day) {
    do {
      let undo = try withAnimation(motion) {
        opened = nil
        return try store.schedule(idea, on: day, in: plan.trip)
      }
      toasts.show(
        t("ideas.scheduled", ["title": idea.name, "day": formats.day(day)]),
        undoLabel: t("common.undo")
      ) { try? undo() }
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
                .onGeometryChange(for: CGFloat.self) {
                  $0.size.height
                } action: {
                  whole = $0
                }
              words.lineLimit(4)
                .onGeometryChange(for: CGFloat.self) {
                  $0.size.height
                } action: {
                  short = $0
                }
            }
            .hidden().accessibilityHidden(true)
          }
        if long {
          HStack(spacing: 4) {
            Text(t(open ? "ideas.less" : "common.more"))
            TupaIconView(.down).frame(width: 14, height: 14).rotationEffect(
              .degrees(open ? 180 : 0))
          }
          .font(tupaFont(14, .semibold, relativeTo: .footnote)).foregroundStyle(.muted)
        }
      }
    }
    // A disabled button would turn a text that is short enough grey.
    .buttonStyle(.plain).allowsHitTesting(long)
    .accessibilityRemoveTraits(long ? [] : .isButton)
  }
  private var words: some View {
    Text(text).font(tupaFont(15, relativeTo: .subheadline)).lineSpacing(2)
      .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
  }
}
