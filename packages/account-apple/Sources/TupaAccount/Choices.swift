#if os(iOS)
  import SwiftUI
  import TupaTokens

  /// What a person chooses once for all of their apps and devices. Put it in a settings `Form`.
  public struct PreferencesSection: View {
    @Environment(AccountStore.self) private var account
    @Environment(Preferences.self) private var preferences
    @Environment(\.locale) private var locale
    @Environment(\.openURL) private var openURL
    public init() {}

    public var body: some View {
      Section {
        row(
          .colors, accountText("Colors"),
          [("light", accountText("Light")), ("dark", accountText("Dark"))])
        row(.temperature, accountText("Temperature"), [("celsius", "°C"), ("fahrenheit", "°F")])
        row(.clock, accountText("Time"), [("24", "14:00"), ("12", accountText("2:00 PM"))])
        row(
          .weekStart, accountText("Week starts on"),
          [
            ("monday", accountText("Monday")), ("saturday", accountText("Saturday")),
            ("sunday", accountText("Sunday")),
          ])
        row(
          .currency, accountText("Currency"),
          Preferences.currencies.map { ($0, "\(locale.localizedString(forCurrencyCode: $0) ?? $0)") })
        // iOS keeps the language of each app in its own settings.
        Button {
          openURL(URL(string: UIApplication.openSettingsURLString)!)
        } label: {
          LabeledContent {
            Text(verbatim: locale.localizedString(forIdentifier: Bundle.main.preferredLocalizations.first ?? "en") ?? "")
          } label: {
            Text(accountText("Language"))
          }
        }
      } header: {
        Text(accountText("Your preferences"))
      } footer: {
        Text(
          account.user == nil
            ? accountText("Sign in to use them in every Tupa app.")
            : accountText("For every Tupa app, on all your devices.")
        )
        .foregroundStyle(.muted)
      }
    }

    private func row(
      _ key: Preferences.Key, _ label: LocalizedStringResource,
      _ options: [(value: String, label: LocalizedStringResource)]
    ) -> some View {
      Picker(selection: Binding(get: { preferences[key] }, set: { preferences[key] = $0 })) {
        Text(accountText("Auto")).tag(String?.none)
        ForEach(options, id: \.value) { Text($0.label).tag(Optional($0.value)) }
      } label: {
        Text(label)
      }
    }
  }
#endif
