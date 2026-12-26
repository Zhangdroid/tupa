import SwiftUI
import TripCore
import TupaAppUI
import TupaRecords
import TupaScenes
import TupaTokens
import TupaUI
import TupaWorld

@MainActor let formLabels = FormLabels(
  cancel: t("common.cancel"), save: t("common.save"), delete: t("common.delete"),
  failed: t("common.saveFailed"))

/// A new trip needs only a place. The place suggests the name, the local time, the money and the
/// photo. The top of the sheet already looks like the trip, and its name is typed right there.
struct TripForm: View {
  let plan: TripPlan?
  /// The trip that a new one repeats.
  let like: TripPlan?
  @Environment(RecordStore.self) private var store
  @Environment(Session.self) private var session
  @Environment(Router.self) private var router
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(Toasts.self) private var toasts
  @Environment(\.locale) private var locale
  @State private var places: [TripDestination]
  @State private var query = ""
  @State private var search = PlaceSearch(.destination)
  @State private var title: String
  @State private var start: Date?
  @State private var end: Date?
  @State private var showsCalendar = false
  /// The next tap in the calendar is the day of going home.
  @State private var ending = false
  @State private var names: [String] = []
  @State private var name = ""
  @State private var budget: String
  @State private var offered: [WorldPhoto] = []
  // Nil follows the first place.
  @State private var chosenPhoto: WorldPhoto??
  @State private var chosenScene: SceneChoice?
  /// Pictures of the person's own come before the photo.
  @State private var own: Backdrop?
  @State private var usesOwn: Bool
  /// The own picture as it came. A part of it can be chosen again and again.
  @State private var whole: OwnPicture?
  @State private var adjusts = false
  @State private var chosenZone: String?
  @State private var chosenCurrency: String?
  /// The place that the name of the trip spoke of. It follows the name until someone chooses one.
  @State private var guessed: TripDestination?
  @State private var pinned = false
  /// The picture has gone by, and the sheet lies under the bar.
  @State private var uncovered = false
  @State private var heroHeight: CGFloat = 290
  @Environment(\.colorScheme) private var scheme
  @State private var scrolled = false
  @State private var searchesPhotos = false
  /// A server without a photo service offers no search.
  @State private var offersPhotos = false
  @State private var photoQuery = ""
  @State private var foundNone = false
  @State private var problem: String?
  @State private var told = 0
  @State private var choosing: ChoiceSheet.Question?
  @FocusState private var focus: Field?

  private enum Field: Hashable { case title, place, photos, person, budget }

  struct Left: Equatable {
    var places: [TripDestination]
    var query = ""
    var title: String
    var start: Date?
    var end: Date?
    var names: [String] = []
    var name = ""
    var budget: String
    var photo: WorldPhoto??
    var scene: SceneChoice?
    var own: Backdrop?
    var usesOwn: Bool
    var zone: String?
    var currency: String?
  }
  /// What was in it at first.
  @State private var before: Left
  @State private var done = false

  init(plan: TripPlan?, like: TripPlan? = nil, said: SaidTrip? = nil, left: Left? = nil) {
    (self.plan, self.like) = (plan, like)
    let from = plan ?? like
    let known = from?.details
    // A name that nobody typed keeps following the places and the dates.
    let automatic = from.map {
      defaultTitle($0.destinations, startDay: $0.details.startDay, in: $0.timeZone)
    }
    let own = plan?.assetId == nil ? nil : plan?.trip.backdrop
    let amount = known?.budgetMinor.flatMap { minor in
      known?.currency.map { amountText(minor, $0) }
    }
    let again = like.flatMap { $0.details.nextTime(after: Date.now.day(in: $0.timeZone)) }
    let before = Left(
      places: from?.destinations ?? [], query: said?.place ?? "",
      title: from.map { $0.title == automatic ? "" : $0.title } ?? "",
      start: (said?.startDay ?? again?.start ?? known?.startDay)?.date,
      end: (said?.endDay ?? again?.end ?? known?.endDay ?? known?.startDay)?.date,
      names: like.map { like in like.people.filter { $0.id != like.me?.id }.map(\.name) } ?? [],
      budget: amount ?? "",
      // Nothing was chosen for a trip that only waits for its photo.
      photo: from.flatMap { $0.photo == nil && !$0.drawn ? nil : .some($0.photo) },
      scene: from?.scene, own: own, usesOwn: own != nil)
    _before = State(initialValue: before)
    let now = left ?? before
    _places = State(initialValue: now.places)
    _query = State(initialValue: now.query)
    _title = State(initialValue: now.title)
    _start = State(initialValue: now.start)
    _end = State(initialValue: now.end)
    _names = State(initialValue: now.names)
    _name = State(initialValue: now.name)
    _budget = State(initialValue: now.budget)
    _chosenPhoto = State(initialValue: now.photo)
    _chosenScene = State(initialValue: now.scene)
    _own = State(initialValue: now.own)
    _usesOwn = State(initialValue: now.usesOwn)
    _chosenZone = State(initialValue: now.zone)
    _chosenCurrency = State(initialValue: now.currency)
  }

  /// What closing now would lose.
  private var left: Left? {
    let now = Left(
      places: places, query: query, title: title, start: start, end: end, names: names, name: name,
      budget: budget, photo: chosenPhoto, scene: chosenScene, own: own, usesOwn: usesOwn,
      zone: chosenZone, currency: chosenCurrency)
    return done || now == before ? nil : now
  }

  private var typed: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }
  /// Text that is still in the field counts, because people expect the main button to include it.
  private var all: [TripDestination] { places + placesIn(query, locale: locale).map { .init(name: $0) } }
  private var first: TripDestination? { all.first }
  private var guess: PlaceGuess? { first.flatMap { PlaceGuess($0.name) } }
  private var scene: SceneChoice { chosenScene ?? guess?.scene ?? .arch }
  private var from: TripPlan? { plan ?? like }
  /// Another first place brings its own time and money.
  private var kept: TripDetails? {
    first?.name == from?.destinations.first?.name ? from?.details : nil
  }
  private var zone: String {
    chosenZone ?? kept?.timeZone ?? first?.timeZone ?? guess?.timeZone ?? from?.details.timeZone
      ?? TimeZone.current.identifier
  }
  private var currency: String {
    chosenCurrency ?? kept?.currency ?? first?.currency ?? guess?.currency
      ?? from?.details.currency ?? preferences.homeCurrency
  }
  private var photo: WorldPhoto? { usesOwn ? nil : chosenPhoto ?? offered.widest }
  private var backdrop: Backdrop? { usesOwn ? own : photo.map(Backdrop.photo) }
  private var photos: [WorldPhoto] {
    // The own photo and the chosen one stay, whatever a later search finds.
    let kept = [from?.photo, photo].compactMap(\.self).filter { one in
      !offered.contains { $0.id == one.id }
    }
    return (kept.first?.id == kept.last?.id ? Array(kept.prefix(1)) : kept) + offered
  }
  private var suggested: String {
    defaultTitle(
      all, startDay: start.map(Day.init(utc:)), in: TimeZone(identifier: zone) ?? .current)
  }

  private var motion: Animation? { reduceMotion ? nil : .smooth(duration: 0.38) }

  var body: some View {
    NavigationStack {
      ScrollViewReader { reader in
        ScrollView {
          VStack(alignment: .leading, spacing: 22) {
            hero.padding(.horizontal, -20).id("top")
              .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { heroHeight = $0 }
            backgrounds
            destinations
            dates
            if like != nil {
              Text(t("form.onceMore")).font(tupaFont(14, relativeTo: .footnote))
                .foregroundStyle(.muted)
            }
            people
            details
            if let plan {
              HoldButton(t("common.deleteHold")) {
                dismiss()
                remove(plan)
              }
              .frame(maxWidth: .infinity)
            }
          }
          .padding(.horizontal, 20).padding(.bottom, 32)
          .animation(motion, value: places)
          .animation(motion, value: names)
          .animation(motion, value: showsCalendar)
          .animation(motion, value: photos.map(\.id))
          .animation(motion, value: searchesPhotos)
          .animation(motion, value: start == nil)
        }
        .scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
        .ignoresSafeArea(edges: .top)
        .onScrollGeometryChange(for: Bool.self) {
          $0.contentOffset.y + $0.contentInsets.top > 20
        } action: { _, now in
          withAnimation(reduceMotion ? nil : .smooth(duration: 0.24)) { scrolled = now }
        }
        .onScrollGeometryChange(for: Bool.self) {
          $0.contentOffset.y + $0.contentInsets.top > 110
        } action: { _, now in
          withAnimation(reduceMotion ? nil : .smooth(duration: 0.24)) { pinned = now }
        }
        .onScrollGeometryChange(for: Bool.self) {
          // From here the buttons of the bar stand over the sheet.
          $0.contentOffset.y + $0.contentInsets.top > heroHeight - 48
        } action: { _, now in
          withAnimation(reduceMotion ? nil : .smooth(duration: 0.24)) { uncovered = now }
        }
        .onChange(of: focus) {
          guard focus == .place else { return }
          // The suggestions need the room above the keyboard.
          withAnimation(motion) { reader.scrollTo("places", anchor: .top) }
        }
        .onChange(of: places.first?.name) { _, name in
          // The picture of the first place comes into view. Another order moves nothing.
          guard name != nil, places.count == 1, focus == nil else { return }
          withAnimation(motion) { reader.scrollTo("top", anchor: .top) }
        }
      }
      .overlay(alignment: .top) { bar }
      .safeAreaInset(edge: .bottom, spacing: 0) { FormProblem(problem: $problem, told: told) }
      .animation(TupaTokens.Motion.morph, value: problem)
      .toolbar(.hidden, for: .navigationBar)
    }
    .font(tupaFont(17)).foregroundStyle(.ink).tint(.ink)
    .glassSheet(calm: true)
    .presentationDragIndicator(.hidden)
    .presentationDetents([.large])
    .sheet(item: $choosing) {
      ChoiceSheet(question: $0).preferredColorScheme(router.open == nil ? nil : .dark)
    }
    .modifier(SaysUnsaved(left: left))
    .onChange(of: query) {
      // Several places in one line are not the name of one.
      search.look(for: placesIn(query, locale: locale).count > 1 ? "" : query)
    }
    .task(id: places.first) { await findPhotos() }
    .task(id: title) { await guessPlace() }
  }

  /// Always in reach. Once the picture has gone by, it carries the name.
  private var bar: some View {
    HStack(spacing: 12) {
      Button { dismiss() } label: {
        IconLabel(t("common.cancel"), .close, size: 24).frame(width: 30, height: 30)
      }
      .buttonStyle(.glass).buttonBorderShape(.circle)
      Text(
        pinned && !name(of: title).isEmpty
          ? name(of: title) : t(plan == nil ? "form.newTrip" : "form.editTrip")
      )
        .font(tupaFont(17, .semibold)).lineLimit(1).minimumScaleFactor(0.7)
        .contentTransition(.opacity).frame(maxWidth: .infinity)
        .shadow(color: .shade.opacity(scrolled ? 0 : 0.4), radius: 5)
        .accessibilityAddTraits(.isHeader)
      Button(action: submit) {
        IconLabel(t("common.save"), .check, size: 24).foregroundStyle(first == nil ? .ink.opacity(0.85) : .onInk)
          .frame(width: 30, height: 30)
      }
      .buttonStyle(.glassProminent).buttonBorderShape(.circle).waits(first == nil)
    }
    .padding(.horizontal, 20).padding(.top, 18).padding(.bottom, 12)
    .background {
      // The photo moves under the title as soon as it scrolls.
      if scrolled {
        Rectangle().fill(.ultraThinMaterial)
          .mask {
            LinearGradient(
              stops: [
                .init(color: .shade, location: 0.78), .init(color: .shade.opacity(0), location: 1),
              ], startPoint: .top, endPoint: .bottom)
          }
          .padding(.bottom, -16).allowsHitTesting(false).transition(.opacity)
      }
    }
    .foregroundStyle(.ink).tint(.ink)
    // Over the picture it is dark. Over the sheet it looks like the sheet.
    .environment(\.colorScheme, uncovered ? scheme : .dark)
  }

  /// What the trip is called, also when nobody typed it.
  private func name(of title: String) -> String {
    let own = title.trimmingCharacters(in: .whitespacesAndNewlines)
    return own.isEmpty ? suggested : own
  }

  /// The top of the trip as it will look.
  private var hero: some View {
    let shown = name(of: title)
    return VStack(alignment: .leading, spacing: 6) {
      Spacer(minLength: 126)
      HStack(spacing: 6) {
        TupaIconView(.edit).frame(width: 16, height: 16)
        Text(t("form.tripTitle")).font(tupaFont(13, .semibold, relativeTo: .caption))
      }
      .accessibilityHidden(true)
      TextField(
        t("form.tripTitle"), text: $title,
        prompt: Text(shown.isEmpty ? t("form.nameTrip") : shown).foregroundStyle(Color.onPhoto),
        axis: .vertical
      )
      .accessibilityLabel(t("form.tripTitle"))
      .font(tupaFont(shown.count > 16 ? 30 : 36, .bold, relativeTo: .largeTitle)).tracking(-0.6)
      .lineLimit(1...3).focused($focus, equals: .title).submitLabel(.done).tint(.onPhoto)
      .onChange(of: title) {
        // The return key ends typing, because a name has one line.
        guard title.contains("\n") else { return }
        title = title.replacingOccurrences(of: "\n", with: " ")
        focus = nil
      }
      if let start {
        Text(formats.range(Day(utc: start), Day(utc: end ?? start)))
          .font(tupaFont(15, .semibold, relativeTo: .subheadline))
          .contentTransition(.numericText()).transition(.opacity)
      }
    }
    .shadow(color: .shade.opacity(0.4), radius: 5)
    .foregroundStyle(.onPhoto)
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, 20).padding(.top, 18).padding(.bottom, 24)
    .frame(minHeight: 290)
    .contentShape(.rect)
    .onTapGesture { focus = .title }
    .background {
      ZStack {
        PhotoPicture(backdrop) { SceneCover(scene.rawValue, .wide).id(scene).transition(.opacity) }
          .id(backdrop?.id ?? "").transition(.opacity)
      }
      .animation(reduceMotion ? nil : .smooth(duration: 0.42), value: backdrop?.id)
      .animation(reduceMotion ? nil : .smooth(duration: 0.42), value: scene)
      .overlay {
        LinearGradient(
          stops: [
            .init(color: .shade.opacity(0.4), location: 0),
            .init(color: .shade.opacity(0.06), location: 0.36),
            .init(color: .shade.opacity(0.7), location: 1),
          ], startPoint: .top, endPoint: .bottom)
      }
      // Pulled down, the picture grows instead of leaving the bar on the bare sheet.
      .visualEffect { picture, place in
        let pulled = max(0, place.frame(in: .scrollView).minY)
        return picture.scaleEffect(1 + pulled / max(1, place.size.height), anchor: .bottom)
      }
    }
    .environment(\.colorScheme, .dark)
  }

  /// Photos of the place first, then the drawings.
  private var backgrounds: some View {
    VStack(alignment: .leading, spacing: 12) {
      if !photos.isEmpty || searchesPhotos {
        HStack {
          caption("form.photo")
          Spacer()
          if offersPhotos {
            Button {
              searchesPhotos.toggle()
              focus = searchesPhotos ? .photos : nil
            } label: {
              HStack(spacing: 6) {
                TupaIconView(searchesPhotos ? .close : .search).frame(width: 18, height: 18)
                Text(t(searchesPhotos ? "common.close" : "form.searchPhotos"))
                  .font(tupaFont(14, .semibold, relativeTo: .footnote)).buttonWords()
              }
              .frame(minHeight: 44).contentShape(.rect).padding(.vertical, -8)
            }
            .buttonStyle(.plain)
          }
        }
        if searchesPhotos {
          TextField(t("form.searchPhotos"), text: $photoQuery, prompt: hint("form.searchPhotos"))
            .focused($focus, equals: .photos).submitLabel(.search).autocorrectionDisabled()
            .onSubmit { Task { await searchPhotos() } }
            .formField()
            .transition(.opacity)
          if foundNone { Text(t("form.noPhotos")).foregroundStyle(.muted).transition(.opacity) }
        }
      }
      // The photos and the drawings are one choice.
      strip {
        OwnPhotoButton { picture in
          guard let picture else { return toasts.show(t("photo.unreadable")) }
          (own, usesOwn, whole) = (.new(picture), true, picture)
        } label: {
          VStack(spacing: 6) {
            TupaIconView(.camera).frame(width: 24, height: 24)
            Text(t("photo.own")).font(tupaFont(13, .semibold, relativeTo: .caption))
              .multilineTextAlignment(.center)
          }
          .padding(.horizontal, 6).frame(width: 104, height: 74)
          .background(.formField, in: .rect(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(PressButton())
        if let own {
          option(t("photo.own"), on: usesOwn) {
            PhotoPicture(own) { Color.clear }.id(own.id)
          } choose: {
            usesOwn = true
          }
        }
        ForEach(Array(photos.enumerated()), id: \.element.id) { index, one in
          option(
            one.alt ?? t("photo.number", ["number": index + 1]), on: photo?.id == one.id
          ) {
            WebPicture(one.address(width: 480)).background(.field)
          } choose: {
            (chosenPhoto, usesOwn) = (.some(one), false)
          }
        }
        ForEach(SceneChoice.allCases, id: \.self) { one in
          option(
            t("form.drawingOf", ["scene": t("scene.\(one.rawValue)")]),
            on: backdrop == nil && scene == one
          ) {
            SceneCover(one.rawValue, .wide)
          } choose: {
            (chosenPhoto, usesOwn) = (.some(nil), false)
            chosenScene = one
          }
        }
      }
      if let photo { PhotoCredit(photo, t).transition(.opacity) }
      if usesOwn {
        Button(t("photo.adjust")) { Task { await adjust() } }
          .font(tupaFont(15, .semibold, relativeTo: .subheadline))
          .buttonStyle(.plain).frame(minHeight: 44).contentShape(.rect)
      }
    }
    .sheet(isPresented: $adjusts) {
      if let whole {
        MiddleSheet(whole, labels: formLabels, t) { part in own = .new(part) }
      }
    }
    .sensoryFeedback(.selection, trigger: backdrop?.id)
    .sensoryFeedback(.selection, trigger: chosenScene)
  }
  /// The picture that the trip has already comes from its file.
  private func adjust() async {
    if whole == nil, case .file(let hash, let zone) = own {
      whole = await store.file(hash, in: zone).flatMap { OwnPicture($0) }
    }
    if whole == nil { toasts.show(t("photo.unreadable")) } else { adjusts = true }
  }
  private func strip(@ViewBuilder _ content: () -> some View) -> some View {
    ScrollView(.horizontal) { HStack(spacing: 10) { content() }.padding(.vertical, 4) }
      .contentMargins(.horizontal, 20, for: .scrollContent)
      .scrollIndicators(.hidden).scrollClipDisabled().softEnds()
      .padding(.horizontal, -20).padding(.vertical, -4)
  }
  private func option(
    _ label: String, on: Bool, @ViewBuilder picture: () -> some View,
    choose: @escaping () -> Void
  ) -> some View {
    Button(action: choose) {
      picture().frame(width: 104, height: 74)
        .clipShape(.rect(cornerRadius: 14, style: .continuous))
        .overlay {
          RoundedRectangle(cornerRadius: 17, style: .continuous)
            .strokeBorder(.ink, lineWidth: 2).padding(-3).opacity(on ? 1 : 0)
        }
        .overlay {
          TupaIconView(.check).frame(width: 14).foregroundStyle(.onInk)
            .frame(width: 24, height: 24).background(.ink, in: .circle)
            .scaleEffect(on ? 1 : 0.5).opacity(on ? 1 : 0)
        }
        .animation(TupaTokens.Motion.lift, value: on)
    }
    .buttonStyle(PressButton())
    .accessibilityLabel(label).accessibilityAddTraits(on ? .isSelected : [])
  }

  private func caption(_ key: String) -> some View {
    FormCaption(t(key))
  }

  private var destinations: some View {
    VStack(alignment: .leading, spacing: 12) {
      caption("form.destination")
      placeRows
      VStack(spacing: 0) {
        HStack(spacing: 12) {
          TupaIconView(places.isEmpty ? .pin : .plus).frame(width: 22).foregroundStyle(.muted)
          TextField(
            t("form.destination"), text: $query,
            prompt: places.isEmpty ? hint("form.destinationExample") : hint("common.add")
          )
          .accessibilityLabel(t("form.destination"))
          .focused($focus, equals: .place).submitLabel(.done).autocorrectionDisabled()
          .onSubmit {
            places = all
            query = ""
          }
        }
        .frame(minHeight: 52)
        PlaceRows(search, choose: add).padding(.vertical, 8)
          .transition(.opacity)
      }
      .padding(.horizontal, 16)
      .background(.formField, in: .rect(cornerRadius: 20, style: .continuous))
      .animation(motion, value: search.items.map(\.id))
      .overlay(alignment: .top) {
        // The bar and the caption take this much, so the field stops below them.
        Color.clear.frame(height: 120).id("places").allowsHitTesting(false)
          .alignmentGuide(.top) { $0[.bottom] }
      }
    }
  }

  /// The first place gives the trip its name, its photo and its clock. Dragging changes the order.
  @ViewBuilder private var placeRows: some View {
    if #available(iOS 27, *), places.count > 1 {
      VStack(spacing: 10) {
        ForEach(places, id: \.self) { placeRow($0, drags: true) }.reorderable()
      }
      .reorderContainer(for: TripDestination.self, itemID: \.self) { change in
        var next = places.filter { !change.sources.contains($0) }
        let at =
          switch change.destination.position {
          case .before(let place): next.firstIndex(of: place) ?? next.endIndex
          case .end: next.endIndex
          }
        next.insert(contentsOf: places.filter(change.sources.contains), at: at)
        places = next
      }
    } else {
      ForEach(places, id: \.self) { placeRow($0, drags: false) }
    }
  }

  private func placeRow(_ place: TripDestination, drags: Bool) -> some View {
    HStack(spacing: 12) {
      TupaIconView(.pin).frame(width: 22)
      VStack(alignment: .leading, spacing: 4) {
        Text(place.name).font(tupaFont(17, .semibold))
        if let detail = place.detail {
          Text(detail).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        }
      }
      Spacer(minLength: 0)
      if !drags, place != places.first {
        Button { lead(place) } label: {
          IconLabel(t("form.firstPlace"), .arrowUp, size: 22).frame(width: 40, height: 44)
        }
        .buttonStyle(.plain).foregroundStyle(.muted)
      }
      Button {
        guessed = nil
        places.removeAll { $0 == place }
      } label: {
        IconLabel(t("form.removePlace", ["name": place.name]), .close, size: 22)
          .frame(width: 40, height: 44)
      }
      .buttonStyle(.plain).foregroundStyle(.muted)
      if drags { Grip().padding(.trailing, 12) }
    }
    .formField(end: 4)
    .contentShape(.dragPreview, .rect(cornerRadius: 20, style: .continuous))
    .accessibilityActions {
      if place != places.first { Button(t("form.firstPlace")) { lead(place) } }
    }
    .transition(reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 0.96)))
  }
  private func lead(_ place: TripDestination) {
    places = [place] + places.filter { $0 != place }
  }

  private var people: some View {
    let all = (plan?.people.map(\.name) ?? [t("form.me")]) + names
    let known = all.count - names.count
    return VStack(alignment: .leading, spacing: 10) {
      caption("form.withPeople")
      ScrollView(.horizontal) {
        HStack(alignment: .top, spacing: 14) {
          ForEach(Array(all.enumerated()), id: \.offset) { index, one in
            VStack(spacing: 6) {
              Face(one, index: index, side: 48)
                .overlay(alignment: .topTrailing) {
                  if index >= known {
                    Button { names.remove(at: index - known) } label: {
                      IconLabel(t("form.remove", ["name": one]), .close, size: 14)
                        .frame(width: 22, height: 22).background(.surface, in: .circle)
                        .padding(8).contentShape(.rect)
                    }
                    .buttonStyle(.plain).offset(x: 13, y: -13)
                  }
                }
              Text(one).font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted)
            }
            .frame(minWidth: 52)
            .transition(reduceMotion ? .opacity : .scale(scale: 0.6).combined(with: .opacity))
          }
        }
        .padding(.vertical, 4)
      }
      .contentMargins(.horizontal, 20, for: .scrollContent)
      .scrollIndicators(.hidden).scrollClipDisabled().softEnds().padding(.horizontal, -20)
      TextField(t("form.addPerson"), text: $name, prompt: hint("form.addPerson"))
        .focused($focus, equals: .person).submitLabel(.done)
        .onSubmit {
          names += namesIn(name)
          name = ""
        }
        .formField()
    }
  }

  private func submit() {
    do {
      problem = try save()
      if problem == nil {
        done = true
        return dismiss()
      }
    } catch {
      problem = t("common.saveFailed")
    }
    AccessibilityNotification.Announcement(problem!).post()
    told += 1
  }

  /// A name such as "Lisbon" already says where the trip goes.
  private func guessPlace() async {
    let words = title.trimmingCharacters(in: .whitespacesAndNewlines)
    guard plan == nil, typed.isEmpty, places.isEmpty || places == [guessed].compactMap(\.self)
    else { return }
    if let guessed, words.localizedCaseInsensitiveCompare(guessed.name) != .orderedSame {
      (places, self.guessed) = ([], nil)
    }
    guard guessed == nil, (2...48).contains(words.count), words.split(separator: " ").count <= 5
    else { return }
    try? await Task.sleep(for: .milliseconds(650))
    guard !Task.isCancelled, let found = await PlaceSearch.named(words), !Task.isCancelled,
      places.isEmpty, typed.isEmpty
    else { return }
    var place = TripDestination(name: found.name, detail: found.detail)
    place.fill(found)
    (places, guessed) = ([place], place)
  }

  /// The place counts at once. What the map knows about it follows.
  private func add(_ item: PlaceSearch.Item) {
    let parts = item.title.split { ",，".contains($0) }
      .map { $0.trimmingCharacters(in: .whitespaces) }
    let rest = parts.dropFirst().joined(separator: ", ")
    // Many places share a name, so the state stays with it: "ME, United States".
    let detail = [rest, item.detail].filter { !$0.isEmpty }.joined(separator: ", ")
    var place = TripDestination(
      name: parts.first ?? item.title, detail: detail.isEmpty ? nil : detail)
    let before = place
    places.append(place)
    query = ""
    focus = nil
    Task {
      guard let found = await search.find(item),
        let index = places.firstIndex(of: before)
      else { return }
      place.fill(found)
      places[index] = place
    }
  }

  private func searchPhotos() async {
    let words = photoQuery.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !words.isEmpty else { return }
    let found = await session.world.photos(of: words)
    foundNone = found.isEmpty
    if !found.isEmpty { offered = found }
  }

  private func findPhotos() async {
    offersPhotos = await session.world.offersPhotos()
    guard let place = places.first else { return offered = [] }
    let found = await session.world.photos(of: place.searchName)
    if !Task.isCancelled { offered = found }
  }

  private var dates: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(alignment: .firstTextBaseline) {
        caption("form.dates")
        Spacer()
        if let start, let last = end ?? self.start {
          Text(t("form.nights", ["count": Day(utc: start).days(until: Day(utc: last))]))
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
            .contentTransition(.numericText())
        }
      }
      HStack(spacing: 8) {
        tile("form.arrive", start, ends: false)
        TupaIconView(.right).frame(width: 18, height: 18).foregroundStyle(.muted)
        tile("form.goHome", end ?? start, ends: true)
      }
      if showsCalendar {
        VStack(spacing: 8) {
          DateRangeCalendar(start: $start, end: $end, ending: $ending, locale: locale)
          if start != nil {
            Button(t("form.noDates")) {
              (start, end, ending, showsCalendar) = (nil, nil, false, false)
            }
              .buttonStyle(QuietButton())
          }
        }
        .padding(14)
        .background(.formField, in: .rect(cornerRadius: 24, style: .continuous))
        .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))
      }
      if let datesNote {
        VStack(alignment: .leading, spacing: 4) {
          Text(t(datesNote.moves ? "form.moved" : "form.stayed"))
          if let titles = datesNote.rebook { Text(t("form.rebook", ["titles": titles])) }
          if let titles = datesNote.leftOut { Text(t("form.leftOut", ["titles": titles])) }
        }
        .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        .transition(.opacity)
      }
    }
  }
  /// Both open the same calendar. The one that the next tap there fills has a ring.
  private func tile(_ label: String, _ date: Date?, ends: Bool) -> some View {
    let chosen = showsCalendar && ending == ends
    return Button {
      focus = nil
      // Without an arrival there is no day to go home from.
      if start == nil, ends { (ending, showsCalendar) = (false, true) } else {
        (showsCalendar, ending) = (!chosen, ends)
      }
    } label: {
      VStack(alignment: .leading, spacing: 5) {
        HStack(spacing: 6) {
          TupaIconView(.calendar).frame(width: 16, height: 16)
          Text(t(label)).font(tupaFont(14, .semibold, relativeTo: .footnote))
        }
        .foregroundStyle(.muted)
        if let date {
          Text(formats.day(Day(utc: date))).font(tupaFont(24, .bold, relativeTo: .title2))
            .tracking(-0.3).contentTransition(.numericText())
          Text(formats.weekday(Day(utc: date)))
            .font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
        } else {
          Text(t("form.noDates")).font(tupaFont(17, .semibold)).frame(minHeight: 48)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading).padding(15)
      .background(.formField, in: .rect(cornerRadius: 20, style: .continuous))
      .overlay {
        RoundedRectangle(cornerRadius: 20, style: .continuous)
          .strokeBorder(.ink, lineWidth: 1.5).opacity(chosen ? 1 : 0)
      }
      .animation(TupaTokens.Motion.lead, value: chosen)
    }
    .buttonStyle(PressButton())
  }

  private var details: some View {
    VStack(spacing: 10) {
      choice("form.currency", .coin, currency, kinds: currencies) { chosenCurrency = $0 }
      choice("form.timeZone", .clock, Self.city(of: zone), chosen: zone, kinds: zones) {
        chosenZone = $0
      }
      HStack(spacing: 12) {
        TupaIconView(.receipt).frame(width: 22)
        Text(t("form.budget"))
        TextField(t("form.budget"), text: $budget, prompt: hint("common.optional"))
          .accessibilityLabel(t("form.budget"))
          .focused($focus, equals: .budget)
          .keyboardType(.decimalPad).multilineTextAlignment(.trailing).cursorAtTheEnd()
      }
      .formField()
    }
  }
  /// A long list opens in a sheet of its own.
  private func choice(
    _ label: String, _ icon: TupaIcon, _ value: String, chosen: String? = nil,
    kinds: @escaping () -> [ChoiceSheet.Item], choose: @escaping (String) -> Void
  ) -> some View {
    Button {
      focus = nil
      choosing = .init(title: t(label), chosen: chosen ?? value, load: kinds, choose: choose)
    } label: {
      HStack(spacing: 12) {
        TupaIconView(icon).frame(width: 22)
        // Two short texts share a line. Where they do not fit, one stands under the other.
        ViewThatFits(in: .horizontal) {
          HStack(spacing: 0) {
            Text(t(label)).lineLimit(1)
            Spacer(minLength: 16)
            Text(value).foregroundStyle(.muted).lineLimit(1)
          }
          VStack(alignment: .leading, spacing: 4) {
            Text(t(label))
            Text(value).foregroundStyle(.muted)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        TupaIconView(.right).frame(width: 18, height: 18).foregroundStyle(.muted)
      }
      .formField()
    }
    .buttonStyle(PressButton())
  }

  private func currencies() -> [ChoiceSheet.Item] {
    Locale.commonISOCurrencyCodes.map {
      .init(id: $0, name: formats.locale.localizedString(forCurrencyCode: $0) ?? $0, detail: $0)
    }
    .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
  }
  /// Cities by name, each with what its time is called. The list of iOS lacks some older names that
  /// a record may hold.
  private func zones() -> [ChoiceSheet.Item] {
    let known = TimeZone.knownTimeZoneIdentifiers
    return (known.contains(zone) ? known : known + [zone]).map {
      .init(
        id: $0, name: Self.city(of: $0),
        detail: TimeZone(identifier: $0)?.localizedName(for: .generic, locale: formats.locale) ?? $0)
    }
    .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
  }

  /// "Los Angeles" for America/Los_Angeles. The list has the whole name.
  private static func city(of zone: String) -> String {
    (zone.split(separator: "/").last.map(String.init) ?? zone)
      .replacingOccurrences(of: "_", with: " ")
  }

  /// What new dates do to the plans, said before anyone saves them.
  private var datesNote: DatesNote? {
    guard let plan, let start else { return nil }
    var next = TripDetails()
    (next.startDay, next.endDay) = (Day(utc: start), Day(utc: end ?? start))
    return plan.datesNote(next)
  }

  private func save() throws -> String? {
    guard let first else { return t("error.destination") }
    let money = budget.trimmingCharacters(in: .whitespaces)
    let budgetMinor = parseAmount(money, currency)
    if !money.isEmpty, budgetMinor == nil { return t("error.budget") }

    // What this form does not show stays, such as the currency to settle in.
    var details = plan?.details ?? TripDetails()
    details.destination = [first.name, first.detail].compactMap(\.self).joined(separator: ", ")
    details.destinations = all
    details.startDay = start.map(Day.init(utc:))
    details.endDay = (end ?? start).map(Day.init(utc:))
    details.timeZone = zone
    details.currency = currency
    details.budgetMinor = budgetMinor
    let typedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
    var input = TripInput(
      title: typedTitle.isEmpty ? suggested : typedTitle, details: details, scene: scene,
      photo: photo, drawn: !usesOwn && chosenPhoto == .some(nil))
    if usesOwn {
      if case .new(let picture) = own { input.own = (picture.file, TripCover(picture)) } else {
        input.keepsOwn = true
      }
    }
    if let photo, photo.id != plan?.photo?.id { session.world.use(photo) }
    // A name still in the field counts: people expect the main button to include it.
    let people = names + namesIn(name)
    if let plan {
      if let undo = try store.updateTrip(plan, input) {
        toasts.show(t("form.newDates"), undoLabel: t("common.undo")) { try? undo() }
      }
      try store.addPeople(people, to: plan.trip)
    } else {
      let trip = try store.createTrip(input, people: [t("form.me")] + people)
      if let like { try store.fill(trip.zoneId, from: like, on: details) }
      router.enter(trip.id)
    }
    return nil
  }

  private func remove(_ plan: TripPlan) {
    do {
      let undo = try store.removeTrip(plan)
      done = true
      router.open = nil
      toasts.show(t("common.deleted"), undoLabel: t("common.undo")) { try? undo() }
    } catch {
      toasts.show(t("common.saveFailed"))
    }
  }
}

/// One out of a long list. It opens at the choice made before, finds others by name and closes after
/// a tap.
private struct ChoiceSheet: View {
  struct Item: Identifiable {
    let id: String
    let name: String
    let detail: String
  }
  struct Question: Identifiable {
    let title: String
    let chosen: String
    let load: () -> [Item]
    let choose: (String) -> Void
    var id: String { title }
  }
  let question: Question
  @Environment(\.dismiss) private var dismiss
  @State private var items: [Item] = []
  @State private var query = ""
  @FocusState private var searches: Bool

  private var found: [Item] {
    let words = query.trimmingCharacters(in: .whitespaces)
    guard !words.isEmpty else { return items }
    let id = words.replacingOccurrences(of: " ", with: "_")
    return items.filter {
      $0.name.localizedStandardContains(words) || $0.detail.localizedStandardContains(words)
        || $0.id.localizedStandardContains(id)
    }
  }

  var body: some View {
    GlassSheet(question.title, close: t("common.close")) {
      ScrollViewReader { reader in
        List(found, rowContent: row)
          .listStyle(.plain).scrollContentBackground(.hidden)
          .contentMargins(.top, 12, for: .scrollContent)
          .scrollDismissesKeyboard(.interactively)
          .onChange(of: items.isEmpty) { reader.scrollTo(question.chosen, anchor: .center) }
          .scrolls(
            below: SearchField(question.title, text: $query, isActive: $searches)
              .padding(.horizontal, 20).padding(.top, 8))
      }
    }
    .presentationDetents([.large])
    .onAppear { if items.isEmpty { items = question.load() } }
  }

  private func row(_ item: Item) -> some View {
    let isChosen = item.id == question.chosen
    return HStack(spacing: 12) {
      VStack(alignment: .leading, spacing: 4) {
        Text(item.name).foregroundStyle(.ink)
        Text(item.detail).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
      }
      Spacer(minLength: 0)
      if isChosen { TupaIconView(.check).frame(width: 22, height: 22).foregroundStyle(.ink) }
    }
    .contentShape(.rect)
    // A button would also take a finger that only slides across it.
    .onTapGesture {
      question.choose(item.id)
      dismiss()
    }
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(isChosen ? [.isButton, .isSelected] : .isButton)
    .listRowBackground(Color.clear).listRowSeparatorTint(.line)
    .listRowInsets(.horizontal, 20)
  }
}

/// Says that a row can be dragged.
private struct Grip: View {
  var body: some View {
    VStack(spacing: 4) { ForEach(0..<3, id: \.self) { _ in Capsule().frame(width: 16, height: 1.5) } }
      .foregroundStyle(.muted).accessibilityHidden(true)
  }
}

extension TripDestination {
  fileprivate mutating func fill(_ found: FoundPlace) {
    (latitude, longitude) = (found.latitude, found.longitude)
    (country, timeZone, currency) = (found.country, found.timeZone, found.currency)
  }
}

extension View {
  /// One row of a form that is not a list.
  fileprivate func formField(end: CGFloat = 16) -> some View {
    padding(.leading, 16).padding(.trailing, end).padding(.vertical, 6)
      .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
      .background(.formField, in: .rect(cornerRadius: 20, style: .continuous))
  }
}

extension Day {
  static var today: Day { Date.now.day(in: .current) }
}
