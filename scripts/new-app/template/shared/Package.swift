// swift-tools-version: 6.2
import PackageDescription

// The JSON files in this folder serve the web app too. The Swift code follows `web/core`.
let package = Package(
  name: "SampleCore",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "SampleCore", targets: ["SampleCore"])],
  dependencies: [
    .package(name: "TupaApp", path: "../../../../packages/apple/core"),
    .package(name: "TupaMessages", path: "../../../../packages/shared/messages"),
  ],
  targets: [
    .target(
      name: "SampleCore",
      dependencies: [
        .product(name: "TupaRecords", package: "TupaApp"),
        .product(name: "TupaTime", package: "TupaApp"), "TupaMessages",
      ],
      path: ".", exclude: ["Tests"], sources: ["Core"],
      resources: [
        .copy("messages"), .copy("samples.en.json"), .copy("samples.zh-Hans.json"),
        .copy("types.json"),
      ]),
    .testTarget(name: "SampleCoreTests", dependencies: ["SampleCore"], path: "Tests"),
  ])
