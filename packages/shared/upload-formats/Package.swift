// swift-tools-version: 6.2
import PackageDescription

// The web client imports the same JSON file directly.
let package = Package(
  name: "TupaUploadFormats",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaUploadFormats", targets: ["TupaUploadFormats"])],
  targets: [
    .target(
      name: "TupaUploadFormats", path: ".", exclude: ["Tests"], sources: ["UploadFormats.swift"],
      resources: [.copy("formats.json")]),
    .testTarget(name: "TupaUploadFormatsTests", dependencies: ["TupaUploadFormats"], path: "Tests"),
  ])
