// swift-tools-version: 6.2
import PackageDescription

// Apart from the app logic package, whose tests also run where there is no SwiftUI.
let package = Package(
  name: "TupaAppUI",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaAppUI", targets: ["TupaAppUI"])],
  dependencies: [
    .package(name: "TupaTokens", path: "../../shared/design/tokens"),
    .package(name: "TupaUI", path: "../controls"),
    .package(name: "TupaAccount", path: "../account"),
    .package(name: "TupaScenes", path: "../../shared/scenes/apple"),
    .package(name: "TupaApp", path: "../core"),
    .package(name: "TupaMessages", path: "../../shared/messages"),
    .package(name: "TupaSpoken", path: "../../shared/spoken-language"),
  ],
  targets: [
    .target(
      name: "TupaAppUI",
      dependencies: [
        "TupaTokens", "TupaUI", "TupaMessages", "TupaAccount", "TupaScenes", "TupaSpoken",
        .product(name: "TupaAssistant", package: "TupaApp"),
        .product(name: "TupaProblems", package: "TupaApp"),
        .product(name: "TupaRecords", package: "TupaApp"),
        .product(name: "TupaTime", package: "TupaApp"),
        .product(name: "TupaUnderstanding", package: "TupaApp"),
        .product(name: "TupaWorld", package: "TupaApp"),
      ])
  ])
