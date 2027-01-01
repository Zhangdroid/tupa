// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "TupaAccount",
  defaultLocalization: "en",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaAccount", targets: ["TupaAccount"])],
  dependencies: [
    .package(name: "TupaTokens", path: "../../design/tokens"),
    .package(name: "TupaIcons", path: "../../design/icons"),
    .package(name: "TupaUI", path: "../../design/apple"),
  ],
  targets: [
    .target(
      name: "TupaAccount", dependencies: ["TupaTokens", "TupaIcons", "TupaUI"], resources: [.process("Resources")]),
    .testTarget(name: "TupaAccountTests", dependencies: ["TupaAccount"]),
  ])
