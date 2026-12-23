#if os(iOS)
  import SwiftUI
  import TupaIcons
  import TupaTokens
  import TupaUI

  /// What a person chooses once for all of their apps and devices. Put it in the settings.
  public struct PreferencesSection: View {
    @Environment(AccountStore.self) private var account
    @Environment(Preferences.self) private var preferences
    @Environment(\.locale) private var locale
    @Environment(\.openURL) private var openURL
    public init() {}

    public var body: some View {
      VStack(alignment: .leading, spacing: 16) {
        CardTitle(
          accountText("Your preferences"),
          account.user == nil
            ? accountText("Sign in to use them in every Tupa app.")
            : accountText("For every Tupa app, on all your devices."))
        segments(
          .colors, accountText("Colors"), .palette,
          [("light", accountText("Light")), ("dark", accountText("Dark"))])
        Tiles()
        // iOS keeps the language of each app in its own settings.
        SettingRow(Text(accountText("Language")), icon: .talk) {
          Button {
            openURL(URL(string: UIApplication.openSettingsURLString)!)
          } label: {
            HStack(spacing: 6) {
              Text(
                verbatim: locale.localizedString(
                  forIdentifier: Bundle.main.preferredLocalizations.first ?? "en") ?? "")
              // It leads out of the app, and the menu below it does not.
              TupaIconView(.down).frame(width: 18, height: 18).rotationEffect(.degrees(-90))
            }
          }
          .buttonStyle(SoftButton())
        }
        menu(
          .currency, accountText("Currency"), .coin,
          auto: "\(locale.localizedString(forCurrencyCode: preferences.homeCurrency) ?? preferences.homeCurrency)",
          Preferences.currencies.map { ($0, "\(locale.localizedString(forCurrencyCode: $0) ?? $0)") })
        if Self.byDevice.contains(where: { preferences[$0] != nil }) {
          Button {
            for key in Self.byDevice { preferences[key] = nil }
          } label: {
            Text(accountText("Go by this device again")).frame(maxWidth: .infinity)
          }
          .buttonStyle(SoftButton())
          .transition(.opacity)
        }
      }
      .card()
      .animation(TupaTokens.Motion.morph, value: Self.byDevice.map { preferences[$0] })
    }

    /// These have no choice "Auto" of their own.
    private static let byDevice: [Preferences.Key] = [.weekStart, .clock, .temperature]

    private typealias Options = [(value: String, label: LocalizedStringResource)]

    private func choice(_ key: Preferences.Key) -> Binding<String?> {
      Binding(get: { preferences[key] }, set: { preferences[key] = $0 })
    }

    private func segments(
      _ key: Preferences.Key, _ label: LocalizedStringResource, _ icon: TupaIcon,
      _ options: Options
    ) -> some View {
      VStack(alignment: .leading, spacing: 4) {
        SettingRow(Text(label), icon: icon).accessibilityHidden(true)
        Segments(
          String(localized: label), selection: choice(key),
          items: [(String?.none, String(localized: accountText("Auto")))]
            + options.map { (Optional($0.value), String(localized: $0.label)) })
      }
    }

    /// `auto` is what the device decides while nothing is chosen.
    private func menu(
      _ key: Preferences.Key, _ label: LocalizedStringResource, _ icon: TupaIcon,
      auto: LocalizedStringResource, _ options: Options
    ) -> some View {
      let chosen = Text(options.first { $0.value == preferences[key] }?.label ?? auto)
      return SettingRow(Text(label), icon: icon) {
        Menu {
          Picker(selection: choice(key)) {
            Text(accountText("Auto")).tag(String?.none)
            ForEach(options, id: \.value) { Text($0.label).tag(Optional($0.value)) }
          } label: {
            Text(label)
          }
        } label: {
          HStack(spacing: 6) {
            chosen
              .multilineTextAlignment(.trailing)
            TupaIconView(.down).frame(width: 18, height: 18)
          }
        }
        .buttonStyle(SoftButton())
        .accessibilityLabel(Text(label))
        .accessibilityValue(chosen)
      }
    }
  }

  /// How this person reads a week, a time and a temperature. A tap on one writes it the other way, so
  /// what they see is the choice.
  private struct Tiles: View {
    @Environment(Preferences.self) private var preferences
    @Environment(\.locale) private var locale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// Where the week starts on the endless strip of days.
    @State private var start: Int?

    /// The days that a week starts on somewhere, in the order in which a tap goes through them.
    private static let starts: [(key: String, day: Int, name: LocalizedStringResource)] = [
      ("sunday", 0, accountText("Sunday")), ("monday", 1, accountText("Monday")),
      ("saturday", 6, accountText("Saturday")),
    ]

    /// The first day of the week, from 0 for Sunday.
    private var first: Int {
      switch locale.firstDayOfWeek {
      case .monday: 1
      case .tuesday: 2
      case .wednesday: 3
      case .thursday: 4
      case .friday: 5
      case .saturday: 6
      default: 0
      }
    }
    private var letters: [String] {
      var calendar = Calendar(identifier: .gregorian)
      calendar.locale = locale
      return calendar.veryShortStandaloneWeekdaySymbols
    }
    private var usesHalfDays: Bool {
      locale.hourCycle == .oneToTwelve || locale.hourCycle == .zeroToEleven
    }

    var body: some View {
      TimelineView(.everyMinute) { clock in
        VStack(spacing: 10) {
          week
          HStack(spacing: 10) {
            tile(
              accountText("Time"), time(clock.date), [accountText("12 h"), accountText("24 h")],
              chosen: usesHalfDays ? 0 : 1
            ) { preferences[.clock] = usesHalfDays ? "24" : "12" }
            tile(
              accountText("Temperature"), AttributedString(preferences.usesFahrenheit ? "70°" : "21°"),
              ["°F", "°C"], chosen: preferences.usesFahrenheit ? 0 : 1
            ) { preferences[.temperature] = preferences.usesFahrenheit ? "celsius" : "fahrenheit" }
          }
        }
      }
      .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
      .animation(reduceMotion ? nil : .spring(duration: 0.6, bounce: 0.14), value: locale)
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: preferences.usesFahrenheit)
      .sensoryFeedback(.selection, trigger: [preferences[.weekStart], preferences[.clock]])
      .sensoryFeedback(.selection, trigger: preferences[.temperature])
    }

    private var week: some View {
      let index = Self.starts.firstIndex { $0.day == first }
      let next = Self.starts[((index ?? -1) + 1) % Self.starts.count].key
      return Button { preferences[.weekStart] = next } label: {
        VStack(spacing: 8) {
          HStack(alignment: .firstTextBaseline) {
            Text(accountText("Week starts on")).font(tupaFont(14, relativeTo: .footnote))
              .foregroundStyle(.muted)
            Spacer(minLength: 8)
            Text(index.map { Self.starts[$0].name } ?? "\(letters[first])")
              .font(tupaFont(17, .bold)).contentTransition(.numericText())
          }
          HStack(spacing: 0) {
            // The days are a strip without an end, and the week a window on it. When it moves, days
            // glide the short way and fade at the edges. None runs through the others.
            ForEach((start ?? first)..<(start ?? first) + 7, id: \.self) { place in
              let day = (place % 7 + 7) % 7
              Text(verbatim: letters[day])
                .font(tupaFont(14, .semibold, relativeTo: .footnote))
                .foregroundStyle(day == first ? .onInk : .muted)
                .frame(width: 32, height: 32)
                .frame(maxWidth: .infinity)
                .transition(
                  .asymmetric(
                    insertion: .opacity.animation(.easeOut(duration: 0.25).delay(0.14)),
                    removal: .opacity.animation(.easeOut(duration: 0.12))))
            }
          }
          // The circle marks the choice, so it stays in the first place and the days move under it.
          .background {
            HStack(spacing: 0) {
              Circle().fill(.ink).frame(width: 32, height: 32).frame(maxWidth: .infinity)
              ForEach(1..<7, id: \.self) { _ in Color.clear.frame(maxWidth: .infinity, maxHeight: 1) }
            }
          }
          .onChange(of: first, initial: true) { _, next in
            let now = start ?? next
            withAnimation(reduceMotion ? nil : .spring(duration: 0.6, bounce: 0.14)) {
              start = now + ((next - now + 3) % 7 + 7) % 7 - 3
            }
          }
          .padding(.horizontal, -8)
          .accessibilityHidden(true)
        }
        .modifier(TileShape())
      }
      .buttonStyle(CardButton())
    }

    private func tile(
      _ label: LocalizedStringResource, _ value: AttributedString, _ ways: [LocalizedStringResource],
      chosen: Int, action: @escaping () -> Void
    ) -> some View {
      Button(action: action) {
        VStack(alignment: .leading, spacing: 4) {
          Text(label).font(tupaFont(14, relativeTo: .footnote)).foregroundStyle(.muted)
          Text(value).font(tupaFont(24, .bold, relativeTo: .title2)).monospacedDigit()
            .contentTransition(.numericText())
          HStack(spacing: 10) {
            ForEach(ways.indices, id: \.self) { index in
              Text(ways[index])
                .font(tupaFont(14, index == chosen ? .bold : .medium, relativeTo: .footnote))
                .foregroundStyle(index == chosen ? .ink : .muted)
            }
          }
        }
        .lineLimit(1).minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity, alignment: .leading)
        .modifier(TileShape())
      }
      .buttonStyle(CardButton())
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(label))
      .accessibilityValue(Text(ways[chosen]))
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default, action)
    }

    /// AM and PM are smaller than the time.
    private func time(_ date: Date) -> AttributedString {
      var text = date.formatted(.dateTime.hour().minute().locale(locale).attributedStyle)
      for run in text.runs where run.dateField == .amPM {
        text[run.range].font = tupaFont(15, .bold, relativeTo: .subheadline)
      }
      return text
    }
  }

  private struct TileShape: ViewModifier {
    func body(content: Content) -> some View {
      content.padding(.horizontal, 16).padding(.vertical, 12)
        .background(.field, in: .rect(cornerRadius: TupaTokens.Radius.field, style: .continuous))
    }
  }
#endif
