// swift-tools-version: 6.2
import PackageDescription

// The JSON files in this folder serve the web app too. The Swift code follows `web/core`.
let package = Package(
  name: "TripCore",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TripCore", targets: ["TripCore"])],
  dependencies: [
    .package(name: "TupaApp", path: "../../../packages/apple/core"),
    .package(name: "TupaMessages", path: "../../../packages/shared/messages"),
  ],
  targets: [
    .target(
      name: "TripCore",
      dependencies: [
        .product(name: "TupaRecords", package: "TupaApp"),
        .product(name: "TupaTime", package: "TupaApp"),
        .product(name: "TupaWorld", package: "TupaApp"),
        .product(name: "TupaUnderstanding", package: "TupaApp"), "TupaMessages",
      ],
      path: ".", exclude: ["Tests"], sources: ["Core"],
      resources: [
        .copy("messages"), .copy("places.json"), .copy("words.json"), .copy("understand.json"),
      ] + ["en", "zh-Hans", "zh-Hant", "ja", "ko", "fr", "de", "es"].flatMap {
        [.copy("samples.\($0).json"), .copy("sights.\($0).json")]
      }),
    .testTarget(
      name: "TripCoreTests", dependencies: ["TripCore"], path: "Tests", exclude: ["earlier.json", "places.json", "sentences.json", "understand.json"]),
  ])
