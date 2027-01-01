# TupaAccount

The sign-in that every Tupa app on an iPhone or iPad shares. [Sign in once](../../../docs/access/shared-sign-in.md) explains the design.

## Add it to an app

1. Add this folder as a local Swift package.
2. Turn on Keychain Sharing with the group `one.tupa.shared`. All apps must use the same developer team.
3. Add `TupaKeychainGroup` to Info.plist with the value `$(AppIdentifierPrefix)one.tupa.shared`.
4. Add `NSCameraUsageDescription` to Info.plist, such as "Scans the code that signs you in." Without it, scanning a code closes the app.
5. Add Simplified Chinese to the app's own localizations. iOS shows the package in Chinese only if the app supports it.

```swift
@main struct TripApp: App {
  @State private var account = AccountStore()
  @State private var preferences = Preferences()

  var body: some Scene {
    WindowGroup {
      Group {
        if account.user == nil { SignInView(app: "Trip") { TripArtwork() } } else { Home() }
      }
      .follows(account, preferences, language: "en")
    }
  }
}
```

`follows` shares both with every screen. It picks up a sign-in made in another app, applies the colors, clock and calendar that the person chose, and keeps the choices the same on all devices. An app reads them from `Preferences`: `locale(language:)`, `usesFahrenheit` and `homeCurrency`. For the first pages and a complete settings screen, use `Onboarding` and `SettingsSheet` in `packages/apple/app-ui`.

- `AccountAvatarButton` stands at the top right and opens the settings. It shows the face that the person chose, else their photo, else a face that follows from their account.
- `AccountSection` and `PreferencesSection` are cards of the settings. Put them in a `CardStack`.
- `DevicesSection`, `DeleteAccountRow` and `SignOutButton` are parts of one more card.

Send requests with `account.data("sync?cursor=0", zone: zone)`, which renews access by itself. Keep each person's offline data under `user.id`, because `accountChanged` means that someone else has signed in.

An account that requires a passkey cannot sign in here yet. iOS ties passkeys to domains that are listed inside the app, and a person's own server is not.

## Test

```sh
swift test
```
