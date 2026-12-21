// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "TupaTokens",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "TupaTokens", targets: ["TupaTokens"])],
  targets: [.target(name: "TupaTokens", path: "generated", sources: ["TupaTokens.swift"])])
