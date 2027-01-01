// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "TupaMessages",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaMessages", targets: ["TupaMessages"])],
  targets: [
    .target(
      name: "TupaMessages", path: ".", exclude: ["package.json", "Tests"],
      sources: ["Messages.swift", "Words.swift", "Spoken.swift"], resources: ["en", "zh-Hans", "zh-Hant", "ja", "ko", "fr", "de", "es"].map { .copy($0 + ".json") } + [.copy("assistant")]),
    .testTarget(name: "TupaMessagesTests", dependencies: ["TupaMessages"], path: "Tests"),
  ])
