import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaTokens
import TupaUI

/// One trip over its photo: what a friend would say about it, what comes next, what is in it and
/// every day in one long stream. Its other pages open in place, over the same photo.
struct TripScreen: View {
  let plan: TripPlan
  @Environment(Router.self) private var router
  @Environment(RecordStore.self) private var store
  @Environment(Toasts.self) private var toasts
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var reading = Reading()
  @Environment(\.colorScheme) private var scheme
  @State private var place = PagePlace()
  @State private var entrance = Entrance()
  /// How tall the greeting, the next plan and the tiles are together.
  @State private var opening: CGFloat = 0
  @State private var edges = Edges()
  /// The words are here. They wait until the card has given its own away, and they leave before the
  /// page shrinks back into it, so that no name ever stands there twice.
  @State private var present = false
  /// How much of a page can be seen at once.
  @State private var pageHeight: CGFloat = 0

  var body: some View {
    let main = router.tripPage == .plan
    ZStack {
      PhotoGround(plan.trip.backdrop, place: place) { SceneCover(plan.scene.rawValue, .tall) }
      GeometryReader { area in itinerary(area) }
        .keepsPapers(of: plan)
        .offset(y: main || reduceMotion ? 0 : -9)
        .opacity(main ? 1 : 0)
        .allowsHitTesting(main).accessibilityHidden(!main)
        // It leaves before the other page comes, and waits for that page to leave.
        .animation(
          reduceMotion
            ? .linear(duration: 0.15)
            : main ? .smooth(duration: 0.38).delay(0.15) : .easeOut(duration: 0.15), value: main
        )
        .opacity(present ? 1 : 0)
      if !main {
        panel.id(router.tripPage).transition(panelChange).zIndex(1).opacity(present ? 1 : 0)
      }
    }
    .overlay(alignment: .bottom) {
      // The plus floats over a page. The band is higher than the plus, so a line is either whole or
      // on its way out, and never loses its end behind the plus.
      BottomBand(edges: edges, page: router.tripPage, shows: !main && present)
        .allowsHitTesting(false)
    }
    .overlay(alignment: .top) {
      TopBand(edges: edges, shows: present)
    }
    .onChange(of: router.tripPage) {
      edges.scrolled = false
      // What was said about one page would lie over the next.
      toasts.hide()
    }
    .overlay(alignment: .topLeading) {
      GeometryReader { area in
        MovingTitle(
          plan: plan, place: place, entrance: entrance, compact: !main, width: area.size.width,
          from: words(area.size.height) - 84)
      }
      .opacity(present ? 1 : 0)
      .allowsHitTesting(false)
    }
    .animation(.easeInOut(duration: reduceMotion ? 0.15 : 0.32), value: router.tripPage)
    .safeAreaBar(edge: .top, spacing: 0) { bar(main).opacity(present ? 1 : 0) }
    .toolbar(.hidden, for: .navigationBar)
    // Another page of the trip lies inside it. A pull or a swipe there never closes the whole trip.
    .background {
      PopGestures(on: main) { leaves in
        withAnimation(leaves ? .easeOut(duration: 0.1) : .easeOut(duration: 0.2)) {
          present = !leaves
        }
      }
    }
    .task {
      if !reduceMotion { try? await Task.sleep(for: .milliseconds(150)) }
      withAnimation(.easeOut(duration: 0.24)) { present = true }
    }
    .simultaneousGesture(edgeBack, isEnabled: !main)
    // Light words and dark glass, because it all lies on a photo.
    .foregroundStyle(.ink).tint(.ink)
    .environment(\.colorScheme, .dark).environment(\.standsOnPhoto, true)
    .environment(\.destinations, plan.destinations)
    .task { await entrance.begin(sentences: plan.brief().count, reduceMotion: reduceMotion) }
    .background { TellsDay(reading: reading) }
  }

  /// Where the greeting begins. Above it the place itself can be seen. A long greeting begins higher,
  /// so that the tiles end above the plus instead of under it.
  private func words(_ height: CGFloat) -> CGFloat {
    // During the trip people come for the next plan, so it is in sight at once.
    let sky = plan.next != nil && plan.isNow ? 0.3 : 0.45
    return min(max(190, height * sky), max(150, height - opening - 76))
  }

  private func itinerary(_ area: GeometryProxy) -> some View {
    // Read here once, because the action below runs in every frame of a scroll.
    let start = plan.openingDay()
    return ScrollViewReader { reader in
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          VStack(alignment: .leading, spacing: 16) {
            Greeting(plan: plan, entrance: entrance, place: place) { router.form = .view(plan, $0) }
              .padding(.horizontal, 16).padding(.bottom, 6)
            NextCard(plan: plan).revealed(entrance.cards, 0)
            Tiles(plan: plan).revealed(entrance.cards, 1)
          }
          .onGeometryChange(for: CGFloat.self) {
            $0.size.height
          } action: {
            opening = $0
          }
          .padding(.top, words(area.size.height))
          let map = TripMap(plan: plan, scheme: scheme)
          // Before the days, because nobody looks for it below the last one. During the trip today
          // comes first, and the map follows it.
          if !plan.isNow { map.revealed(entrance.cards, 2) }
          Stream(plan: plan, reading: reading, shown: entrance.cards, map: plan.isNow ? map : nil)
          if plan.phase != .past, !plan.days.flatMap(\.stops).isEmpty {
            ToCalendar(plan: plan).revealed(entrance.cards, 6)
          }
          foot.revealed(entrance.cards, 6)
        }
        .padding(.horizontal, 16).padding(.bottom, plan.days.count > 1 ? 88 : 72)
      }
      .scrollIndicators(.hidden)
      .scrollEdgeEffectStyle(.soft, for: .top)
      .onScrollGeometryChange(for: [CGFloat].self) {
        [
          $0.contentOffset.y + $0.contentInsets.top,
          $0.contentSize.height - $0.contentOffset.y - $0.containerSize.height,
        ]
      } action: { before, now in
        Tilt.shared.scroll(now[0] - before[0])
        place.top = now[0]
        // From here on the first card comes near the name.
        if router.tripPage == .plan {
          let scrolled = now[0] > words(area.size.height) - 24
          if scrolled != edges.scrolled { edges.scrolled = scrolled }
        }
        reading.read(
          plan.days.map(\.day), opening: start, height: area.size.height, rest: now[1])
        // At rest the tiles may end just above the plus. Then nothing has to fade yet.
        let below = area.size.height - words(area.size.height) - opening
        let covered = now[1] > 24 && (now[0] > 8 || below > 110)
        if covered != edges.covered { edges.covered = covered }
      }
      .onScrollPhaseChange { _, phase in
        guard phase == .interacting else { return }
        reading.chosen = nil
        entrance.finish()
      }
      .onChange(of: words(area.size.height), initial: true) { _, words in
        let around = area.safeAreaInsets
        place.words =
          (around.top + words) / max(1, around.top + area.size.height + around.bottom) + 0.02
      }
      .overlay(alignment: .bottom) {
        DaysBand(edges: edges, reading: reading, hasRail: plan.days.count > 1)
      }
      .overlay(alignment: .bottomLeading) {
        if plan.days.count > 1 {
          FollowingRail(plan: plan, reading: reading) { day in
            withAnimation(reduceMotion ? nil : .smooth(duration: 0.5)) {
              reading.choose(day)
              reader.scrollTo(day, anchor: .top)
            }
          }
        }
      }
      .onChange(of: router.asked, initial: true) {
        guard let day = router.asked else { return }
        router.asked = nil
        reading.choose(day)
        entrance.finish()
        Task { reader.scrollTo(day, anchor: .top) }
      }
      .onChange(of: router.added) {
        guard let id = router.added else { return }
        router.added = nil
        // Finished days may be folded up.
        let day = plan.days.first { $0.stops.contains { $0.id == id } }?.day
        if let day { reading.choose(day) }
        Task {
          // It is drawn one step after it is saved.
          try? await Task.sleep(for: .milliseconds(120))
          withAnimation(reduceMotion ? nil : .smooth(duration: 0.5)) {
            reader.scrollTo(id, anchor: .center)
          }
        }
      }
    }
  }

  /// Whom to thank, at the very end.
  private var foot: some View {
    VStack(spacing: 6) {
      SyncNote(t).multilineTextAlignment(.center)
      UsualNote(plan: plan)
      if plan.assetId == nil, let photo = plan.photo { PhotoCredit(photo, t) }
    }
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity).padding(.horizontal, 32).padding(.top, 12)
  }

  /// A finger from the edge goes from another page back to the plan, as it does everywhere on iOS.
  private var edgeBack: some Gesture {
    DragGesture(minimumDistance: 12, coordinateSpace: .global)
      .onEnded { move in
        guard move.startLocation.x < 24, move.predictedEndTranslation.width > 110,
          abs(move.translation.height) < move.translation.width
        else { return }
        router.tripPage = .plan
      }
  }

  private var panel: some View {
    let page = router.tripPage
    return ScrollViewReader { reader in
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          HStack(spacing: 12) {
            TupaIconView(page.icon).frame(width: 30, height: 30)
            Text(t("trip.\(page.rawValue)")).font(tupaFont(30, .bold, relativeTo: .title))
              .tracking(-0.4).accessibilityAddTraits(.isHeader)
          }
          .padding(.horizontal, 6).padding(.top, 6)
          switch page {
          case .plan: EmptyView()
          case .ideas:
            IdeasView(plan: plan) { idea, height in
              withAnimation(reduceMotion ? nil : .smooth(duration: 0.38)) {
                // A card that is taller than the page shows its beginning.
                reader.scrollTo(IdeasView.room(idea), anchor: height > pageHeight ? .top : nil)
              }
            }
          case .money: MoneyView(plan: plan)
          case .list: ListView(plan: plan)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16).padding(.bottom, 96)
      }
      .modifier(SwipesRows())
      .onGeometryChange(for: CGFloat.self) {
        $0.size.height
      } action: {
        pageHeight = $0
      }
      .scrollIndicators(.hidden)
      .scrollEdgeEffectStyle(.soft, for: .top)
      .onScrollGeometryChange(for: [Bool].self) {
        [
          $0.contentOffset.y + $0.contentInsets.top > 4,
          // The room at the end of the page is not worth a band. The container leaves out the
          // toolbar, but the offset begins above it.
          $0.contentSize.height - $0.contentOffset.y - $0.contentInsets.top
            - $0.containerSize.height > 28,
        ]
      } action: { _, now in
        if router.tripPage == page { edges.scrolled = now[0] }
        if now[1] { edges.longer.insert(page) } else { edges.longer.remove(page) }
      }
      .scrollDismissesKeyboard(.interactively)
    }
  }

  private var panelChange: AnyTransition {
    reduceMotion
      ? .opacity
      : .asymmetric(
        insertion: .opacity.combined(with: .offset(y: 14))
          .animation(.smooth(duration: 0.4).delay(0.15)),
        removal: .opacity.combined(with: .offset(y: 10)).animation(.easeOut(duration: 0.15)))
  }

  /// iOS shrinks a picture of the page, so the words go before it is taken.
  private func leave() {
    if reduceMotion {
      router.open = nil
      return
    }
    let trip = router.open
    withAnimation(.easeOut(duration: 0.09)) { present = false }
    Task {
      try? await Task.sleep(for: .milliseconds(90))
      if router.open == trip { router.open = nil }
    }
  }

  private func bar(_ main: Bool) -> some View {
    HStack(spacing: 10) {
      Button {
        if main { leave() } else { router.tripPage = .plan }
      } label: {
        IconLabel(t(main ? "trip.back" : "trip.backToPlan"), .left, size: 24)
          .frame(width: 30, height: 30)
      }
      .buttonStyle(.glass).buttonBorderShape(.circle)
      Spacer(minLength: 0)
      if main {
        Button {
          router.form = .find(plan)
        } label: {
          IconLabel(t("find.title"), .search, size: 23).frame(width: 30, height: 30)
        }
        .buttonStyle(.glass).buttonBorderShape(.circle)
      }
      if !plan.readOnly {
        Button {
          router.form = .trip(plan)
        } label: {
          IconLabel(t("trip.edit"), .edit, size: 23).frame(width: 30, height: 30)
        }
        .buttonStyle(.glass).buttonBorderShape(.circle)
      }
      Button {
        router.form = .people(plan)
      } label: {
        if plan.people.count > 1 {
          Faces(
            plan.trip.looks, label: t("trip.people", ["count": plan.people.count]),
            side: 42)
        } else {
          IconLabel(t("form.people"), .personAdd, size: 24).frame(width: 44, height: 44)
            .onGlass(.regular.interactive(), in: .circle)
        }
      }
      .buttonStyle(PressButton())
    }
    .padding(.horizontal, 16).frame(height: 56)
    .foregroundStyle(.ink).environment(\.colorScheme, .dark)
  }
}

private struct SwipesRows: ViewModifier {
  func body(content: Content) -> some View {
    if #available(iOS 27, *) { content.swipeActionsContainer() } else { content }
  }
}

/// What lies under the toolbar and under the plus. Only the bands read it. As state of the screen it
/// built every page again in the middle of a scroll, and the scroll stood still for that long.
@Observable private final class Edges {
  /// Something lies under the toolbar.
  var scrolled = false
  /// The pages with more below. Each speaks for itself, because a new one tells before the old has left.
  var longer: Set<TripPage> = []
  /// A card is under the plus, on the page with the days.
  var covered = false
}

// Each of these reads which day is on the screen. If the screen read it, every card would be built
// again whenever the next day comes, in the middle of a scroll.

/// Tells the plus where a new plan goes.
private struct TellsDay: View {
  let reading: Reading
  @Environment(Router.self) private var router
  var body: some View {
    Color.clear.onChange(of: reading.day) { router.day = reading.day }
      .allowsHitTesting(false).accessibilityHidden(true)
  }
}

/// The row of days, beside the plus. It comes with the first day.
private struct FollowingRail: View {
  let plan: TripPlan
  let reading: Reading
  let choose: (Day) -> Void
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  var body: some View {
    let shown = reading.shown
    DayRail(plan: plan, day: reading.day ?? plan.openingDay(), choose: choose)
      .padding(.leading, 16).padding(.trailing, 84).padding(.bottom, 4)
      .opacity(shown ? 1 : 0).offset(y: shown || reduceMotion ? 0 : 20)
      .allowsHitTesting(shown).accessibilityHidden(!shown)
      .animation(TupaTokens.Motion.morph, value: shown)
  }
}

/// What lies under the row of days and the plus.
private struct DaysBand: View {
  let edges: Edges
  let reading: Reading
  let hasRail: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  var body: some View {
    EdgeBand(edge: .bottom).frame(height: 144)
      .frame(maxHeight: .infinity, alignment: .bottom).ignoresSafeArea(edges: .bottom)
      .opacity(edges.covered || (hasRail && reading.shown) ? 1 : 0)
      .animation(.easeInOut(duration: reduceMotion ? 0.15 : 0.24), value: edges.covered)
      .allowsHitTesting(false)
  }
}

private struct TopBand: View {
  let edges: Edges
  let shows: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  var body: some View {
    GeometryReader { area in
      EdgeBand(edge: .top).frame(height: area.safeAreaInsets.top + 26)
        .opacity(edges.scrolled && shows ? 1 : 0).ignoresSafeArea()
    }
    .animation(.easeInOut(duration: reduceMotion ? 0.15 : 0.24), value: edges.scrolled)
    .allowsHitTesting(false)
  }
}

private struct BottomBand: View {
  let edges: Edges
  let page: TripPage
  let shows: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  var body: some View {
    let goesOn = edges.longer.contains(page)
    EdgeBand(edge: .bottom).frame(height: 144)
      .frame(maxHeight: .infinity, alignment: .bottom).opacity(goesOn && shows ? 1 : 0)
      .ignoresSafeArea()
      .animation(.easeInOut(duration: reduceMotion ? 0.15 : 0.24), value: goesOn)
  }
}

/// Frosts what scrolls under the toolbar or the days, so that no words ever lie on others. It ends
/// softly.
private struct EdgeBand: View {
  let edge: VerticalEdge
  var body: some View {
    Rectangle().fill(.ultraThinMaterial).overlay(Color.shade.opacity(0.2))
      .mask {
        LinearGradient(
          stops: [
            .init(color: .shade, location: 0),
            // At the top it fades only below the buttons and the name.
            .init(color: .shade, location: edge == .top ? 0.8 : 0.72),
            .init(color: .shade.opacity(0), location: 1),
          ], startPoint: edge == .top ? .top : .bottom, endPoint: edge == .top ? .bottom : .top)
      }
  }
}

/// Turns the swipes that close the whole trip on or off. SwiftUI has no way to do that.
private struct PopGestures: UIViewControllerRepresentable {
  let on: Bool
  /// The page begins to go back into its card, or stays after all.
  let leaves: (Bool) -> Void

  final class Finder: UIViewController {
    var leaves: (Bool) -> Void = { _ in }
    override func viewWillDisappear(_ animated: Bool) {
      super.viewWillDisappear(animated)
      // A map or a sheet on top of the page is no way out.
      guard let stack = navigationController, let top = stack.topViewController,
        !sequence(first: self as UIViewController, next: \.parent).contains(where: { $0 === top })
      else { return }
      leaves(true)
    }
    var on = true { didSet { apply() } }
    override func viewDidAppear(_ animated: Bool) {
      super.viewDidAppear(animated)
      leaves(false)
      apply()
    }
    func apply() {
      navigationController?.interactivePopGestureRecognizer?.isEnabled = on
      navigationController?.interactiveContentPopGestureRecognizer?.isEnabled = on
      // The zoom out of the card brings its own swipe, pull and pinch, on a view around this one.
      var around = viewIfLoaded
      while let here = around {
        for gesture in here.gestureRecognizers ?? []
        where gesture.name?.contains("ZoomInteractiveDismiss") == true { gesture.isEnabled = on }
        around = here.superview
      }
    }
  }

  func makeUIViewController(context: Context) -> Finder { Finder() }
  func updateUIViewController(_ finder: Finder, context: Context) {
    (finder.on, finder.leaves) = (on, leaves)
  }
  static func dismantleUIViewController(_ finder: Finder, coordinator: ()) { finder.on = true }
}

extension TripPlan {
  /// The trip is under way.
  var isNow: Bool { if case .now = self.phase { true } else { false } }
}

extension TripPage {
  var icon: TupaIcon {
    switch self {
    case .plan: .calendar
    case .ideas: .idea
    case .money: .coin
    case .list: .list
    }
  }
}

/// The dates and the name of the trip. The name starts beside the greeting, rises to the top of the
/// photo, and moves into the toolbar when the page scrolls.
private struct MovingTitle: View {
  let plan: TripPlan
  let place: PagePlace
  let entrance: Entrance
  /// Another page of the trip is open, so the name stays in the toolbar.
  let compact: Bool
  let width: CGFloat
  let from: CGFloat
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  /// How wide the name is at the top of the photo.
  @State private var wide: CGFloat = 0

  var body: some View {
    // Until the name has arrived the page has no place yet.
    let along = compact ? 1 : entrance.named ? place.risen : 0
    let mix: (CGFloat, CGFloat) -> CGFloat = { a, b in a + (b - a) * along }
    let scale = mix(1, 18.0 / 30)
    let faces: CGFloat = plan.people.count > 2 ? 102 : plan.people.count > 1 ? 72 : 44
    // Between the button on the left and those on the right. Only the plan can be searched.
    let others = CGFloat((plan.readOnly ? 0 : 1) + (compact ? 0 : 1))
    let between = max(1, width - 72 - 16 - faces - others * 54 - 12)
    // A name that would get too small to read there takes two lines instead.
    let fits = wide * 0.6 * 0.8 <= between
    let room = fits ? mix(width - 64, between) : width - 64
    let start = entrance.named || reduceMotion ? 0 : from
    // Pulled down, the name goes along with the page.
    let pulled = compact ? 0 : place.pulled
    ZStack(alignment: .topLeading) {
      // Dates across two years are long. The days name the places again, so the dates stay.
      ViewThatFits(in: .horizontal) {
        Text(facts())
        Text(facts(places: false)).minimumScaleFactor(0.8)
      }
      .font(tupaFont(14, .semibold, relativeTo: .footnote)).lineLimit(1)
      .frame(width: max(1, width - 64), height: 18, alignment: .leading)
      .opacity(1 - min(1, along * 1.6))
      .offset(x: 32, y: 12 - 30 * along)
      Text(plan.title).font(tupaFont(30, .bold, relativeTo: .title)).tracking(-0.5)
        .lineLimit(1).minimumScaleFactor(0.6)
        .frame(width: max(1, room / scale), height: 40, alignment: .leading)
        .scaleEffect(scale, anchor: .leading)
        // The middle of the toolbar lies 28 points above.
        .offset(x: mix(32, 72), y: mix(30, -48))
        .opacity(fits ? 1 : 1 - along)
        .accessibilityAddTraits(.isHeader)
        .background {
          Text(plan.title).font(tupaFont(30, .bold, relativeTo: .title)).tracking(-0.5)
            .fixedSize().hidden()
            .onGeometryChange(for: CGFloat.self) {
              $0.size.width
            } action: {
              wide = $0
            }
        }
      Text(plan.title).font(tupaFont(15, .bold, relativeTo: .subheadline))
        .lineLimit(2).minimumScaleFactor(0.8).multilineTextAlignment(.leading)
        .frame(width: between, height: 44, alignment: .leading)
        .offset(x: 72, y: -50)
        .opacity(fits ? 0 : max(0, along * 2 - 1))
        .accessibilityHidden(true)
    }
    .shadow(color: .shade.opacity(0.4), radius: 5)
    // Both lines travel as one.
    .geometryGroup()
    .offset(y: start + pulled)
    .animation(.smooth(duration: 0.36), value: entrance.named)
    .animation(.easeInOut(duration: reduceMotion ? 0.15 : 0.32), value: compact)
    .dynamicTypeSize(...DynamicTypeSize.xxLarge)
  }

  private func facts(places: Bool = true) -> String {
    // The faces in the toolbar say how many people there are.
    let facts = formats.facts(plan.trip, people: false)
    return ([formats.phase(plan.phase)] + (places ? facts : Array(facts.suffix(1))))
      // A line ends after a dot, never in the middle of a date. Something very long may break anywhere.
      .map { $0.count > 32 ? $0 : $0.replacing(" ", with: "\u{a0}") }
      .joined(separator: "\u{a0}· ")
  }
}

/// The rest of the trip beside its days. Each shows what is in it, not only its name.
private struct Tiles: View {
  let plan: TripPlan
  @Environment(Router.self) private var router
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    // Beside each other, very large text would lose the end of the sum.
    let layout =
      typeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
      : AnyLayout(HStackLayout(alignment: .top, spacing: 10))
    layout {
      let main = plan.spent.first
      tile(.money, .coin, main.map { formats.sum($0.minor, $0.currency) }) {
        if let main, let budget = plan.details.budgetMinor, budget > 0,
          main.currency == plan.details.currency
        {
          BudgetBar(part: Double(main.minor) / Double(budget), height: 5)
        }
      }
      tile(.ideas, .idea, plan.ideas.isEmpty ? nil : String(plan.ideas.count)) {}
      // What is still open is the number that asks for something.
      let left = plan.tasks.count { !$0.done }
      tile(.list, .list, left > 0 ? String(left) : nil, isDone: !plan.tasks.isEmpty) {}
    }
    .fixedSize(horizontal: false, vertical: true)
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
  }

  private func tile(
    _ page: TripPage, _ icon: TupaIcon, _ value: String?, isDone: Bool = false,
    @ViewBuilder more: () -> some View
  ) -> some View {
    Button {
      router.tripPage = page
    } label: {
      VStack(alignment: .leading, spacing: 5) {
        HStack(spacing: 6) {
          TupaIconView(icon).frame(width: 20, height: 20).foregroundStyle(.ink)
          Text(t("trip.\(page.rawValue)"))
            .font(tupaFont(14, .semibold, relativeTo: .footnote)).foregroundStyle(.muted)
            .lineLimit(1).minimumScaleFactor(0.8)
        }
        if value == nil, isDone {
          TupaIconView(.check).frame(width: 24, height: 24).foregroundStyle(.ink)
            .accessibilityLabel(t("trip.tasksDone"))
        } else {
          Text(value ?? t(page == .ideas ? "trip.noIdeas" : "trip.noExpenses"))
            .font(tupaFont(value == nil ? 16 : 19, .semibold)).monospacedDigit()
            .lineLimit(1).minimumScaleFactor(0.7)
        }
        more()
      }
      .padding(.vertical, 13).padding(.horizontal, 15)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .pageCard(radius: 24)
      .contentShape(.rect)
    }
    .buttonStyle(PressButton())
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
