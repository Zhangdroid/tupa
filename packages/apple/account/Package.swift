// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "TupaAccount",
  defaultLocalization: "en",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaAccount", targets: ["TupaAccount"])],
  dependencies: [
    .package(name: "TupaTokens", path: "../../shared/design/tokens"),
    .package(name: "TupaIcons", path: "../../shared/design/icons"),
    .package(name: "TupaUI", path: "../controls"),
  ],
  targets: [
    .target(
      name: "TupaAccount", dependencies: ["TupaTokens", "TupaIcons", "TupaUI"], resources: [.process("Resources")]),
    .testTarget(name: "TupaAccountTests", dependencies: ["TupaAccount"]),
  ])
