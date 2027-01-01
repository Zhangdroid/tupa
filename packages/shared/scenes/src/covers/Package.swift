// swift-tools-version: 6.2
import PackageDescription

// The web app imports the same pictures through `../covers.ts`.
let package = Package(
  name: "TupaCovers",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaCovers", targets: ["TupaCovers"])],
  targets: [
    .target(
      name: "TupaCovers", path: ".", sources: ["Covers.swift"],
      resources: ["arch", "bridge", "city", "coast", "mountain", "tower"].flatMap {
        [.copy("\($0)-tall.webp"), .copy("\($0)-wide.webp")]
      })
  ])
