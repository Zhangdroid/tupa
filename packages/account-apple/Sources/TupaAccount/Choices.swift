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
        Sample()
        // iOS keeps the language of each app in its own settings.
        SettingRow(Text(accountText("Language"))) {
          Button {
            openURL(URL(string: UIApplication.openSettingsURLString)!)
          } label: {
            Text(
              verbatim: locale.localizedString(
                forIdentifier: Bundle.main.preferredLocalizations.first ?? "en") ?? "")
          }
          .buttonStyle(SoftButton())
        }
        segments(
          .colors, accountText("Colors"),
          [("light", accountText("Light")), ("dark", accountText("Dark"))])
        segments(.temperature, accountText("Temperature"), [("celsius", "°C"), ("fahrenheit", "°F")])
        segments(.clock, accountText("Time"), [("24", "14:00"), ("12", accountText("2:00 PM"))])
        menu(
          .weekStart, accountText("Week starts on"),
          [
            ("monday", accountText("Monday")), ("saturday", accountText("Saturday")),
            ("sunday", accountText("Sunday")),
          ])
        menu(
          .currency, accountText("Currency"),
          Preferences.currencies.map { ($0, "\(locale.localizedString(forCurrencyCode: $0) ?? $0)") })
      }
      .card()
    }

    private typealias Options = [(value: String, label: LocalizedStringResource)]

    private func choice(_ key: Preferences.Key) -> Binding<String?> {
      Binding(get: { preferences[key] }, set: { preferences[key] = $0 })
    }

    private func segments(
      _ key: Preferences.Key, _ label: LocalizedStringResource, _ options: Options
    ) -> some View {
      VStack(alignment: .leading, spacing: 8) {
        Text(label).font(tupaFont(17, .medium)).accessibilityHidden(true)
        Segments(
          String(localized: label), selection: choice(key),
          items: [(String?.none, String(localized: accountText("Auto")))]
            + options.map { (Optional($0.value), String(localized: $0.label)) })
      }
    }

    private func menu(
      _ key: Preferences.Key, _ label: LocalizedStringResource, _ options: Options
    ) -> some View {
      SettingRow(Text(label)) {
        Menu {
          Picker(selection: choice(key)) {
            Text(accountText("Auto")).tag(String?.none)
            ForEach(options, id: \.value) { Text($0.label).tag(Optional($0.value)) }
          } label: {
            Text(label)
          }
        } label: {
          HStack(spacing: 6) {
            Text(options.first { $0.value == preferences[key] }?.label ?? accountText("Auto"))
              .multilineTextAlignment(.trailing)
            TupaIconView(.down).frame(width: 18, height: 18)
          }
        }
        .buttonStyle(SoftButton())
        .accessibilityLabel(Text(label))
      }
    }
  }

  /// Shows what the choices below it do: the week, the time, a temperature and an amount.
  private struct Sample: View {
    @Environment(Preferences.self) private var preferences
    @Environment(\.locale) private var locale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// What lunch costs somewhere that pays with this. It is only here to show how money looks.
    private static let lunch: [String: Int] = [
      "BRL": 45, "CNY": 38, "HKD": 65, "INR": 280, "JPY": 1200, "KRW": 11000, "MXN": 160, "SEK": 135,
      "THB": 120, "TWD": 160,
    ]

    /// Days from 0 for Sunday, in the order of the week.
    private var week: [Int] {
      let first =
        switch locale.firstDayOfWeek {
        case .monday: 1
        case .tuesday: 2
        case .wednesday: 3
        case .thursday: 4
        case .friday: 5
        case .saturday: 6
        default: 0
        }
      return (0..<7).map { ($0 + first) % 7 }
    }
    private var letters: [String] {
      var calendar = Calendar(identifier: .gregorian)
      calendar.locale = locale
      return calendar.veryShortStandaloneWeekdaySymbols
    }

    var body: some View {
      let currency = preferences.homeCurrency
      TimelineView(.everyMinute) { clock in
        VStack(spacing: 12) {
          let today = Calendar.current.component(.weekday, from: clock.date) - 1
          HStack(spacing: 0) {
            // Every day keeps its identity, so it glides when the week starts on another one.
            ForEach(week, id: \.self) { day in
              Text(verbatim: letters[day])
                .font(tupaFont(14, .semibold, relativeTo: .footnote))
                .foregroundStyle(day == today ? .onInk : .muted)
                .frame(width: 32, height: 32)
                .background { if day == today { Circle().fill(.ink) } }
                .frame(maxWidth: .infinity)
            }
          }
          HStack(alignment: .firstTextBaseline, spacing: 6) {
            value(
              clock.date.formatted(.dateTime.hour().minute().locale(locale)), accountText("right now"))
            value(preferences.usesFahrenheit ? "70°" : "21°", accountText("a mild day"))
            value(
              (Self.lunch[currency] ?? 14).formatted(
                .currency(code: currency).precision(.fractionLength(0)).presentation(.narrow)
                  .locale(locale)), accountText("a lunch"))
          }
        }
      }
      .padding(.vertical, 14).padding(.horizontal, 8)
      .background(.field, in: .rect(cornerRadius: TupaTokens.Radius.field, style: .continuous))
      .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
      .animation(reduceMotion ? nil : .spring(duration: 0.6, bounce: 0.14), value: locale)
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: preferences.usesFahrenheit)
      .animation(reduceMotion ? nil : TupaTokens.Motion.morph, value: currency)
      .accessibilityHidden(true)
    }

    private func value(_ text: String, _ caption: LocalizedStringResource) -> some View {
      VStack(spacing: 1) {
        Text(verbatim: text).font(tupaFont(20, .bold, relativeTo: .title3)).monospacedDigit()
          .contentTransition(.numericText())
        Text(caption).font(tupaFont(13, relativeTo: .caption)).foregroundStyle(.muted)
      }
      .lineLimit(1).minimumScaleFactor(0.7)
      .frame(maxWidth: .infinity)
    }
  }
#endif
