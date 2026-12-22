// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "TupaUI",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaUI", targets: ["TupaUI"])],
  dependencies: [
    .package(name: "TupaTokens", path: "../tokens"),
    .package(name: "TupaIcons", path: "../icons"),
    .package(name: "TupaScenes", path: "../scenes/native"),
    .package(name: "TupaCovers", path: "../scenes/src/covers"),
  ],
  targets: [
    .target(
      name: "TupaUI", dependencies: ["TupaTokens", "TupaIcons", "TupaScenes", "TupaCovers"])
  ])
