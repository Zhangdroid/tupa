// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "TupaIcons",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "TupaIcons", targets: ["TupaIcons"])],
  dependencies: [.package(name: "TupaTokens", path: "../tokens")],
  targets: [
    .target(
      name: "TupaIcons", dependencies: ["TupaTokens"], path: "generated",
      sources: ["TupaIcons.swift"])
  ])
