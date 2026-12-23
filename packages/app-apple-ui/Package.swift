// swift-tools-version: 6.2
import PackageDescription

// Apart from `app-apple`, whose tests also run where there is no SwiftUI.
let package = Package(
  name: "TupaAppUI",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaAppUI", targets: ["TupaAppUI"])],
  dependencies: [
    .package(name: "TupaTokens", path: "../../design/tokens"),
    .package(name: "TupaUI", path: "../../design/apple"),
    .package(name: "TupaAccount", path: "../account-apple"),
    .package(name: "TupaScenes", path: "../../design/scenes/native"),
    .package(name: "TupaApp", path: "../app-apple"),
    .package(name: "TupaMessages", path: "../messages"),
    .package(name: "TupaSpoken", path: "../spoken-language"),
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
