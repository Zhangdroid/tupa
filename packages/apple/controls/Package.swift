// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "TupaUI",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaUI", targets: ["TupaUI"])],
  dependencies: [
    .package(name: "TupaTokens", path: "../../shared/design/tokens"),
    .package(name: "TupaIcons", path: "../../shared/design/icons"),
    .package(name: "TupaScenes", path: "../../shared/scenes/apple"),
    .package(name: "TupaCovers", path: "../../shared/scenes/src/covers"),
  ],
  targets: [
    .target(
      name: "TupaUI", dependencies: ["TupaTokens", "TupaIcons", "TupaScenes", "TupaCovers"])
  ])
