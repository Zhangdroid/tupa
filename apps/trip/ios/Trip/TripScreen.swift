import SwiftUI
import TripCore
import TupaAccount
import TupaAppUI
import TupaScenes
import TupaTokens
import TupaUI

/// One trip: what a friend would say about it, what is in it, and every day in one long stream.
struct TripScreen: View {
  let plan: TripPlan
  @Environment(Router.self) private var router
  @Environment(PhotoHost.self) private var photos
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme
  /// The large title has left the screen.
  @State private var scrolled = false
  /// The first words have reached the buttons, and fade out before them.
  @State private var under = false
  @State private var reading = Reading()

  var body: some View {
    let onPhoto = photos.canShow(plan.photo)
    let main = router.tripPage == .plan
    GeometryReader { area in
      let picture = min(area.size.height * (onPhoto ? 0.16 : 0.26), 230)
      let bar = area.safeAreaInsets.top + 56
      ScrollViewReader { reader in
        Page(from: main ? reading.left : 0) {
          VStack(alignment: .leading, spacing: 18) {
            if main {
              if onPhoto {
                Color.clear.frame(height: picture)
              } else {
                SceneSlot(SceneName(plan.scene)).frame(height: picture).padding(.horizontal, -16)
              }
            }
            words(onPhoto: onPhoto, main: main, bar: bar)
              .onPhoto(onPhoto, page: "page", top: bar - 4)
              .quietForScene()
            Group {
              if main {
                Tiles(plan: plan)
                Stream(plan: plan, reading: reading)
              } else {
                inner.padding(20).pageCard()
              }
              SyncNote()
            }
            .quietForScene()
          }
          .padding(.horizontal, 16)
          .padding(.top, 8).padding(.bottom, 88)
          .coordinateSpace(.named("page"))
        } moved: { top, rest in
          photos.scrolled = max(0, top)
          guard main else { return }
          reading.left = top
          reading.read(plan.days.map(\.day), height: area.size.height, rest: rest)
        } touched: {
          reading.chosen = nil
        }
        .id(router.tripPage)
        .transition(.page(router.step, reduceMotion: reduceMotion))
        // What reaches the buttons fades out below them.
        .mask {
          VStack(spacing: 0) {
            LinearGradient(
              stops: [
                .init(color: .black.opacity(under ? 0 : 1), location: 1 - 10 / (bar - 2)),
                .init(color: .black, location: 1),
              ], startPoint: .top, endPoint: .bottom
            )
            .frame(height: bar - 2)
            Color.black
          }
          .ignoresSafeArea()
          .animation(.easeOut(duration: 0.2), value: under)
        }
        // Only the room for the buttons, which lie over the page.
        .safeAreaInset(edge: .top, spacing: 0) {
          Color.clear.frame(height: 52).allowsHitTesting(false)
        }
        .overlay(alignment: .bottomLeading) {
          if main, plan.days.count > 1 {
            DayRail(plan: plan, day: reading.day ?? plan.openingDay()) { day in
              reading.choose(day)
              withAnimation(reduceMotion ? nil : .smooth(duration: 0.5)) {
                reader.scrollTo(day, anchor: .top)
              }
            }
            // Beside the plus.
            .padding(.leading, 16).padding(.trailing, 88).padding(.bottom, 4)
            .opacity(reading.shown ? 1 : 0).offset(y: reading.shown || reduceMotion ? 0 : 20)
            .allowsHitTesting(reading.shown).accessibilityHidden(!reading.shown)
            .animation(TupaTokens.Motion.morph, value: reading.shown)
          }
        }
        .onChange(of: router.asked, initial: true) {
          guard let day = router.asked else { return }
          router.asked = nil
          reading.choose(day)
          Task { reader.scrollTo(day, anchor: .top) }
        }
      }
    }
    .overlay(alignment: .leading) { BackSwipe(back: back) }
    .overlay(alignment: .top) {
      buttons(main: main).environment(\.colorScheme, onPhoto ? .dark : scheme)
    }
    .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: router.tripPage)
    .onChange(of: reading.day) { router.day = reading.day }
    .onChange(of: router.tripPage, initial: true) {
      photos.scrolled = router.tripPage == .plan ? reading.left : 0
    }
  }

  private func back() {
    if router.tripPage == .plan { router.open = nil } else { router.tripPage = .plan }
  }

  private func words(onPhoto: Bool, main: Bool, bar: CGFloat) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(
        // The faces below already say how many people there are.
        main
          ? ([formats.phase(plan.phase)] + formats.facts(plan.trip, people: false))
            .joined(separator: " · ")
          : plan.title
      )
      .font(tupaFont(15, .semibold, relativeTo: .subheadline)).padding(.bottom, -6)
      .onGeometryChange(for: Bool.self) { $0.frame(in: .global).minY < bar } action: {
        under = $0
      }
      Text(main ? plan.title : t("trip.\(router.tripPage.rawValue)"))
        .font(tupaFont(36, .bold, relativeTo: .largeTitle)).tracking(-0.7)
        .lineHeight(.multiple(factor: 1.08))
        .accessibilityAddTraits(.isHeader)
        .onGeometryChange(for: Bool.self) { $0.frame(in: .global).maxY < bar } action: {
          scrolled = $0
        }
      if main {
        Greeting(plan: plan) { router.form = .view(plan, $0) }
        if plan.people.count > 1 {
          Faces(plan.people.map(\.name), label: t("trip.people", ["count": plan.people.count]))
            .padding(.top, 4)
        }
        if onPhoto, let photo = plan.photo { PhotoCredit(photo, t).padding(.top, 2) }
      }
    }
    .padding(.horizontal, 6)
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  @ViewBuilder private var inner: some View {
    switch router.tripPage {
    case .plan: EmptyView()
    case .ideas: IdeasView(plan: plan)
    case .money: MoneyView(plan: plan)
    case .list: ListView(plan: plan)
    }
  }

  private func buttons(main: Bool) -> some View {
    HStack(spacing: 8) {
      round(t(main ? "trip.back" : "trip.backToPlan"), .left, action: back)
      Text(main ? plan.title : t("trip.\(router.tripPage.rawValue)"))
        .font(tupaFont(17, .semibold)).lineLimit(1)
        .frame(maxWidth: .infinity)
        .opacity(scrolled ? 1 : 0).offset(y: scrolled || reduceMotion ? 0 : 8)
        .animation(.easeOut(duration: 0.2), value: scrolled)
        .accessibilityHidden(true)
      round(t("trip.edit"), .edit) { router.form = .trip(plan) }
      AccountAvatarButton(t("settings.title")) { router.showsSettings = true }
    }
    .foregroundStyle(.ink)
    .padding(.horizontal, 16).padding(.vertical, 4)
  }
  private func round(_ label: String, _ icon: TupaIcon, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      IconLabel(label, icon, size: 24).frame(width: 44, height: 44).contentShape(.rect)
    }
    .buttonStyle(.plain)
    .glassEffect(.regular.interactive(), in: .circle)
  }
}

/// Every page of a trip scrolls by itself, so each opens at its top and the plan where it was left.
private struct Page<Content: View>: View {
  let content: Content
  /// How far it is from the top, and how much is left below.
  let moved: (_ top: CGFloat, _ rest: CGFloat) -> Void
  let touched: () -> Void
  @State private var position: ScrollPosition

  init(
    from top: CGFloat, @ViewBuilder content: () -> Content,
    moved: @escaping (_ top: CGFloat, _ rest: CGFloat) -> Void, touched: @escaping () -> Void
  ) {
    (self.content, self.moved, self.touched) = (content(), moved, touched)
    _position = State(initialValue: ScrollPosition(y: top))
  }

  var body: some View {
    ScrollView { content }
      .scrollPosition($position)
      .scrollIndicators(.hidden)
      .scrollBounceBehavior(.basedOnSize)
      .scrollDismissesKeyboard(.interactively)
      .onScrollGeometryChange(for: [CGFloat].self) {
        [
          $0.contentOffset.y + $0.contentInsets.top,
          $0.contentSize.height - $0.contentOffset.y - $0.containerSize.height,
        ]
      } action: { before, now in
        Sway.shared.scroll(now[0] - before[0])
        moved(now[0], now[1])
      }
      .onScrollPhaseChange { _, phase in
        if phase == .interacting { touched() }
      }
  }
}

/// The edge swipe that people expect on a screen they opened.
private struct BackSwipe: View {
  let back: () -> Void
  var body: some View {
    Color.clear.frame(width: 18).frame(maxHeight: .infinity).contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 10).onEnded { value in
          if value.predictedEndTranslation.width > 120 { back() }
        }
      )
      .accessibilityHidden(true)
  }
}

/// The rest of the trip beside its days. Each shows what is in it, not only its name.
private struct Tiles: View {
  let plan: TripPlan
  @Environment(Router.self) private var router

  var body: some View {
    HStack(alignment: .top, spacing: 10) {
      let main = plan.spent.first
      tile(.money, .coin, main.map { formats.sum($0.minor, $0.currency) }) {
        if let main, let budget = plan.details.budgetMinor, budget > 0,
          main.currency == plan.details.currency
        {
          BudgetBar(part: Double(main.minor) / Double(budget), height: 5)
        }
      }
      tile(.ideas, .idea, plan.ideas.isEmpty ? nil : String(plan.ideas.count)) {}
      let done = plan.tasks.count { $0.done }
      tile(.list, .list, plan.tasks.isEmpty ? nil : "\(done)/\(plan.tasks.count)") {}
    }
    .fixedSize(horizontal: false, vertical: true)
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
  }

  private func tile(
    _ page: TripPage, _ icon: TupaIcon, _ value: String?, @ViewBuilder more: () -> some View
  ) -> some View {
    Button { router.tripPage = page } label: {
      VStack(alignment: .leading, spacing: 5) {
        HStack(spacing: 6) {
          TupaIconView(icon).frame(width: 20, height: 20).foregroundStyle(.ink)
          Text(t("trip.\(page.rawValue)"))
            .font(tupaFont(14, .semibold, relativeTo: .footnote)).foregroundStyle(.muted)
            .lineLimit(1).minimumScaleFactor(0.8)
        }
        Text(value ?? "–").font(tupaFont(19, .semibold)).monospacedDigit()
          .lineLimit(1).minimumScaleFactor(0.7)
        more()
      }
      .padding(.vertical, 13).padding(.horizontal, 15)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .pageCard(radius: 26)
      .contentShape(.rect)
    }
    .buttonStyle(RowButton())
    .accessibilityElement(children: .combine)
  }
}

struct BudgetBar: View {
  let part: Double
  var height: CGFloat = 8
  var body: some View {
    GeometryReader { area in
      Capsule().fill(.ink.opacity(0.1))
      Capsule().fill(part > 1 ? .danger : .ink).frame(width: area.size.width * min(1, part))
    }
    .frame(height: height).accessibilityHidden(true)
  }
}

struct IdeasView: View {
  let plan: TripPlan
  @Environment(Router.self) private var router

  var body: some View {
    if plan.ideas.isEmpty {
      EmptyNote(t("ideas.empty"), detail: t("ideas.emptyBody"), action: t("ideas.add")) {
        router.form = .stop(plan)
      }
    } else {
      VStack(spacing: 0) {
        ForEach(plan.ideas) { idea in
          HStack(spacing: 12) {
            Button {
              router.form = .stop(plan, idea: idea)
            } label: {
              HStack(spacing: 14) {
                KindMark(kind: idea.kind)
                VStack(alignment: .leading, spacing: 2) {
                  Text(idea.name).font(tupaFont(17, .semibold))
                  if let notes = idea.notes {
                    Text(notes).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
                  }
                }
                .multilineTextAlignment(.leading)
              }
            }
            .buttonStyle(RowButton())
            if !plan.days.isEmpty {
              Button {
                router.form = .stop(plan, day: router.day ?? plan.openingDay(), idea: idea)
              } label: {
                IconLabel(t("ideas.schedule"), .calendar, size: 24)
                  .frame(width: 44, height: 44, alignment: .trailing).contentShape(.rect)
              }
            }
          }
          .padding(.vertical, 10)
        }
      }
    }
  }
}
