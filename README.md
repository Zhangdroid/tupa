# Tupa

A family of local-first apps. Each app keeps its source of truth on the device. Sync is designed for storage the user owns, with CloudKit as the intended default.

## Trip for iOS

Open `Tupa.xcodeproj` in Xcode and run TupaTrip on iOS 26 or newer. Tupa Trip updates the existing one.tupa.trip installation. It uses a new SQLite database and leaves the previous test data untouched. Run `./check.sh` on macOS to test local storage and type-check the iOS sources.

SwiftUI provides navigation and system controls. Shared contains the SQLite document store. Trip contains the app and its domain models. A shared file is an independent JSON snapshot, including the travelers and expenses. Live collaboration, legacy link import and full language coverage are pending.

## Website and MCP

Use Node 24 and pnpm. Run `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm test` and `pnpm build`. Start Astro with `pnpm web`. The existing Cloudflare applications remain under apps/web and apps/mcp. See [self-hosting](docs/self-hosting.md). Deployment is separate from local development.
