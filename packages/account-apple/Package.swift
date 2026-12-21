// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "TupaAccount",
  defaultLocalization: "en",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "TupaAccount", targets: ["TupaAccount"])],
  dependencies: [.package(name: "TupaTokens", path: "../../design/tokens")],
  targets: [
    .target(
      name: "TupaAccount", dependencies: ["TupaTokens"], resources: [.process("Resources")]),
    .testTarget(name: "TupaAccountTests", dependencies: ["TupaAccount"]),
  ])
