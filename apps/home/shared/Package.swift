// swift-tools-version: 6.2
import PackageDescription

// The logic of the iPhone app. It follows `web/data` and `web/uploads` of the web app.
let package = Package(
  name: "HomeCore",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "HomeCore", targets: ["HomeCore"])],
  dependencies: [
    .package(name: "TupaApp", path: "../../../packages/apple/core"),
    .package(name: "TupaMessages", path: "../../../packages/shared/messages"),
  ],
  targets: [
    .target(
      name: "HomeCore",
      dependencies: [
        .product(name: "TupaRecords", package: "TupaApp"),
        .product(name: "TupaUploads", package: "TupaApp"), "TupaMessages",
      ],
      path: ".", exclude: ["Tests"], sources: ["Core"],
      resources: [.copy("messages"), .copy("kind-words.json")]),
    .testTarget(
      name: "HomeCoreTests", dependencies: ["HomeCore", "TupaMessages"], path: "Tests",
      exclude: ["files.json"]),
  ])
