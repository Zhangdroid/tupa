// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "TupaScenes",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaScenes", targets: ["TupaScenes"])],
  targets: [
    .target(name: "CScenes"),
    .target(name: "TupaScenes", dependencies: ["CScenes"], resources: [.copy("Views")]),
    .testTarget(name: "TupaScenesTests", dependencies: ["CScenes", "TupaScenes"], path: "Tests"),
  ])
