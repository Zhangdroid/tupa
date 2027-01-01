// swift-tools-version: 6.2
import PackageDescription

// The JSON files in this folder serve the web app too. The Swift code follows `src/core`.
let package = Package(
  name: "NoteCore",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "NoteCore", targets: ["NoteCore"])],
  dependencies: [
    .package(name: "TupaApp", path: "../../../packages/app-apple"),
    .package(name: "TupaMessages", path: "../../../packages/messages"),
  ],
  targets: [
    .target(
      name: "NoteCore",
      dependencies: [
        .product(name: "TupaRecords", package: "TupaApp"),
        .product(name: "TupaTime", package: "TupaApp"), "TupaMessages",
      ],
      path: ".", exclude: ["Tests"], sources: ["Core"],
      resources: [
        .copy("messages"), .copy("samples.en.json"), .copy("samples.zh-Hans.json"),
      ]),
    .testTarget(name: "NoteCoreTests", dependencies: ["NoteCore"], path: "Tests",
      resources: [.copy("markdown.json")]),
  ])
