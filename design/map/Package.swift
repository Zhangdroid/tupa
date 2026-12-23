// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "TupaMapStyle",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "TupaMapStyle", targets: ["TupaMapStyle"])],
  targets: [
    .target(
      name: "TupaMapStyle", path: ".", exclude: ["build.ts", "build.test.ts"],
      sources: ["Style.swift"],
      resources: [.copy("generated/light.json"), .copy("generated/dark.json")])
  ])
